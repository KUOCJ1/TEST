// 匿名組織調查（docs/ORG_SURVEY.md；敬業度規則見 docs/ENGAGEMENT_SURVEY.md，其他種類的差異在 lib/surveyTypes.js）。匿名的關鍵：
//  ・名單（engagementInvitees）、連結（engagementTokens）、答案（engagementTallies／engagementComments）之間沒有共同欄位；
//    單位與層級只寫在連結代碼裡，資料庫只留代碼的雜湊，而且插在隨機位置，排列順序也對不回名單。
//  ・答案只存「每題每個分數幾人」；截止時再把看不到的小組併掉（finalize），資料庫裡就不再有少於 5 人的次數。
//  ・一場只分單位或只分層級（groupBy，發出後不能改）：兩種都給，相減就推得出單一個人。沒選的那一種連存都不存。
//  ・任何要回給前端的結果，都要經過 buildReport 的互補遮蔽，不要直接讀 engagementTallies。
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { sendMail, appBaseUrl } from './mailer.js';
import { MIN_ENGAGEMENT, openQuestionsOf, specOf, surveyTypeOf } from './surveyTypes.js';
import { DEFAULT_WPV_SETTINGS, SELF_CARE_TIPS, experienceReport, lightOf, noticeOf, overallOf, preventionList, pruneExperience, readExperience, validateWpvSettings } from './wpv.js';
import { DEFAULT_PSYSAFE_SETTINGS, leaderGaps, rateUnit, teamCodes, validatePsysafeSettings } from './psysafe.js';

export { MIN_ENGAGEMENT, surveyTypeOf };
export const ROSTER_RETENTION_DAYS = 30;
export const DRAFT_RETENTION_DAYS = 90;
export const RESULT_RETENTION_DAYS = 365;
export const IMPROVE_DELTA = 0.2; // 參考值，累積真實場次後再校準（D-22）
const ROOT = 'root';
const COMPANY = 'company'; // 經歷題的累計：全公司一份
const NO_LEVEL = '未填層級';
const REST = '__rest__'; // 截止收斂後，看不到的層級合計（不顯示）
const DAY = 86400000;
const BATCH = 20;

export const list = (db, key) => (db.data[key] ??= []);
const hash = (code) => createHash('sha256').update(code).digest('hex');
const insertRandomly = (arr, row) => arr.splice(randomInt(arr.length + 1), 0, row);
export const shuffle = (rows) => { const out = []; for (const r of rows) insertRandomly(out, r); return out; };
export const normEmail = (v) => String(v ?? '').trim().toLowerCase();

// ── 狀態 ──
const endMs = (s) => Date.parse(`${s.endDate}T23:59:59.999+08:00`);
const startMs = (s) => Date.parse(`${s.startDate}T00:00:00+08:00`);
export const closedAtMs = (s) => (s.launchedAt ? Math.min(endMs(s), s.closedAt ? Date.parse(s.closedAt) : Infinity) : null);
export function statusOf(s, now = Date.now()) {
  if (!s.launchedAt) return s.submittedAt ? 'pending' : 'draft';
  if (now >= closedAtMs(s)) return 'closed';
  return now < startMs(s) ? 'scheduled' : 'open';
}

/** 這場看單位還是層級。沒有這個欄位的舊場次一律只給單位。 */
export const GROUP_BY = ['unit', 'level'];
export const groupByOf = (s) => (s.groupBy === 'level' ? 'level' : 'unit');

// ── 門檻與互補遮蔽 ──
/** 從 parts（{id,n}）挑出可以顯示的：少於 5 人不顯示，而且「全部減去看得到的」要是 0 或 5 人以上。 */
function pickVisible(total, parts) {
  const shown = parts.filter((p) => p.n >= MIN_ENGAGEMENT).sort((a, b) => b.n - a.n);
  const rest = () => total - shown.reduce((a, p) => a + p.n, 0);
  while (shown.length && rest() > 0 && rest() < MIN_ENGAGEMENT) shown.pop();
  return new Set(shown.map((p) => p.id));
}
/** 單位樹（n 含下層）：在每個節點標上 visible。被遮的單位，底下全部看不到。 */
export function maskTree(node, allowed = true) {
  node.visible = allowed && node.n >= MIN_ENGAGEMENT;
  const kids = Object.entries(node.children);
  const shown = node.visible ? pickVisible(node.n, kids.map(([id, c]) => ({ id, n: c.n }))) : new Set();
  for (const [id, c] of kids) maskTree(c, shown.has(id));
  return node;
}
export function maskParts(counts) {
  const parts = Object.entries(counts).map(([id, n]) => ({ id, n }));
  const total = parts.reduce((a, p) => a + p.n, 0);
  return total >= MIN_ENGAGEMENT ? pickVisible(total, parts) : new Set();
}

