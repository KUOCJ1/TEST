import { test, expect, request as pwRequest } from '@playwright/test';
import { completeProfile } from './helpers.js';

// 登入入口的網址與流程（Sprint 53）：/login、/register、/join、/join/:代碼、/forgot-password；返回鍵；邀請碼與報到碼。

const API = 'http://localhost:3001';
const PW = 'abcdef12';
const day = 864e5;
const MOBILE = { width: 375, height: 800 };

async function ok(res, label) {
  expect(res.ok(), `${label}: ${res.status()} ${await res.text()}`).toBeTruthy();
  return res.json();
}

async function setupClass(sfx) {
  const admin = await pwRequest.newContext({ baseURL: API });
  await ok(await admin.post('/api/auth/login', { data: { email: 'admin@e2e.test', password: 'E2eTest1234' } }), 'admin login');
  const coach = await pwRequest.newContext({ baseURL: API });
  const reg = await ok(await coach.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name: '路由教練', email: `route-coach-${sfx}@example.com`, password: PW } }), 'coach');
  await ok(await admin.patch(`/api/admin/users/${reg.user.id}/role`, { data: { role: 'coach' } }), 'promote');
  await ok(await coach.post('/api/auth/login', { data: { email: `route-coach-${sfx}@example.com`, password: PW } }), 'coach login');
  const g = await ok(await coach.post('/api/coach/groups', { data: { name: `路由班 ${sfx}`, assessmentId: 'ai-competency' } }), 'group');
  await ok(await coach.put(`/api/coach/groups/${g.group.id}`, {
    data: { startDate: new Date(Date.now() - day).toISOString(), endDate: new Date(Date.now() + day).toISOString() },
  }), 'window');
  const { group } = await ok(await coach.post(`/api/coach/groups/${g.group.id}/join-code`), 'join code');
  await admin.dispose();
  return { coach, gid: g.group.id, groupName: `路由班 ${sfx}`, joinCode: group.joinCode };
}

for (const [name, viewport] of [['手機 375', MOBILE], ['電腦 1280', { width: 1280, height: 800 }]]) {
  test(`${name}：/login /register /join /forgot-password 都能直接開，不白屏、不橫向捲動、沒有主控台錯誤`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const checks = [
      ['/login', () => expect(page.getByRole('tab', { name: '登入' })).toHaveAttribute('aria-selected', 'true')],
      ['/register', () => expect(page.getByRole('radio', { name: '我自己註冊' })).toHaveAttribute('aria-checked', 'true')],
      ['/join', () => expect(page.getByRole('radio', { name: '我有邀請碼' })).toHaveAttribute('aria-checked', 'true')],
      ['/forgot-password', () => expect(page.getByRole('heading', { name: '忘記密碼' })).toBeVisible()],
    ];
    for (const [path, assertion] of checks) {
      await page.goto(path);
      await assertion();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByText(/繼續即代表你已閱讀並同意/)).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${path} 水平溢出`).toBeLessThanOrEqual(0);
    }
    expect(errors, errors.join('\n')).toHaveLength(0);
    await ctx.close();
  });
}

test('返回鍵：首頁 → 登入 → 註冊（分頁用 replace）→ 返回直接回首頁；前進回註冊；重新整理停在同一頁', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '登入平台' }).first().click({ timeout: 20000 });
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole('tab', { name: '註冊' }).click();
  await expect(page).toHaveURL(/\/register$/);
  await page.reload();
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByRole('tab', { name: '註冊' })).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('button', { name: '登入平台' }).first()).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/\/register$/);
  // 「返回首頁」按鈕
  await page.getByRole('button', { name: /返回首頁/ }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('/join/:報到碼（8 碼）：顯示「你正在加入班級」；註冊後自動入班並到評量作答頁', async ({ browser }) => {
  const sfx = Date.now();
  const { coach, gid, groupName, joinCode } = await setupClass(sfx);
  const ctx = await browser.newContext({ viewport: MOBILE });
  const page = await ctx.newPage();
  await page.goto(`/join/${joinCode}`);
  await expect(page.getByText('你正在加入班級')).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(groupName)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/join/${joinCode}$`)); // 代碼留在網址上
  const email = `route-learner-${sfx}@example.com`;
  await page.getByPlaceholder('你的姓名').fill('路由學員');
  await page.getByPlaceholder('you@example.com').fill(email);
  await page.getByLabel('密碼', { exact: true }).fill(PW);
  await page.getByRole('checkbox', { name: /隱私權政策/ }).check();
  await page.getByRole('button', { name: /建立帳號/ }).click();
  await completeProfile(page);
  await expect(page).toHaveURL(/\/survey\/ai-competency/, { timeout: 20000 });
  const detail = await ok(await coach.get(`/api/coach/groups/${gid}`), 'detail');
  expect(detail.members.map((m) => m.email)).toContain(email);
  await ctx.close();
});

