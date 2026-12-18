import { test, expect, request as pwRequest } from '@playwright/test';

// 第一次登入的會員資料（Sprint 52）：沒填完前伺服器只放行填資料；網頁上一頁填完（含選填欄位）就進到系統，
// 之後在個人設定可以修改。E2E 沒有設定 GOOGLE_CLIENT_ID，登入頁維持 Email 表單（Google 按鈕不出現）。

const API = 'http://localhost:3001';

test('舊帳號（沒有會員資料）：伺服器擋其他功能；登入後一頁填完就進系統；個人設定可修改', async ({ browser }) => {
  const email = `e2e-profile-${Date.now()}@example.com`;
  const api = await pwRequest.newContext({ baseURL: API });
  const reg = await api.post('/api/auth/register', { data: { acceptPolicy: true, name: '資料測試', email, password: 'abcdef12' } });
  expect(reg.ok()).toBeTruthy();
  expect((await reg.json()).user.needsProfile).toBe(true);
  const blocked = await api.get('/api/goals');
  expect(blocked.status()).toBe(428);
  expect((await api.get('/api/auth/providers')).ok()).toBeTruthy();

  const ctx = await browser.newContext({ storageState: await api.storageState(), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('/home');
  await expect(page.getByRole('heading', { name: '完成會員資料' })).toBeVisible({ timeout: 20000 });
  const done = page.getByRole('button', { name: '完成，開始使用' });
  await expect(done).toBeDisabled();
  await page.getByLabel(/^公司／組織/).fill('範例商行');
  await page.getByLabel(/^職稱/).fill('經理');
  await page.getByLabel(/^部門/).fill('業務部');
  await page.getByLabel(/^公司人數/).selectOption('10–50人');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await done.click();
  await expect(page.getByRole('button', { name: /的帳號選單/ })).toBeVisible({ timeout: 20000 });
  expect((await api.get('/api/goals')).status()).not.toBe(428);

  await page.goto('/profile');
  const card = page.getByRole('region', { name: '會員資料' });
  await expect(card.getByLabel(/^部門/)).toHaveValue('業務部');
  await card.getByLabel(/^手機/).fill('0912000000');
  await card.getByRole('button', { name: '儲存會員資料' }).click();
  await expect(card).toContainText('已儲存');
  const me = await (await api.get('/api/auth/me')).json();
  expect(me.user.profile.phone).toBe('0912000000');
});