/**
 * 「不適用」構面（例如 D4）的遮蔽：每一題的實際作答人數都要滿 5，而且上層減去看得到的下層也要是 0 或 5 以上。
 * 同一構面的題目一起顯示、一起遮。node 要先過 maskTree；結果寫在 node.na[axisId]。
 */
function maskNa(node, axisId, ids, allowed = true) {
  const answered = (x) => ids.map((id) => x.rows.reduce((a, t) => a + (t.counts[id] ?? []).reduce((m, v) => m + v, 0), 0));
  const vec = answered(node);
  const ok = allowed && node.visible && vec.every((v) => v >= MIN_ENGAGEMENT);
  (node.na ??= {})[axisId] = ok;
  const kids = Object.values(node.children).map((c) => ({ c, vec: answered(c) }));
  const shown = ok ? kids.filter((k) => k.c.visible && k.vec.every((v) => v >= MIN_ENGAGEMENT)).sort((a, b) => Math.min(...b.vec) - Math.min(...a.vec)) : [];
  const leaks = () => vec.some((v, i) => { const rest = v - shown.reduce((a, k) => a + k.vec[i], 0); return rest > 0 && rest < MIN_ENGAGEMENT; });
  while (shown.length && leaks()) shown.pop();
  for (const k of kids) maskNa(k.c, axisId, ids, shown.includes(k));
  return node;
}
const naAxes = (bank) => bank.axes.map((a) => ({ id: a.id, ids: bank.items.filter((q) => q.axis === a.id && q.na).map((q) => q.id) })).filter((a) => a.ids.length);
const maskAllNa = (bank, root) => { for (const a of naAxes(bank)) maskNa(root, a.id, a.ids); return root; };

// ── 儲存分組：每一組受邀都要滿 5 人 ──
const unitPath = (r) => (r.dept ? [r.dept, ...(r.team ? [r.team] : [])] : []);
export function storageGroups(rows) {
  const units = new Map([[ROOT, { id: ROOT, name: '公司', parentId: null, depth: 0, rows: [] }]]);
  rows.forEach((r, i) => {
    let parentId = ROOT;
    unitPath(r).forEach((name, d, path) => {
      const id = path.slice(0, d + 1).join('/');
      if (!units.has(id)) units.set(id, { id, name, parentId, depth: d + 1, rows: [] });
      parentId = id;
    });
    units.get(parentId).rows.push(i);
  });
  // 由下往上：直屬不到 5 人就併入上一層；最上層還是不到 5 人，就把最小的一組併進來。
  for (const u of [...units.values()].sort((a, b) => b.depth - a.depth)) {
    if (u.parentId && u.rows.length < MIN_ENGAGEMENT) { units.get(u.parentId).rows.push(...u.rows); u.rows = []; }
  }
  const root = units.get(ROOT);
  while (root.rows.length > 0 && root.rows.length < MIN_ENGAGEMENT) {
    const smallest = [...units.values()].filter((u) => u !== root && u.rows.length).sort((a, b) => a.rows.length - b.rows.length)[0];
    if (!smallest) break;
    root.rows.push(...smallest.rows); smallest.rows = [];
  }
  const kept = [...units.values()].filter((u) => u.rows.length);

  const byLevel = new Map();
  rows.forEach((r, i) => { const k = r.level || NO_LEVEL; if (!byLevel.has(k)) byLevel.set(k, []); byLevel.get(k).push(i); });
  const levels = [...byLevel].map(([name, idx]) => ({ names: [name], rows: idx }));
  for (;;) {
    levels.sort((a, b) => a.rows.length - b.rows.length);
    if (levels.length < 2 || levels[0].rows.length >= MIN_ENGAGEMENT) break;
    const [a, b] = levels.splice(0, 2);
    levels.push({ names: [...b.names, ...a.names], rows: [...b.rows, ...a.rows] });
  }
  const indexOf = (groups) => { const out = new Array(rows.length); groups.forEach((g, gi) => g.rows.forEach((i) => { out[i] = gi; })); return out; };
  return {
    units: kept.map(({ rows: r, ...u }) => ({ ...u, invited: r.length })),
    levels: levels.map((l) => ({ id: l.names.join('、'), name: l.names.join('、'), invited: l.rows.length })),
    // 上層單位可能沒有直屬人員，報表仍要有它的名稱。
    names: Object.fromEntries([...units.values()].map((u) => [u.id, { name: u.name, parentId: u.parentId, depth: u.depth }])),
    unitOf: indexOf(kept), levelOf: indexOf(levels),
  };
}

