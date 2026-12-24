/* global process */
import { test, expect, request as pwRequest } from '@playwright/test';
import { acceptConsentIfAsked, openAdminTab } from './helpers.js';

// Sprint D1／D2：管理後台——工作台、分組導覽、?tab= 網址參數；三種寬度都不橫向捲動。設了 SHOTS_DIR 就存截圖。
const API = 'http://localhost:3001';
const SHOTS = process.env.SHOTS_DIR;

async function adminContext(browser, viewport, extra = {}) {
  const admin = await pwRequest.newContext({ baseURL: API });
  await admin.post('/api/auth/login', { data: { email: 'admin@e2e.test', password: 'E2eTest1234' } });
  await admin.post('/api/auth/consent', { data: { accept: true } });
  return browser.newContext({ storageState: await admin.storageState(), viewport, ...extra });
}
const noOverflow = async (page, label) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over, `${label} 橫向溢出 ${over}px`).toBeLessThanOrEqual(0);
};

for (const [label, size, mobile] of [['桌機', { width: 1280, height: 900 }, false], ['平板', { width: 800, height: 1000 }, false], ['手機', { width: 375, height: 800 }, true]]) {
  test(`${label}：管理後台預設工作台、分組導覽、網址記得分頁、不橫向捲動`, async ({ browser }) => {
    const ctx = await adminContext(browser, size, mobile ? { isMobile: true, hasTouch: true } : {});
    const page = await ctx.newPage();
    await page.goto('/admin');
    await acceptConsentIfAsked(page);
    // 預設是工作台：八張卡片
    for (const name of ['新名單', '今天要聯繫', '可以結案的班', '寄信', '資料庫備份', '管理員帳號的兩步驟驗證', 'AI 小幫手', '題庫啟用狀態']) await expect(page.getByRole('region', { name })).toBeVisible({ timeout: 20000 });
    await noOverflow(page, `${label}工作台`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/d-workbench-${label}.png`, fullPage: false });

    // 第一層：桌機與平板在左側、手機在底部，五項；第二層是頁面內的分頁。
    const nav = page.getByRole('navigation', { name: mobile ? '主要導覽' : '側邊導覽' });
    await expect(page.getByRole('navigation', { name: mobile ? '側邊導覽' : '主要導覽' })).toBeHidden();
    const go = (name) => openAdminTab(page, name);
    await expect(nav.getByRole('button')).toHaveCount(5);
    for (const g of ['工作台', '營運', '名單與面談', '題庫與資料', '帳號與安全']) await expect(nav.getByRole('button', { name: g, exact: true })).toBeVisible();
    for (const b of await nav.getByRole('button').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
    // 工作區切換：三個都看得到，切到教練再切回來
    const sw = page.getByRole('navigation', { name: '切換工作區' });
    await expect(sw.getByRole('button')).toHaveCount(3);
    await sw.getByRole('button', { name: '教練後台' }).click();
    await expect(page).toHaveURL(/\/coach$/);
    await expect(nav.getByRole('button', { name: '班級總覽' })).toHaveAttribute('aria-current', 'page');
    await sw.getByRole('button', { name: '管理後台' }).click();
    await expect(page.getByRole('region', { name: '新名單' })).toBeVisible({ timeout: 15000 });
    // 切分頁 → 網址帶 ?tab=；重新整理仍在那一頁；上一頁回到工作台
    await go('用戶管理');
    await expect(page).toHaveURL(/tab=users/);
    await expect(page.getByLabel('搜尋姓名或 Email')).toBeVisible({ timeout: 15000 });
    await noOverflow(page, `${label}用戶管理`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/d-users-${label}.png`, fullPage: false });
    await page.reload();
    await expect(page).toHaveURL(/tab=users/);
    await expect(page.getByLabel('搜尋姓名或 Email')).toBeVisible({ timeout: 15000 });
    await page.goBack();
    await expect(page.getByRole('region', { name: '新名單' })).toBeVisible({ timeout: 15000 });

    // 工作台的「前往」：到名單
    await page.getByRole('region', { name: '新名單' }).getByRole('button', { name: '前往名單' }).click();
    await expect(page).toHaveURL(/tab=leads/);
    await expect(page.getByRole('region', { name: '名單' })).toBeVisible({ timeout: 15000 });
    await noOverflow(page, `${label}名單`);
    await expect(nav.getByRole('button', { name: '名單與面談' })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('button', { name: '工作台' })).not.toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('navigation', { name: '管理功能' }).getByRole('button', { name: '名單', exact: true })).toHaveAttribute('aria-current', 'page');
    if (!mobile) await page.mouse.move(900, 600); // 滑鼠移開，截圖不要帶到 hover 底色
    await page.waitForTimeout(400); // 等 transition-colors 結束
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/d-leads-${label}.png`, fullPage: false });
    // 直接開網址
    await page.goto('/admin?tab=audit');
    await expect(page.getByRole('heading', { name: '帳號與安全' })).toBeVisible();
    await noOverflow(page, `${label}稽核紀錄`);
    await ctx.close();
  });
}
