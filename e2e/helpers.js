import { ADMIN_TABS, ADMIN_GROUPS } from '../src/survey/admin/adminTabs.js';

// 共用的登入／註冊流程，供 e2e/*.spec.js 共用。
//
// `fromLanding` 由呼叫端明確指定，而不是用「探測『登入平台』按鈕存不存在」來
// 自動判斷：探測法在 Vite dev server 冷啟動（第一次請求要即時轉譯一堆模組，
// 明顯比之後的請求慢）時很容易誤判——`isVisible()` 是立即檢查、不會等待，
// 冷啟動當下畫面還沒渲染出來就會直接回傳 false；改用會重試的 `waitFor()`
// 又會讓「這次真的不會出現這顆按鈕」的情況（例如登出後同一頁面 view 狀態已經
// 停在登入表單、或帶 join code 直接進站）白白等到逾時。呼叫端本來就知道自己
// 現在是哪種情境，直接說清楚最不容易踩到時間相關的 flaky 測試。

export async function goToLoginForm(page, { fromLanding = true } = {}) {
  if (fromLanding) {
    // 給比較寬裕的逾時：只有這裡（每個測試的「第一次」進站）需要承受 Vite
    // dev server 冷啟動的轉譯時間，後續呼叫都用 fromLanding:false 跳過等待。
    await page.getByRole('button', { name: '登入平台' }).first().click({ timeout: 20000 });
  }
}

// 沒有同意紀錄（或版本落後）的既有帳號，登入後會先看到「請閱讀並同意」畫面（Sprint 12）。
// 大多數測試只是要「登入進系統」，所以登入後若出現這個畫面就順手按同意；要測閘門本身時傳
// `acceptConsent: false`。用 race 等「同意畫面」或「已進入系統（帳號選單）」其中之一，不會多等。
// 第一次登入還沒填會員資料（Sprint 52）時也會先看到「完成會員資料」，這裡一併填好（同一頁含政策同意）。
export async function acceptConsentIfAsked(page) {
  const gate = page.getByRole('button', { name: '我同意並繼續' });
  const profile = page.getByRole('heading', { name: '完成會員資料' });
  const app = page.getByRole('button', { name: /的帳號選單/ });
  await Promise.race([gate.waitFor({ timeout: 20000 }), profile.waitFor({ timeout: 20000 }), app.waitFor({ timeout: 20000 })]).catch(() => {});
  if (await profile.isVisible()) {
    await completeProfile(page);
    await Promise.race([gate.waitFor({ timeout: 20000 }), app.waitFor({ timeout: 20000 })]).catch(() => {});
  }
  if (await gate.isVisible()) await gate.click();
}

export async function completeProfile(page, { company = 'E2E 測試公司', title = '學員' } = {}) {
  await page.getByRole('heading', { name: '完成會員資料' }).waitFor({ timeout: 20000 });
  await page.getByLabel(/^公司／組織/).fill(company);
  await page.getByLabel(/^職稱/).fill(title);
  const consent = page.getByRole('checkbox', { name: /隱私權政策/ });
  if (await consent.count()) await consent.check();
  await page.getByRole('button', { name: '完成，開始使用' }).click();
  await page.getByRole('heading', { name: '完成會員資料' }).waitFor({ state: 'detached', timeout: 20000 });
}

export async function login(page, email, password, opts = {}) {
  const { acceptConsent = true, ...rest } = opts;
  await goToLoginForm(page, rest);
  await page.getByPlaceholder('you@example.com').fill(email);
  await page.getByLabel('密碼', { exact: true }).fill(password);
  await page.getByRole('button', { name: '登入帳號' }).click();
  if (acceptConsent) await acceptConsentIfAsked(page);
}

export async function register(page, name, email, password, opts) {
  await goToLoginForm(page, opts);
  await page.getByRole('tab', { name: '註冊' }).click();
  await page.getByPlaceholder('你的姓名').fill(name);
  await page.getByPlaceholder('you@example.com').fill(email);
  await page.getByLabel('密碼', { exact: true }).fill(password);
  // 註冊要先勾選同意隱私權政策與服務條款（Sprint 12）。
  await page.getByRole('checkbox', { name: /隱私權政策/ }).check();
  await page.getByRole('button', { name: /建立帳號/ }).click();
  // 註冊後第一次進站要先填會員資料（Sprint 52）。
  await completeProfile(page);
}

// 登出收在右上角的帳號選單裡（Sprint 8），先打開選單再點「登出」。
export async function logout(page) {
  await page.getByRole('button', { name: /的帳號選單/ }).click();
  await page.getByRole('menuitem', { name: '登出' }).click();
}

// 推廣期起，自行註冊（沒有邀請碼或報到碼）的帳號是試用帳號（server/src/lib/trial.js），只能用部分評量。
// 測「一般學員完整功能」的測試，註冊後用這個把帳號轉為一般學員（等同管理員在後台按「轉為一般學員」）。
export async function makeFullMember(email) {
  const { request: pwRequest } = await import('@playwright/test');
  const admin = await pwRequest.newContext({ baseURL: 'http://localhost:3001' });
  try {
    const login = await admin.post('/api/auth/login', { data: { email: 'admin@e2e.test', password: 'E2eTest1234' } });
    if (!login.ok()) throw new Error(`admin login: ${login.status()}`);
    const { users = [] } = await (await admin.get('/api/admin/overview')).json();
    const u = users.find((x) => x.email === email.toLowerCase());
    if (!u) throw new Error(`找不到使用者 ${email}`);
    if (u.trial) {
      const r = await admin.patch(`/api/admin/users/${u.id}/trial`, { data: { trial: false } });
      if (!r.ok()) throw new Error(`end trial: ${r.status()} ${await r.text()}`);
    }
  } finally {
    await admin.dispose();
  }
}

// 管理後台預設不含測試資料（isTest：e2e／example.com 帳號與名單都算）；E2E 要看自己剛建的資料時先打開這個開關。
export async function showTestData(page) {
  await page.getByLabel(/顯示測試資料/).check();
}

/** 切到管理後台的某一頁：先點選單上的「組」（左側選單或手機底部導覽），再點頁面內的分頁。 */
export async function openAdminTab(page, label) {
  const tab = ADMIN_TABS.find((t) => t.label === label);
  const group = ADMIN_GROUPS.find((g) => g.tabs.includes(tab.id));
  await page.getByRole('navigation', { name: /^(側邊導覽|主要導覽)$/ }).getByRole('button', { name: group.label, exact: true }).click();
  if (group.tabs.length > 1) await page.getByRole('navigation', { name: '管理功能' }).getByRole('button', { name: label, exact: true }).click();
}

/** 切到教練工作區的某一頁；手機放不下的功能收在底部「更多」裡。 */
export async function openCoachPage(page, label) {
  const nav = page.getByRole('navigation', { name: /^(側邊導覽|主要導覽)$/ });
  const item = nav.getByRole('button', { name: label, exact: true });
  if (!(await item.isVisible())) await nav.getByRole('button', { name: /^更多/ }).click();
  await item.click();
}