// ── 名單 ──
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
/** 單位名稱的清理方式（名單與團隊負責人要一致）。 */
export const cleanUnit = (v) => clean(v, 40).replaceAll('/', '／');
/** teamOnly：只分團隊的種類，部門欄就是團隊，必填，其他分組欄位不留。 */
export function parseRoster(rows, { teamOnly = false } = {}) {
  const errors = []; const out = []; const seen = new Set();
  rows.forEach((raw, i) => {
    const r = { name: clean(raw?.name, 60), email: normEmail(raw?.email), dept: cleanUnit(raw?.dept), team: teamOnly ? '' : cleanUnit(raw?.team), level: teamOnly ? '' : clean(raw?.level, 30).replaceAll('/', '／') };
    const bad = !r.name ? '缺少姓名'
      : teamOnly && !r.dept ? '缺少團隊'
      : r.email && (r.email.length > 200 || !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(r.email)) ? 'Email 格式不正確'
        : r.email && seen.has(r.email) ? 'Email 重複'
          : r.team && !r.dept ? '有填課別就要填部門'
            : r.dept === ROOT || r.level === ROOT ? '部門與層級名稱不能是 root' : null;
    if (r.email) seen.add(r.email);
    if (bad) errors.push({ line: i + 1, error: bad }); else out.push(r);
  });
  return { rows: out, errors };
}

/** 核准名單時給管理員看的：人數、Email 網域分布、沒有 Email 的人數。rev 用來確認看的是最新名單。 */
export function rosterSummary(db, s) {
  const rows = list(db, 'engagementInvitees').filter((i) => i.surveyId === s.id);
  const domains = new Map();
  for (const { email } of rows) if (email) { const d = email.split('@').pop(); domains.set(d, (domains.get(d) ?? 0) + 1); }
  return { rev: s.rosterRev ?? 0, total: rows.length, withoutEmail: rows.filter((r) => !r.email).length, domains: [...domains].map(([domain, n]) => ({ domain, n })).sort((a, b) => b.n - a.n || a.domain.localeCompare(b.domain)) };
}
/** 名單有任何變動：版次加一，送審中的要重新送審。 */
export function rosterChanged(s) { s.rosterRev = (s.rosterRev ?? 0) + 1; if (!s.launchedAt) delete s.submittedAt; s.updatedAt = new Date().toISOString(); }

// ── 發出 ──
/** 核可紀錄連種類一起比對：不同種類的版本字串可能相同。沒有 surveyType 的舊紀錄是敬業度。 */
export const bankApproved = (db, version, type = 'engagement') => list(db, 'engagementBankApprovals').some((a) => a.version === version && surveyTypeOf(a) === type);
/** 人數夠不夠開始。回傳 null 代表可以。 */
export function launchBlock(s, invited) {
  const spec = specOf(s);
  if (invited < spec.minInvited) return { code: 'TOO_FEW', error: `受邀人數要滿 ${spec.minInvited} 人，才能保護匿名。` };
  if (spec.openOptional && s.openEnabled && invited < spec.minOpenInvited) return { code: 'OPEN_NEEDS_MORE', error: `受邀滿 ${spec.minOpenInvited} 人才能開啟開放題，請先關閉開放題或補齊名單。` };
  return null;
}
export function launchSurvey(db, s, now = Date.now()) {
  if (!s.previousId) s.bank = specOf(s).bank();
  const invitees = list(db, 'engagementInvitees').filter((i) => i.surveyId === s.id);
  // 只留這場要看的那一種，另一種不進分組、不進連結、不進累計。
  s.groupBy = groupByOf(s);
  const g = storageGroups(invitees.map((r) => (s.groupBy === 'level' ? { level: r.level } : { dept: r.dept, team: r.team })));
  s.groups = { units: g.units, levels: g.levels, names: g.names };
  invitees.forEach((inv, i) => { inv.unitIndex = g.unitOf[i]; inv.levelIndex = g.levelOf[i]; inv.sent = false; });
  s.launchedAt = new Date(now).toISOString(); delete s.submittedAt;
  s.invited = invitees.length;
}

function issueToken(db, s, inv) {
  const code = `${randomBytes(24).toString('base64url')}.${inv.unitIndex}.${inv.levelIndex}`;
  const row = { id: hash(code), surveyId: s.id, used: false };
  insertRandomly(list(db, 'engagementTokens'), row);
  return { code, row };
}
const linkOf = (code) => `${appBaseUrl()}/engage#${code}`;
const pending = (db, s) => list(db, 'engagementInvitees').filter((i) => i.surveyId === s.id && !i.sent);

const inviteSubject = (s) => `${s.orgName}：${specOf(s).mail.subject}`;
const mailNotice = (s) => (specOf(s).needsContact ? `\n${noticeOf(s.companyContact)}\n` : '');
const mailText = (s, name, code) => `${name} 你好：

${s.orgName}邀請你填寫一份${specOf(s).mail.body}，大約 ${specOf(s).mail.minutes} 分鐘，不用註冊或登入。

你的專屬連結（只能送出一次，請不要轉寄）：
${linkOf(code)}

填答截止日：${s.endDate}

系統不記錄哪一份答案是誰填的，結果只看 5 人以上的合計。
要不要填由你自己決定。連結只會寄這一次，遺失無法補發，請保留這封信。
${mailNotice(s)}`;

