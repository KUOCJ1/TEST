// 名單漏斗（Sprint D3）：把兩個來源合成「一家公司一列」——
//   campaignLeads            AI 成熟度快速評估（/ai-check）留下的名單
//   companyMaturityResponses 企業 AI 成熟度評測中「勾了同意顧問聯繫（N6）」的作答
// 同一家公司（公司名稱正規化後相同，或 Email 網域相同且不是 Gmail 這類通用信箱）合併成一個帳戶，
// 做完快評又做完整評測的同一家公司不會變兩筆。狀態、備註、下次聯繫日是「帳戶層級」的，存在 funnelAccounts。
//
// 隱私：
//   - 只有管理員的端點用得到（routes/funnel.js）。
//   - 未勾「同意活動資訊」的人不會出現在「行銷寄送名單」匯出（marketingRecipients）。顧問聯繫（預約諮詢）與行銷寄送是兩件事。
//   - funnelAccounts 的 keys 只放「公司名稱正規化」「Email 網域」與「個人 Email 的雜湊」，不放明文 Email。
import { createHash } from 'node:crypto';
import { defaultSettings, validateSettings, scoreResponse } from './companyMaturity.js';

export const FUNNEL_STATUSES = ['new', 'contacted', 'booked', 'closed'];
export const FUNNEL_STATUS_LABEL = { new: '新名單', contacted: '已聯絡', booked: '已預約', closed: '結案' };
const RANK = { new: 0, contacted: 1, booked: 2, closed: 3 };

// 通用信箱：同網域不代表同公司，不拿來合併。
const FREE_MAIL = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.com.tw', 'ymail.com', 'hotmail.com', 'hotmail.com.tw', 'outlook.com', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'qq.com', '163.com', '126.com', 'sina.com',
  'pchome.com.tw', 'hinet.net', 'seed.net.tw', 'kimo.com', 'yam.com', 'so-net.net.tw', 'gmail.com.tw',
]);

export const emailOf = (v) => String(v ?? '').trim().toLowerCase();
export const emailDomain = (email) => { const m = emailOf(email).match(/@([^@\s]+)$/); return m ? m[1] : ''; };
export const isFreeMail = (domain) => FREE_MAIL.has(domain) || /(^|\.)(gmail|yahoo|hotmail|outlook)\./.test(domain);
const sha = (s) => createHash('sha1').update(s).digest('hex').slice(0, 16);

