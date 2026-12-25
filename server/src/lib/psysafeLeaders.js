// 團隊負責人（心理安全感盤點的主管版）：誰是負責人、看得到什麼，全部集中在這裡（docs/PSYSAFE_SURVEY.md 第 4 節）。
//  ・身分只看「場次設定的 Email」和「已驗證的登入 Email」相同；不看 users.role。試用帳號也可以用：身分由教練逐場指定。
//  ・看得到：自己的團隊、截止後、buildReport 判定可以顯示（5 人以上且通過互補遮蔽）的構面平均，加上自己的作答。
//  ・看不到：回覆人數、受邀人數、逐題、開放題、別隊、全公司。其他人一律 404（呼叫端把 null 變成 404）。
import { randomUUID } from 'node:crypto';
import { sendMail, appBaseUrl } from './mailer.js';
import { buildReport, cleanUnit, finalizeSurvey, list, normEmail, psysafeSettings, statusOf } from './engagement.js';
import { MIN_ENGAGEMENT, specOf, surveyOn } from './surveyTypes.js';
import { LEADER_PREFIX, gapsOf, leaderAxes } from './psysafe.js';

const KEY = 'psysafeLeaders';
const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;
export const leadersOf = (db, s) => list(db, KEY).filter((l) => l.surveyId === s.id);
const rosterOf = (db, s) => list(db, 'engagementInvitees').filter((i) => i.surveyId === s.id);

// ── 設定（管理員與負責的教練） ──
/** 負責人與成員名單重複的人數。rows 是要存的名單，沒給就用現在的。 */
export function leaderInRoster(leaders, invitees) {
  const members = new Set(invitees.map((i) => normEmail(i.email)).filter(Boolean));
  return leaders.some((l) => members.has(normEmail(l.email)));
}
export const LEADER_CONFLICT = { code: 'LEADER_IN_ROSTER', error: '團隊負責人不能同時在成員名單裡，請先從其中一邊移除。' };
const LEADER_COACH = { code: 'LEADER_IS_COACH', error: '負責這場調查的教練看得到全部結果，不能同時是團隊負責人。' };
const isCoachEmail = (db, s, leaders) => { const c = db.data.users.find((u) => u.id === s.coachId); return Boolean(c) && leaders.some((l) => normEmail(l.email) === normEmail(c.email)); };

/** 整批取代。回傳 { rows } 或 { status, body }。 */
export function parseLeaders(db, s, input) {
  const bad = (error) => ({ status: 400, body: { error } });
  if (!Array.isArray(input) || input.length > 500) return bad('團隊負責人的格式不正確。');
  const teams = new Set(rosterOf(db, s).map((i) => i.dept));
  const rows = input.map((r) => ({ team: cleanUnit(r?.team), email: normEmail(r?.email) }));
  for (const r of rows) {
    if (!teams.has(r.team)) return bad(`名單裡沒有「${r.team}」這個團隊。`);
    if (r.email.length > 200 || !EMAIL.test(r.email)) return bad(`「${r.team}」負責人的 Email 格式不正確。`);
  }
  if (new Set(rows.map((r) => r.team)).size < rows.length) return bad('每個團隊只能有一位負責人。');
  if (new Set(rows.map((r) => r.email)).size < rows.length) return bad('同一位負責人只能負責一個團隊。');
  if (leaderInRoster(rows, rosterOf(db, s))) return { status: 409, body: LEADER_CONFLICT };
  if (isCoachEmail(db, s, rows)) return { status: 409, body: LEADER_COACH };
  return { rows };
}
export function saveLeaders(db, s, rows) {
  db.data[KEY] = list(db, KEY).filter((l) => l.surveyId !== s.id).concat(rows.map((r) => ({ id: randomUUID(), surveyId: s.id, ...r })));
}
/** 發出前再檢查一次（名單、教練可能在設定負責人之後改過）。 */
export function leaderBlock(db, s) {
  const leaders = leadersOf(db, s);
  if (!specOf(s).leaders || !leaders.length) return null;
  const teams = new Set(rosterOf(db, s).map((i) => i.dept));
  const gone = leaders.filter((l) => !teams.has(l.team)).map((l) => l.team);
  if (gone.length) return { code: 'LEADER_TEAM_MISSING', error: `名單裡已經沒有這些團隊，請更新團隊負責人：${gone.join('、')}。` };
  if (leaderInRoster(leaders, rosterOf(db, s))) return LEADER_CONFLICT;
  return isCoachEmail(db, s, leaders) ? LEADER_COACH : null;
}