const remindText = (s, name) => `${name} 你好：

${s.orgName}的${specOf(s).mail.subject}，填答到 ${s.endDate} 截止。

每一位受邀的人都會收到這封提醒，因為系統不記錄誰填了、誰沒填。已經填過的話，請直接略過。
還沒填的話，請找先前主旨為「${inviteSubject(s)}」的信，用信裡的專屬連結填寫。連結遺失無法補發，所以這封信沒有附連結。

要不要填由你自己決定。這封提醒只寄一次。
${mailNotice(s)}`;

const sending = new Set();
/** 寄出下一批邀請。寄失敗的把連結收回，下次重寄。 */
export async function sendBatch(db, s, { send = sendMail } = {}) {
  if (sending.has(s.id)) return { busy: true, sent: 0, failed: 0, remaining: pending(db, s).filter((i) => i.email).length };
  sending.add(s.id);
  try {
    const batch = shuffle(pending(db, s).filter((i) => i.email)).slice(0, BATCH).map((inv) => ({ inv, ...issueToken(db, s, inv) }));
    db.persist();
    const results = await Promise.all(batch.map(async ({ inv, code, row }) => {
      const r = await Promise.resolve(send({ to: inv.email, subject: inviteSubject(s), text: mailText(s, inv.name, code) })).catch(() => ({ ok: false }));
      if (r?.ok) inv.sent = true;
      else db.data.engagementTokens = list(db, 'engagementTokens').filter((t) => t !== row);
      return Boolean(r?.ok);
    }));
    db.persist();
    const sent = results.filter(Boolean).length;
    return { sent, failed: results.length - sent, remaining: pending(db, s).filter((i) => i.email).length };
  } finally { sending.delete(s.id); }
}

/** 還可以提醒的人：收到過邀請信、還沒收過提醒。系統不知道誰填了，所以一律全體。 */
export const toRemind = (db, s) => list(db, 'engagementInvitees').filter((i) => i.surveyId === s.id && i.email && i.sent && !i.reminded);
/** 對全體再寄一次提醒（每人一封，不含連結，不碰連結與答案）。寄失敗的下次可以重寄。 */
export async function sendReminders(db, s, { send = sendMail } = {}) {
  if (sending.has(s.id)) return { busy: true, sent: 0, failed: 0, remaining: toRemind(db, s).length };
  sending.add(s.id);
  try {
    const results = await Promise.all(shuffle(toRemind(db, s)).slice(0, BATCH).map(async (inv) => {
      const r = await Promise.resolve(send({ to: inv.email, subject: `提醒：${inviteSubject(s)}`, text: remindText(s, inv.name) })).catch(() => ({ ok: false }));
      if (r?.ok) inv.reminded = true;
      return Boolean(r?.ok);
    }));
    db.persist();
    const sent = results.filter(Boolean).length;
    return { sent, failed: results.length - sent, remaining: toRemind(db, s).length };
  } finally { sending.delete(s.id); }
}

/** 沒有 Email 的人：一次產生匿名連結，只標單位（或層級），不標姓名。 */
export function issuePaperLinks(db, s) {
  const rows = pending(db, s).filter((i) => !i.email);
  const links = rows.map((inv) => { inv.sent = true; return { url: linkOf(issueToken(db, s, inv).code), group: groupByOf(s) === 'level' ? s.groups.levels[inv.levelIndex].name : s.groups.units[inv.unitIndex].name }; });
  return shuffle(links);
}