test('/join/:邀請碼（10 碼）：自動帶入邀請碼、Email 鎖定；註冊後自動入班；在 /join 輸入邀請碼會前往 /join/:代碼', async ({ browser }) => {
  const sfx = Date.now();
  const { coach, gid, groupName } = await setupClass(sfx);
  const email = `route-invited-${sfx}@example.com`;
  const roster = await ok(await coach.post(`/api/coach/groups/${gid}/roster`, { data: { entries: [{ name: '小華', email }] } }), 'roster');
  const [invite] = roster.memberInvites;
  const ctx = await browser.newContext({ viewport: MOBILE });
  const page = await ctx.newPage();
  // 從 /join 輸入邀請碼（邀請碼入口在最上面）
  await page.goto('/join');
  await page.getByLabel('邀請碼', { exact: true }).fill(invite.code);
  await page.getByRole('button', { name: '前往加入班級' }).click();
  await expect(page).toHaveURL(new RegExp(`/join/${invite.code}$`), { timeout: 20000 });
  await expect(page.getByText('邀請你加入班級')).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(groupName)).toBeVisible();
  const emailInput = page.getByPlaceholder('you@example.com');
  await expect(emailInput).toHaveValue(email);
  await expect(emailInput).toHaveAttribute('readonly', '');
  await page.getByLabel('密碼', { exact: true }).fill(PW);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: '完成註冊並加入班級' }).click();
  await completeProfile(page);
  await expect(page).toHaveURL(/\/survey\/ai-competency/, { timeout: 20000 });
  const detail = await ok(await coach.get(`/api/coach/groups/${gid}`), 'detail');
  expect(detail.members.map((m) => m.email)).toContain(email);
  await ctx.close();
});

test('忘記密碼：沒設定寄信時顯示原因與 info@rong-rise.com；舊的 ?reset= 連結照常能設新密碼', async ({ browser }) => {
  const sfx = Date.now();
  const email = `route-forgot-${sfx}@example.com`;
  const api = await pwRequest.newContext({ baseURL: API });
  await ok(await api.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name: '忘記密碼', email, password: PW } }), 'register');
  const ctx = await browser.newContext({ viewport: MOBILE });
  const page = await ctx.newPage();
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill(email);
  await page.getByRole('button', { name: '寄重設連結到我的 Email' }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await expect(page.getByPlaceholder('you@example.com')).toHaveValue(email);
  await page.getByRole('button', { name: '寄送重設連結' }).click();
  // E2E 後端沒有 SMTP：顯示原因與聯絡信箱
  await expect(page.getByRole('alert')).toContainText('info@rong-rise.com');
  // 返回鍵回到登入
  await page.goBack();
  await expect(page).toHaveURL(/\/login$/);
  // 重設連結（管理員產生的與信件寄出的同一種）
  const admin = await pwRequest.newContext({ baseURL: API });
  await ok(await admin.post('/api/auth/login', { data: { email: 'admin@e2e.test', password: 'E2eTest1234' } }), 'admin');
  const { users } = await ok(await admin.get('/api/admin/overview'), 'overview');
  const { token } = await ok(await admin.post(`/api/admin/users/${users.find((u) => u.email === email).id}/reset-token`), 'token');
  await page.goto(`/?reset=${token}`);
  await page.locator('input[type=password]').nth(0).fill('NewPass987x');
  await page.locator('input[type=password]').nth(1).fill('NewPass987x');
  await page.getByRole('button', { name: '重設密碼' }).click();
  await expect(page.getByText(/密碼已重設/)).toBeVisible({ timeout: 20000 });
  await expect(page).toHaveURL(/\/login$/, { timeout: 20000 }); // 重設完直接到登入頁
  await ctx.close();
});