/** 公司名稱正規化：全形半形、大小寫、空白標點、「股份有限公司」「有限公司」「Co., Ltd.」之類的尾巴都拿掉。太短（< 2 字）回空字串（不拿來合併）。 */
export function companyKey(name) {
  let s = String(name ?? '').normalize('NFKC').toLowerCase()
    .replace(/[(（][股有][)）]/g, '') // 「(股)」「(有)」這種縮寫
    .replace(/[\s\-_.,，。、()（）「」『』"'·・/\\]/g, '');
  for (let i = 0; i < 3; i += 1) {
    const next = s.replace(/(股份有限公司|有限公司|股份有限|有限|公司|企業社|工作室|corporation|company|limited|corp|inc|ltd|co)$/, '');
    if (next === s) break;
    s = next;
  }
  return s.length >= 2 ? s : '';
}

/** 一筆原始聯絡資料會落在哪些「合併鍵」上。 */
export function keysOf({ company, email }) {
  const keys = [];
  const ck = companyKey(company);
  if (ck) keys.push(`c:${ck}`);
  const d = emailDomain(email);
  if (d && !isFreeMail(d)) keys.push(`d:${d}`);
  if (keys.length === 0 && emailOf(email)) keys.push(`e:${sha(emailOf(email))}`); // 只有個人信箱又沒公司名：自己一家
  return keys;
}

function settingsOf(db) {
  const rec = (db.data.companyMaturityConfig ?? []).find((c) => c.id === 'settings');
  const v = rec ? validateSettings(rec.settings) : null;
  return v?.ok ? v.settings : defaultSettings();
}

/** 兩個來源的原始聯絡資料（不算分數，便宜）：給合併與「孤兒狀態清理」用。 */
export function rawContacts(db) {
  const out = [];
  for (const l of db.data.campaignLeads ?? []) {
    out.push({ source: 'campaign', id: l.id, at: l.createdAt, company: l.contact?.company ?? '', name: l.contact?.name ?? '', title: l.contact?.title ?? '', email: l.contact?.email ?? '', phone: l.contact?.phone ?? '', isTest: l.isTest === true, lead: l });
  }
  for (const r of db.data.companyMaturityResponses ?? []) {
    if (r.status !== 'submitted' || r.n?.n6 !== true) continue;
    const u = (db.data.users ?? []).find((x) => x.id === r.userId);
    out.push({ source: 'company', id: r.id, at: r.submittedAt, company: r.profileSnapshot?.company ?? u?.profile?.company ?? '', name: u?.name ?? '（帳號已刪除）', title: r.profileSnapshot?.title ?? u?.profile?.title ?? '', email: u?.email ?? '', phone: '', isTest: r.isTest === true, response: r });
  }
  return out;
}

/** union-find：共用任何一個合併鍵的聯絡資料併成一組。 */
function groupContacts(contacts) {
  const parent = contacts.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const owner = new Map();
  contacts.forEach((c, i) => {
    c.keys = keysOf(c);
    if (c.keys.length === 0) c.keys = [`x:${c.source}:${c.id}`]; // 什麼都沒有：獨立一組
    for (const k of c.keys) {
      if (owner.has(k)) parent[find(i)] = find(owner.get(k)); else owner.set(k, i);
    }
  });
  const groups = new Map();
  contacts.forEach((c, i) => { const r = find(i); (groups.get(r) ?? groups.set(r, []).get(r)).push(c); });
  return [...groups.values()];
}

const todayTaipei = (now) => new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10);
const derivedStatus = (items) => {
  const leads = items.filter((x) => x.source === 'campaign');
  let best = 'new';
  for (const l of leads) { const s = l.lead.status ?? 'new'; if (s !== 'closed' && RANK[s] > RANK[best]) best = s; }
  if (leads.length === items.length && leads.length > 0 && leads.every((l) => l.lead.status === 'closed')) return 'closed';
  return best;
};
const stateFor = (states, keys) => {
  const set = new Set(keys);
  return states.filter((s) => (s.keys ?? []).some((k) => set.has(k))).sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))[0] ?? null;
};

/**
 * 漏斗：一家公司一列。測試資料（isTest）預設不列出（整組都是測試才算測試）。
 * @returns {{ accounts: Array, summary: {total:number, byStatus:object, dueToday:number} }}
 */