// ── 作答 ──
const fail = (status, code, error) => ({ status, body: { code, error } });
/** 這個連結屬於哪一種調查（給路由檢查該種類的功能開關）；連結無效回 null。 */
export function typeOfLink(db, code) {
  const token = typeof code === 'string' && code.length <= 100 ? list(db, 'engagementTokens').find((t) => t.id === hash(code)) : null;
  const s = token && list(db, 'engagementSurveys').find((x) => x.id === token.surveyId);
  return s ? surveyTypeOf(s) : null;
}
function openToken(db, code, now) {
  const m = typeof code === 'string' && code.length <= 100 ? /^[\w-]{32}\.(\d{1,5})\.(\d{1,5})$/.exec(code) : null;
  const token = m && list(db, 'engagementTokens').find((t) => t.id === hash(code));
  const survey = token && list(db, 'engagementSurveys').find((s) => s.id === token.surveyId);
  if (!survey) return { error: fail(404, 'LINK_INVALID', '這個連結無效，請確認網址是否完整。') };
  if (token.used) return { error: fail(410, 'LINK_USED', '這個連結已經送出過答案，每個連結只能用一次。') };
  const status = statusOf(survey, now);
  if (status === 'closed') return { error: fail(410, 'SURVEY_CLOSED', '這份調查已經截止，謝謝你。') };
  if (status !== 'open') return { error: fail(409, 'NOT_STARTED', `這份調查從 ${survey.startDate} 開始填答。`) };
  return { token, survey, unit: survey.groups.units[Number(m[1])], level: survey.groups.levels[Number(m[2])] };
}
export function openForm(db, code, now = Date.now()) {
  const r = openToken(db, code, now);
  if (r.error) return r.error;
  const { bank, orgName, title, endDate } = r.survey;
  const spec = specOf(r.survey);
  return { status: 200, body: {
    orgName, title, endDate, items: bank.items.map(({ id, text, na }) => ({ id, text, ...(na ? { na: true } : {}) })), open: openQuestionsOf(r.survey), commentMax: spec.commentMax,
    ...(surveyTypeOf(r.survey) === 'engagement' ? {} : { surveyType: surveyTypeOf(r.survey), minutes: spec.mail.minutes }),
    // 求助資訊對所有人顯示，不看作答內容：依作答觸發會讓旁人從畫面推出答案。
    ...(spec.needsContact ? { notice: noticeOf(r.survey.companyContact), tips: SELF_CARE_TIPS } : {}),
    ...(spec.tips ? { tips: spec.tips, leaderNote: spec.leaderNote } : {}),
    ...(spec.experience ? { naLabel: bank.naLabel, experience: bank.experience, frequency: bank.frequency, skipLabel: bank.skipLabel, source: bank.source } : {}),
  } };
}
export function submitAnswer(db, body, now = Date.now()) {
  const r = openToken(db, body?.code, now);
  if (r.error) return r.error;
  const { bank } = r.survey;
  const answers = body.answers && typeof body.answers === 'object' ? body.answers : {};
  const spec = specOf(r.survey);
  const missing = bank.items.filter((q) => !Object.hasOwn(answers, q.id) || !([1, 2, 3, 4, 5].includes(answers[q.id]) || (q.na && answers[q.id] === 'na')));
  const experience = spec.experience ? readExperience(bank, answers) : {};
  const left = missing.length + (experience.missing ?? 0);
  if (left) return fail(400, 'INCOMPLETE', `還有 ${left} 題沒有作答。`);
  const texts = openQuestionsOf(r.survey).map((q) => ({ q, text: typeof body.comments?.[q.id] === 'string' ? body.comments[q.id].trim() : '' }));
  if (texts.some((t) => t.text.length > spec.commentMax)) return fail(400, 'TOO_LONG', `文字題每題最多 ${spec.commentMax} 字。`);

  r.token.used = true;
  for (const [kind, group] of [['unit', r.unit], ...(groupByOf(r.survey) === 'level' ? [['level', r.level]] : [])]) addTally(db, r.survey, kind, group.id, 1, Object.fromEntries(bank.items.map((q) => [q.id, [1, 2, 3, 4, 5].map((v) => Number(answers[q.id] === v))])));
  // 經歷題只加進全公司那一份：不和單位或層級放在一起，也不另存。
  if (experience.counts) addTally(db, r.survey, COMPANY, ROOT, 1, experience.counts);
  for (const { q, text } of texts) if (text) insertRandomly(list(db, 'engagementComments'), { id: randomUUID(), surveyId: r.survey.id, questionId: q.id, text });
  db.persist();
  return { status: 200, body: { ok: true } };
}
function addTally(db, s, kind, groupId, n, counts) {
  let row = list(db, 'engagementTallies').find((t) => t.surveyId === s.id && t.kind === kind && t.groupId === groupId);
  if (!row) { row = { id: `${s.id}:${kind}:${groupId}`, surveyId: s.id, kind, groupId, n: 0, counts: {} }; db.data.engagementTallies.push(row); }
  row.n += n;
  for (const [id, c] of Object.entries(counts)) row.counts[id] = (row.counts[id] ?? c.map(() => 0)).map((v, i) => v + c[i]);
}

