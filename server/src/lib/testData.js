// 測試資料隔離（Sprint A5）：正式站的 E2E、自動測試、示範與 placeholder 帳號可以被標記成 isTest，
// 預設排除在統計、名單與漏斗數字之外（管理後台有「顯示測試資料」開關）。只是標記，**不刪任何資料**。
//
// 標記來源：
//   1. 自動規則（下面 looksLikeTest*）：註冊、留名單、啟動時對舊資料回填一次（只補沒有 isTest 欄位的，不覆蓋人工標記）。
//   2. 管理員手動切換（用戶管理、活動名單）。
//   3. 自動測試帶 `testKey`：伺服器環境變數 TEST_DATA_KEY 有設定、且請求帶的 testKey 相同，才算數（不靠猜、也不讓一般訪客自己標記）。
const TEST_DOMAINS = ['placeholder.invalid', 'example.com', 'example.org', 'example.net'];

const lower = (v) => String(v ?? '').trim().toLowerCase();

export function looksLikeTestEmail(email) {
  const e = lower(email);
  if (!e.includes('@')) return false;
  const [local, domain] = e.split('@');
  return TEST_DOMAINS.includes(domain) || domain.endsWith('.invalid') || /e2e/.test(local) || /e2e/.test(domain);
}

export function looksLikeTestName(name) {
  const n = String(name ?? '');
  return /[\[［【(（]\s*測試\s*[\]］】)）]/.test(n) || /e2e/i.test(n);
}

export const looksLikeTest = ({ email, name } = {}) => looksLikeTestEmail(email) || looksLikeTestName(name);

/** 自動測試帶的金鑰是否正確（沒設環境變數＝一律不認）。 */
export function testKeyOk(key, env = process.env) {
  return Boolean(env.TEST_DATA_KEY) && typeof key === 'string' && key === env.TEST_DATA_KEY;
}

export const isTestRecord = (r) => r?.isTest === true;

/**
 * 啟動時對既有資料回填：符合規則、而且還沒有 isTest 欄位的標成 true。已經有欄位（包含管理員手動設成 false）的不動。
 * @returns {{users:number, leads:number, responses:number}}
 */
export function markTestData(db) {
  const out = { users: 0, leads: 0, responses: 0 };
  for (const u of db.data.users ?? []) {
    if (u.isTest === undefined && looksLikeTest(u)) { u.isTest = true; out.users += 1; }
  }
  for (const l of db.data.campaignLeads ?? []) {
    if (l.isTest === undefined && (looksLikeTest(l.contact ?? {}) || looksLikeTestName(l.contact?.company))) { l.isTest = true; out.leads += 1; }
  }
  const byId = new Map((db.data.users ?? []).map((u) => [u.id, u]));
  for (const r of db.data.companyMaturityResponses ?? []) {
    if (r.isTest === undefined && byId.get(r.userId)?.isTest === true) { r.isTest = true; out.responses += 1; }
  }
  if (out.users || out.leads || out.responses) db.persist();
  return out;
}

/** 同名帳號、其中一個是 placeholder 網域：給管理後台提示「可能重複」，不自動合併或刪除。 */
export function possibleDuplicates(users) {
  const placeholder = (u) => /@placeholder\.invalid$|\.invalid$/.test(lower(u.email));
  const byName = new Map();
  for (const u of users ?? []) {
    const k = lower(u.name);
    if (!k) continue;
    byName.set(k, [...(byName.get(k) ?? []), u]);
  }
  const dup = new Set();
  for (const group of byName.values()) {
    if (group.length > 1 && group.some(placeholder)) group.forEach((u) => dup.add(u.id));
  }
  return dup;
}