export function buildFunnel(db, { includeTest = false, now = Date.now() } = {}) {
  const settings = settingsOf(db);
  const states = db.data.funnelAccounts ?? [];
  const today = todayTaipei(now);
  const accounts = [];
  for (const items of groupContacts(rawContacts(db))) {
    const isTest = items.every((x) => x.isTest);
    if (isTest && !includeTest) continue;
    const keys = [...new Set(items.flatMap((x) => x.keys))].sort();
    items.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const st = stateFor(states, keys);
    const status = st?.status ?? derivedStatus(items);
    const latestLeadNote = items.find((x) => x.source === 'campaign' && x.lead.note)?.lead.note ?? '';
    const people = new Map();
    for (const x of items) {
      const pk = emailOf(x.email) || `${x.name}|${x.id}`;
      const p = people.get(pk) ?? { name: x.name, title: x.title, email: x.email || null, phone: x.phone || null, marketing: false, sources: [] };
      if (!p.phone && x.phone) p.phone = x.phone;
      if (x.source === 'campaign' && x.lead.consent?.marketing === true) p.marketing = true;
      p.sources.push(x.source);
      people.set(pk, p);
    }
    const entries = items.map((x) => {
      if (x.source === 'campaign') {
        const l = x.lead;
        return { source: 'campaign', id: x.id, at: x.at, level: l.result?.level?.name ?? null, score: l.result?.score ?? null, size: l.contact?.size ?? null, industry: l.contact?.industry ?? null, painPoint: l.contact?.painPoint ?? null, marketing: l.consent?.marketing === true, isTest: x.isTest };
      }
      const r = x.response;
      const score = scoreResponse({ version: r.version, answers: r.answers, n: r.n, sx: r.sx }, settings);
      return { source: 'company', id: x.id, at: x.at, level: score.stage ?? null, score: score.total ?? null, size: r.p1 ?? null, industry: r.p2 ?? null, painPoint: null, marketing: false, isTest: x.isTest };
    });
    const due = Boolean(st?.nextContactAt) && st.nextContactAt <= today && status !== 'closed';
    accounts.push({
      id: keys[0], keys,
      company: items.find((x) => x.company)?.company || '（未填公司）',
      status, statusLabel: FUNNEL_STATUS_LABEL[status],
      note: st ? (st.note ?? '') : latestLeadNote,
      nextContactAt: st?.nextContactAt ?? null,
      dueToday: due,
      lastActivityAt: items[0].at,
      isTest,
      people: [...people.values()],
      entries,
    });
  }
  accounts.sort((a, b) => (Number(b.dueToday) - Number(a.dueToday)) || (RANK[a.status] === 3) - (RANK[b.status] === 3) || String(b.lastActivityAt).localeCompare(String(a.lastActivityAt)));
  const byStatus = Object.fromEntries(FUNNEL_STATUSES.map((s) => [s, accounts.filter((a) => a.status === s).length]));
  return { accounts, summary: { total: accounts.length, byStatus, dueToday: accounts.filter((a) => a.dueToday).length } };
}

/** 行銷寄送名單：只有「明確勾了同意活動資訊」的人（Email 必須有）。顧問聯繫的同意不等於同意收行銷信。 */
export function marketingRecipients(accounts) {
  const out = [];
  for (const a of accounts) for (const p of a.people) if (p.marketing && p.email) out.push({ company: a.company, name: p.name, title: p.title, email: p.email });
  return out;
}

/** 更新（或建立）帳戶層級狀態。keys 要和目前的某個帳戶相符才收（避免憑空建立狀態）。 */
export function applyAccountState(db, account, patch, userId, now = Date.now()) {
  const list = (db.data.funnelAccounts ??= []);
  const existing = stateFor(list, account.keys);
  const rec = existing ?? { id: `fa_${sha(account.keys.join('|') + now)}`, keys: account.keys, status: account.status, note: account.note ?? '', nextContactAt: account.nextContactAt ?? null };
  if (!existing) list.push(rec);
  rec.keys = [...new Set([...(rec.keys ?? []), ...account.keys])].sort();
  if (patch.status !== undefined) rec.status = patch.status;
  if (patch.note !== undefined) rec.note = patch.note;
  if (patch.nextContactAt !== undefined) rec.nextContactAt = patch.nextContactAt;
  rec.updatedAt = new Date(now).toISOString();
  rec.updatedBy = userId;
  // 其他也相交的舊狀態（兩家公司後來才被合併成一組）：併進來後移除，避免之後讀到過期的那一份。
  db.data.funnelAccounts = list.filter((s) => s === rec || !(s.keys ?? []).some((k) => rec.keys.includes(k)));
  return rec;
}

/** 刪名單、刪作答之後：清掉已經沒有任何聯絡資料對應的帳戶狀態（備註可能含個人資料，不能留著）。 */
export function pruneFunnelStates(db) {
  const list = db.data.funnelAccounts ?? [];
  if (list.length === 0) return 0;
  const live = new Set(groupContacts(rawContacts(db)).flatMap((g) => g.flatMap((c) => c.keys)));
  const keep = list.filter((s) => (s.keys ?? []).some((k) => live.has(k)));
  db.data.funnelAccounts = keep;
  return list.length - keep.length;
}