// ── 彙總 ──
const talliesOf = (db, s, kind) => list(db, 'engagementTallies').filter((t) => t.surveyId === s.id && t.kind === kind);
function unitTree(db, s) {
  const { names, units } = s.groups;
  const nodes = {};
  for (const [id, meta] of Object.entries(names)) nodes[id] = { id, ...meta, n: 0, invited: 0, rows: [], children: {} };
  for (const [id, node] of Object.entries(nodes)) if (node.parentId) nodes[node.parentId].children[id] = node;
  const up = (id, fn) => { for (let x = nodes[id]; x; x = nodes[x.parentId]) fn(x); };
  for (const u of units) up(u.id, (x) => { x.invited += u.invited; });
  for (const t of talliesOf(db, s, 'unit')) up(t.groupId, (x) => { x.n += t.n; x.rows.push(t); });
  return maskAllNa(s.bank, maskTree(nodes[ROOT]));
}
/** 「整體 → 各層級」也當成一層樹，「不適用」構面用同一套遮蔽。 */
function levelTree(db, s, shown) {
  const rows = talliesOf(db, s, 'level');
  const kids = rows.map((t) => [t.groupId, { id: t.groupId, n: t.n, visible: shown.has(t.groupId), rows: [t], children: {} }]);
  const n = rows.reduce((a, t) => a + t.n, 0);
  return maskAllNa(s.bank, { id: ROOT, n, visible: n >= MIN_ENGAGEMENT, rows, children: Object.fromEntries(kids) });
}

/** 截止後執行一次：看不到的小組併入上一層，少於 5 人的整場次數與不足 5 則的文字題直接刪除。畫面結果不變。 */
export function finalizeSurvey(db, s, now = Date.now()) {
  if (s.finalized || statusOf(s, now) !== 'closed') return false;
  const old = list(db, 'engagementTallies').filter((t) => t.surveyId === s.id);
  const root = unitTree(db, s);
  const total = root.n;
  const target = {};
  const walk = (node, to) => { target[node.id] = to; for (const c of Object.values(node.children)) walk(c, c.visible ? c.id : to); };
  walk(root, ROOT);
  const levels = maskParts(Object.fromEntries(old.filter((t) => t.kind === 'level').map((t) => [t.groupId, t.n])));
  // 「不適用」構面另外收斂：作答不到 5 人的，次數併到看得到的上一層；全公司都不到 5 人就整個不留。
  const na = naAxes(s.bank).map(({ id, ids }) => {
    const to = {};
    const walkNa = (node, up) => { to[node.id] = node.na[id] ? node.id : up; for (const c of Object.values(node.children)) walkNa(c, to[node.id]); };
    walkNa(root, null);
    const lv = levelTree(db, s, levels);
    return { ids, unit: to, level: (g) => (!lv.na[id] ? null : lv.children[g]?.na[id] ? g : REST) };
  });
  const company = pruneExperience(s.bank, old.find((t) => t.kind === COMPANY));
  db.data.engagementTallies = db.data.engagementTallies.filter((t) => t.surveyId !== s.id);
  if (total >= MIN_ENGAGEMENT) for (const t of old.filter((x) => x.kind !== COMPANY)) {
    const naIds = new Set(na.flatMap((a) => a.ids));
    const pick = (keep) => Object.fromEntries(Object.entries(t.counts).filter(([id]) => keep(id)));
    addTally(db, s, t.kind, t.kind === 'unit' ? target[t.groupId] : levels.has(t.groupId) ? t.groupId : REST, t.n, pick((id) => !naIds.has(id)));
    for (const a of na) { const g = t.kind === 'unit' ? a.unit[t.groupId] : a.level(t.groupId); if (g) addTally(db, s, t.kind, g, 0, pick((id) => a.ids.includes(id))); }
  }
  if (company) db.data.engagementTallies.push(company);
  for (const q of s.bank.open) {
    const mine = (c) => c.surveyId === s.id && c.questionId === q.id;
    if (list(db, 'engagementComments').filter(mine).length < MIN_ENGAGEMENT) db.data.engagementComments = db.data.engagementComments.filter((c) => !mine(c));
  }
  // 客戶版的團隊代號：只編看得到的，才不會因為跳號看出有團隊沒列出。
  if (specOf(s).leaders) s.teamCodes = teamCodes(Object.values(root.children).filter((c) => c.visible).map((c) => c.id), list(db, 'engagementSurveys').find((x) => x.id === s.previousId)?.teamCodes);
  s.finalized = true;
  return true;
}

const round1 = (v) => Math.round((v + Number.EPSILON) * 10) / 10;
/** 一組累計的平均與正向比例。反向題先換算（6 減）；看不到的「不適用」構面只回 hidden。 */
function stats(bank, node, cfg) {
  const sum = (ids) => node.rows.reduce((acc, t) => { for (const id of ids) { const c = t.counts[id] ?? []; const rev = bank.items.find((q) => q.id === id).reverse; c.forEach((v, i) => { acc[rev ? 4 - i : i] += v; }); } return acc; }, [0, 0, 0, 0, 0]);
  const score = (ids) => { const c = sum(ids); const n = c.reduce((a, b) => a + b, 0); return { avg: round1(c.reduce((a, b, i) => a + b * (i + 1), 0) / n), positive: Math.round(((c[3] + c[4]) / n) * 100) }; };
  const hidden = (axisId) => node.na?.[axisId] === false;
  const axis = (a) => { if (hidden(a.id)) return { hidden: true }; const v = score(bank.items.filter((q) => q.axis === a.id).map((q) => q.id)); return cfg ? { ...v, light: lightOf(v.avg, cfg) } : v; };
  return {
    axes: Object.fromEntries(bank.axes.map((a) => [a.id, axis(a)])),
    items: bank.items.map((q) => (hidden(q.axis) ? { id: q.id, hidden: true } : { id: q.id, ...score([q.id]) })),
  };
}

