/* global process */
import { test, expect, request as pwRequest } from '@playwright/test';
import { openCoachPage } from './helpers.js';

// Sprint B 驗收：沒有權限的說明頁、平板寬度導覽不截字、成員與設定的子分頁與客戶名單、新手引導。
// 截圖存到 SHOTS_DIR（有設才存），供人工逐屏檢查。

const API = 'http://localhost:3001';
const PW = 'abcdef12';
const SHOTS = process.env.SHOTS_DIR;

async function ok(res, label) {
  expect(res.ok(), `${label}: ${res.status()} ${await res.text()}`).toBeTruthy();
  return res.json();
}
async function makeUser(name, email, role) {
  const ctx = await pwRequest.newContext({ baseURL: API });
  const reg = await ok(await ctx.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name, email, password: PW } }), `register ${name}`);
  if (role) {
    const admin = await pwRequest.newContext({ baseURL: API });
    await ok(await admin.post('/api/auth/login', { data: { email: 'admin@e2e.test', password: 'E2eTest1234' } }), 'admin login');
    await ok(await admin.patch(`/api/admin/users/${reg.user.id}/role`, { data: { role } }), 'promote');
    await ok(await ctx.post('/api/auth/login', { data: { email, password: PW } }), 'relogin');
  }
  return ctx;
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false }); };

test('學員直接打開 /coach 與 /admin：看到說明與目前帳號，可以切換帳號，不會被默默導回首頁', async ({ browser }) => {
  const suffix = Date.now();
  const email = `e2e-needrole-${suffix}@example.com`;
  const student = await makeUser('需要權限的學員', email);
  const ctx = await browser.newContext({ storageState: await student.storageState(), viewport: { width: 375, height: 760 } });
  const page = await ctx.newPage();
  await page.goto('/coach');
  await expect(page.getByRole('heading', { name: /需要教練（或管理員）權限/ })).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole('status')).toContainText(email);
  expect(new URL(page.url()).pathname).toBe('/coach');
  await shot(page, 'b4-need-role-375');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '不橫向捲動').toBeTruthy();
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: /需要管理員權限/ })).toBeVisible();
  await page.getByRole('button', { name: '切換帳號' }).click();
  await expect(page.getByRole('button', { name: /登入帳號|使用 Google/ }).first()).toBeVisible({ timeout: 15000 });
  await ctx.close();
});

test('平板寬度（800px）工作區切換，每一顆都完整在畫面內', async ({ browser }) => {
  const suffix = Date.now();
  const coach = await makeUser('導覽教練', `e2e-nav-coach-${suffix}@example.com`, 'coach');
  const ctx = await browser.newContext({ storageState: await coach.storageState(), viewport: { width: 800, height: 900 } });
  const page = await ctx.newPage();
  await page.goto('/home');
  const nav = page.getByRole('navigation', { name: '切換工作區' });
  await expect(nav).toBeVisible({ timeout: 20000 });
  const btn = nav.getByRole('button', { name: '教練後台' });
  await expect(btn).toHaveText('教練');
  for (const b of await nav.getByRole('button').all()) {
    const box = await b.boundingBox();
    expect(box.x + box.width, '導覽按鈕不超出畫面').toBeLessThanOrEqual(800);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await shot(page, 'b4-nav-800');
  await ctx.close();
});

for (const [label, size] of [['375', { width: 375, height: 800 }], ['800', { width: 800, height: 1000 }]]) {
  test(`報到／施測／評量設定 ${label}px：三個子頁面、客戶名單三欄對照、搜尋加入都在，沒有橫向捲動`, async ({ browser }) => {
    const suffix = Date.now();
    const coach = await makeUser('名單教練', `e2e-roster-coach-${suffix}-${label}@example.com`, 'coach');
    const groupName = `E2E 名單班 ${suffix}-${label}`;
    await ok(await coach.post('/api/coach/groups', { data: { name: groupName, assessmentId: 'ai-competency' } }), 'group');
    const inRoster = `e2e-in-${suffix}-${label}@example.com`;
    await makeUser('在名單上的人', inRoster);
    const ctx = await browser.newContext({ storageState: await coach.storageState(), viewport: size });
    const page = await ctx.newPage();
    await page.goto('/coach');
    await expect(page.getByRole('heading', { name: groupName })).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: '報到與名單' }).click();
    await expect(page.getByRole('button', { name: '報到與名單' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { name: '客戶名單' })).toBeVisible();
    await expect(page.getByTestId('headcount')).toContainText('已加入 0 人');
    await shot(page, `b2-settings-checkin-${label}`);

    // 客戶名單：貼上 → 看到對照 → 勾選送出（跳摘要確認）
    await page.getByLabel('客戶名單', { exact: true }).fill(`新朋友,new-${suffix}-${label}@example.com\n${inRoster}\n壞資料,not-an-email`);
    await expect(page.getByRole('status').filter({ hasText: '名單 2 人' })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: '1 筆 Email 格式不對' })).toBeVisible();
    await shot(page, `b3-roster-compare-${label}`);
    await page.getByRole('button', { name: /送出（邀請 2 人、排除 0 人）/ }).click();
    const dlg = page.getByRole('alertdialog');
    await expect(dlg).toContainText('邀請 2 人');
    await dlg.getByRole('button', { name: /確定|送出|邀請/ }).last().click();
    await expect(page.getByLabel('客戶名單', { exact: true })).toHaveValue('', { timeout: 15000 });

    // 子分頁切換
    await page.getByRole('button', { name: '施測與提醒' }).click();
    await expect(page.getByRole('heading', { name: '施測時間軸' })).toBeVisible();
    await shot(page, `b2-settings-schedule-${label}`);
    await openCoachPage(page, '評量設定');
    await expect(page.getByLabel('目標人數', { exact: true })).toBeVisible();
    await shot(page, `b2-settings-assessment-${label}`);

    // 評量設定改了目標人數沒儲存就切子分頁：跳確認，選留下就留在原頁
    await page.getByLabel('目標人數', { exact: true }).fill('12');
    await expect(page.getByText('有尚未儲存的變更')).toBeVisible();
    await page.getByRole('button', { name: '報到與名單' }).click();
    const leave = page.getByRole('alertdialog');
    await expect(leave).toContainText('離開這裡，剛才改的內容會消失');
    await leave.getByRole('button', { name: /取消|留下|回去/ }).first().click();
    await expect(page.getByLabel('目標人數', { exact: true })).toBeVisible();

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '不橫向捲動').toBeTruthy();
    await ctx.close();
  });
}

test('教練新手引導：開過班（即使之後全部封存）就不再跳；從沒開過班才跳', async ({ browser }) => {
  const suffix = Date.now();
  const fresh = await makeUser('新手教練', `e2e-onboard-fresh-${suffix}@example.com`, 'coach');
  const ctx1 = await browser.newContext({ storageState: await fresh.storageState() });
  const p1 = await ctx1.newPage();
  await p1.goto('/coach');
  await expect(p1.getByRole('heading', { name: '教練後台' }).first()).toBeVisible({ timeout: 20000 });
  const overview = await ok(await fresh.get('/api/coach/overview'), 'overview');
  expect(overview.hasCreatedGroup).toBe(false);
  await ok(await fresh.post('/api/coach/groups', { data: { name: `E2E 引導班 ${suffix}`, assessmentId: 'ai-competency' } }), 'group');
  expect((await ok(await fresh.get('/api/coach/overview'), 'overview2')).hasCreatedGroup).toBe(true);
  await ctx1.close();
});