const mailText = (s, l) => `你好：

${s.orgName}正在進行「團隊心理安全感盤點」，你是「${l.team}」的團隊負責人，請填寫主管版。

請用這個 Email（${l.email}）登入平台填寫，還沒有帳號請先用這個 Email 註冊並完成驗證：
${appBaseUrl()}/team-safety

題目和團隊成員的一樣，請回答「你認為團隊成員會不會同意」。主管版是記名的，負責這場調查的教練看得到你的作答。
填答截止日：${s.endDate}

截止後，如果你的團隊有 5 人以上回覆，你可以在同一個頁面看到團隊各構面的平均和你自己的看法對照。
成員的填答是匿名的，請不要詢問誰填了、填了什麼。
`;
/** 通知還沒通知過的負責人，每人一封。寄失敗的下次可以重寄。 */
export async function notifyLeaders(db, s, { send = sendMail } = {}) {
  const rows = leadersOf(db, s).filter((l) => !l.notified);
  const results = await Promise.all(rows.map(async (l) => {
    l.notified = true; // 先標記，連按兩次才不會寄兩封
    const r = await Promise.resolve(send({ to: l.email, subject: `${s.orgName}：團隊心理安全感盤點（主管版）`, text: mailText(s, l) })).catch(() => ({ ok: false }));
    if (!r?.ok) delete l.notified;
    return Boolean(r?.ok);
  }));
  db.persist();
  const sent = results.filter(Boolean).length;
  return { sent, failed: results.length - sent };
}

// ── 負責人本人 ──
export const isLeaderOf = (user) => (l) => Boolean(user.emailVerifiedAt) && normEmail(l.email) === normEmail(user.email);
const started = (s) => Boolean(s?.launchedAt);
/** 這個人在這一場的負責人紀錄；不是負責人、還沒發出、功能關閉都回 null。 */
export function leaderSeat(db, user, surveyId) {
  const s = list(db, 'engagementSurveys').find((x) => x.id === surveyId);
  if (!started(s) || !specOf(s).leaders || !surveyOn(s)) return null;
  const row = leadersOf(db, s).find(isLeaderOf(user));
  return row ? { s, row } : null;
}
const head = ({ s, row }) => ({ id: s.id, orgName: s.orgName, title: s.title, team: row.team, startDate: s.startDate, endDate: s.endDate, status: statusOf(s), submitted: Boolean(row.answers) });
export const seatsOf = (db, user) => list(db, KEY).filter(isLeaderOf(user)).map((l) => leaderSeat(db, user, l.surveyId)).filter(Boolean).map(head);

function teamResult(db, { s, row }) {
  if (finalizeSurvey(db, s)) db.persist();
  const unit = buildReport(db, s, { compare: false }).units.find((u) => u.id === row.team);
  if (!unit?.visible) return { hidden: true, min: MIN_ENGAGEMENT };
  const cfg = psysafeSettings(db); const mine = leaderAxes(s.bank, row.answers); const gaps = mine && gapsOf(unit, mine);
  return {
    settings: cfg, index: unit.index,
    axes: Object.fromEntries(s.bank.axes.map(({ id }) => { const { avg, positive, rating } = unit.axes[id]; return [id, { avg, positive, rating, mine: mine?.[id] ?? null, gap: gaps?.[id] ?? null, flagged: Boolean(gaps) && Math.abs(gaps[id]) >= cfg.gapFlag }]; })),
  };
}
/** 負責人看到的全部內容。白名單欄位；截止前沒有任何團隊資訊。 */
export function leaderView(db, seat) {
  const { s, row } = seat; const closed = statusOf(s) === 'closed';
  return {
    ...head(seat), prefix: LEADER_PREFIX, items: s.bank.items.map(({ id, text }) => ({ id, text })), answers: row.answers ?? null,
    ...(closed ? { axes: s.bank.axes, result: teamResult(db, seat) } : {}),
  };
}
/** 主管版作答：記名、截止前可以改。回傳錯誤或 null。 */
export function saveLeaderAnswers(db, { s, row }, answers) {
  if (statusOf(s) !== 'open') return { status: 409, body: { code: 'NOT_OPEN', error: '填答期間才能作答。' } };
  const missing = s.bank.items.filter((q) => ![1, 2, 3, 4, 5].includes(answers?.[q.id])).length;
  if (missing) return { status: 400, body: { code: 'INCOMPLETE', error: `還有 ${missing} 題沒有作答。` } };
  row.answers = Object.fromEntries(s.bank.items.map((q) => [q.id, answers[q.id]])); row.submittedAt = new Date().toISOString();
  db.persist();
  return null;
}