/** 切點設定：管理員調整過就用調整後的，壞掉或沒有就用預設。 */
export function wpvSettings(db) {
  const v = validateWpvSettings(list(db, 'orgSurveyConfig').find((c) => c.id === 'wpv')?.settings);
  return v.ok ? v.settings : { ...DEFAULT_WPV_SETTINGS };
}
export function psysafeSettings(db) {
  const v = validatePsysafeSettings(list(db, 'orgSurveyConfig').find((c) => c.id === 'psysafe')?.settings);
  return v.ok ? v.settings : { ...DEFAULT_PSYSAFE_SETTINGS };
}
const AXIS_REASON = { red: '紅燈', yellow: '黃燈' };
/** 健檢報告多出來的部分：經歷（區間）、整體判讀與理由、預防措施、切點。 */
function wpvExtras(db, s, total, cfg) {
  const e = total ? experienceReport(s.bank, talliesOf(db, s, COMPANY)[0]) : experienceReport(s.bank, null);
  const settings = { settings: cfg, prevention: preventionList(s.invited), experience: e.view };
  if (!total) return { ...settings, overall: null };
  const lights = Object.values(total.axes).map((a) => a.light).filter(Boolean);
  const pct = (v) => `${Math.round(v * 100)}%`;
  const reasons = [
    ...['red', 'yellow'].flatMap((l) => { const names = s.bank.axes.filter((a) => total.axes[a.id].light === l).map((a) => a.name); return names.length ? [`${AXIS_REASON[l]}：${names.join('、')}`] : []; }),
    ...(e.severeRate != null && e.severeRate >= cfg.priorityRate ? [`X1–X4 任一種「大約每月以上」的比例達 ${pct(cfg.priorityRate)}`] : []),
    ...(e.anyRate != null && e.anyRate >= cfg.watchRate ? [`過去 6 個月曾有任一種經歷的比例達 ${pct(cfg.watchRate)}`] : []),
  ];
  return { ...settings, overall: { ...overallOf({ lights, anyRate: e.anyRate, severeRate: e.severeRate }, cfg), reasons } };
}

/** 對外唯一的結果出口。units＝整體加上這場選的那一種分組（單位樹，或整體底下的各層級）。看不到的單位只有名稱與受邀人數，沒有回覆人數或任何分數。 */
export function buildReport(db, s, { compare = true } = {}) {
  const { bank } = s;
  const cfg = specOf(s).experience ? wpvSettings(db) : null;
  const psy = specOf(s).leaders ? psysafeSettings(db) : null;
  let units = [];
  const walk = (node) => {
    units.push({ id: node.id, name: node.id === ROOT ? s.orgName : node.name, parentId: node.parentId, depth: node.depth, invited: node.invited, visible: node.visible, ...(node.visible ? { n: node.n, ...stats(bank, node, cfg) } : {}) });
    Object.values(node.children).forEach(walk);
  };
  walk(unitTree(db, s));
  const groupBy = groupByOf(s);
  if (groupBy === 'level') {
    const rows = talliesOf(db, s, 'level');
    const shown = units[0].visible ? maskParts(Object.fromEntries(rows.map((t) => [t.groupId, t.n]))) : new Set();
    const tree = levelTree(db, s, shown);
    for (const l of s.groups.levels) { const node = tree.children[l.id]; units.push({ ...l, parentId: ROOT, depth: 1, visible: shown.has(l.id), ...(shown.has(l.id) ? { n: node.n, ...stats(bank, node, cfg) } : {}) }); }
  }
  if (psy) units = units.map((u) => ({ ...rateUnit(u, psy), ...(s.teamCodes?.[u.id] ? { code: s.teamCodes[u.id] } : {}) }));
  const [total] = units;
  return { bank, minGroup: MIN_ENGAGEMENT, groupBy, invited: s.invited, total: total.visible ? total : null, units, ...(cfg ? { surveyType: surveyTypeOf(s), ...wpvExtras(db, s, total.visible ? total : null, cfg) } : {}), ...(psy ? { surveyType: surveyTypeOf(s), settings: psy, leaders: leaderGaps(bank, units, list(db, 'psysafeLeaders').filter((l) => l.surveyId === s.id), psy) } : {}), ...(compare && s.previousId ? { compare: compareWithPrevious(db, s, units) } : {}) };
}

const diff = (a, b) => (typeof a === 'number' && typeof b === 'number' ? round1(b - a) : null); // 有一邊看不到就不比
function compareWithPrevious(db, s, units) {
  const prev = list(db, 'engagementSurveys').find((x) => x.id === s.previousId);
  if (!prev || prev.resultsPurged || !prev.finalized) return { reason: 'NO_PREVIOUS' };
  if (prev.bank.version !== s.bank.version) return { reason: 'VERSION', previousTitle: prev.title };
  const before = new Map(buildReport(db, prev, { compare: false }).units.map((u) => [u.id, u]));
  const both = units.filter((u) => u.visible && before.get(u.id)?.visible);
  return {
    previousTitle: prev.title,
    units: both.map((u) => { const p = before.get(u.id); return { id: u.id, name: u.name, ...(u.index && p.index ? { index: diff(p.index.avg, u.index.avg) } : {}), axes: Object.fromEntries(s.bank.axes.map((a) => [a.id, diff(p.axes[a.id].avg, u.axes[a.id].avg)])), items: Object.fromEntries(u.items.map((q, i) => [q.id, diff(p.items[i].avg, q.avg)])) }; }),
  };
}

/** 每個行動方案對應的分數，在下一次（最近一次已截止的）複測有沒有改善。 */
export function actionOutcomes(db, s, actions) {
  const next = list(db, 'engagementSurveys').filter((x) => x.previousId === s.id && x.finalized && !x.resultsPurged).sort((a, b) => closedAtMs(b) - closedAtMs(a))[0];
  const cmp = next && !s.resultsPurged ? buildReport(db, next).compare : null;
  return actions.map((a) => {
    const unit = cmp?.units?.find((u) => u.id === a.unitId);
    const delta = unit ? unit.axes[a.target] ?? unit.items[a.target] : undefined;
    if (delta == null) return { ...a, outcome: { result: null, reason: !next ? 'NO_RETEST' : cmp?.reason ?? 'HIDDEN' } };
    return { ...a, outcome: { result: delta >= IMPROVE_DELTA ? 'better' : delta <= -IMPROVE_DELTA ? 'worse' : 'same', delta, retestTitle: next.title } };
  });
}

// ── 資料期限與刪除 ──
export const SURVEY_COLLECTIONS = ['engagementInvitees', 'engagementTokens', 'engagementTallies', 'engagementComments', 'engagementNotes', 'engagementActions', 'psysafeLeaders'];
export function deleteSurvey(db, s) {
  for (const key of SURVEY_COLLECTIONS) db.data[key] = list(db, key).filter((r) => r.surveyId !== s.id);
  db.data.engagementSurveys = db.data.engagementSurveys.filter((x) => x !== s);
}
/** 定期清理：名單與連結截止 30 天後、草稿名單 90 天、作答截止滿 1 年。回傳各集合刪除筆數。 */
export function sweepEngagement(db, now = Date.now()) {
  const removed = {}; let changed = 0;
  const drop = (key, id) => { const before = list(db, key).length; db.data[key] = db.data[key].filter((r) => r.surveyId !== id); const n = before - db.data[key].length; if (n) removed[key] = (removed[key] ?? 0) + n; };
  for (const s of list(db, 'engagementSurveys')) {
    if (finalizeSurvey(db, s, now)) changed += 1;
    const closed = closedAtMs(s);
    if (closed == null) { if (now - Date.parse(s.updatedAt) >= DRAFT_RETENTION_DAYS * DAY) { drop('engagementInvitees', s.id); drop('psysafeLeaders', s.id); } continue; }
    if (now - closed >= RESULT_RETENTION_DAYS * DAY) drop('psysafeLeaders', s.id); // 主管版作答與負責人身分跟著結果一起到期
    if (now - closed >= ROSTER_RETENTION_DAYS * DAY) { drop('engagementInvitees', s.id); drop('engagementTokens', s.id); }
    if (now - closed >= RESULT_RETENTION_DAYS * DAY && !s.resultsPurged) { drop('engagementTallies', s.id); drop('engagementComments', s.id); s.resultsPurged = true; changed += 1; }
  }
  // 場次已刪除、之後才因取消刪除帳號而搬回來的邀請。
  const alive = new Set(db.data.engagementSurveys.map((s) => s.id));
  for (const key of ['engagementInvitees', 'psysafeLeaders']) for (const id of new Set(list(db, key).map((i) => i.surveyId))) if (!alive.has(id)) drop(key, id);
  if (changed) removed.engagementSurveysUpdated = changed;
  return removed;
}

/** 平台帳號與邀請名單的對應：只認驗證過的 Email，避免用別人的 Email 註冊就查到或刪掉別人的邀請。 */
export const isInviteeOf = (user) => (i) => Boolean(user.emailVerifiedAt) && normEmail(i.email) === normEmail(user.email) && Boolean(i.email);
