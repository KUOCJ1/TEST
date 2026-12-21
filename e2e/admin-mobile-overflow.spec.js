/* global process */
import { test, expect, request as pwRequest } from '@playwright/test';
import { acceptConsentIfAsked } from './helpers.js';

// UAT DEF-002／DEF-010：管理後台在 375px 手機寬度下，班別與發佈、稽核紀錄、系統狀態、批次上傳、用戶管理不得橫向溢出。
// 注意：手機模擬下 window.innerWidth 會跟著內容變寬，所以一律拿「設定的視窗寬度」當基準，不能用 innerWidth。
const API = 'http://localhost:3001';
const SHOTS = process.env.SHOTS_DIR;
const TABS = ['groups', 'audit', 'system', 'import', 'users'];

for (const [label, width, mobile] of [['手機 375', 375, true], ['平板 768', 768, false], ['桌機 1280', 1280, false]]) {
  test(`${label}：管理後台幾個容易撐寬的分頁不橫向捲動、按鈕不被截掉`, async ({ browser }) => {
    test.setTimeout(120000);
    const admin = await pwRequest.newContext({ baseURL: API });
    await admin.post('/api/auth/login', { data: { email: 'admin@e2e.test', password: 'E2eTest1234' } });
    await admin.post('/api/auth/consent', { data: { accept: true } });
    // DEF-010：另一位名字與 Email 都很長的教練，「轉給其他教練」下拉會被最長的選項撐寬（436px）。
    const coach = await pwRequest.newContext({ baseURL: API });
    const suffix = `${Date.now()}${width}`;
    const reg = await coach.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '教練', name: '名字很長很長的測試教練王大明（資深顧問）', email: `very-long-coach-address-for-overflow-check-${suffix}@some-very-long-company-domain-name.example.com`, password: 'abcdef12' } });
    expect(reg.ok(), '註冊長名字教練').toBeTruthy();
    expect((await admin.patch(`/api/admin/users/${(await reg.json()).user.id}/role`, { data: { role: 'coach' } })).ok()).toBeTruthy();
    // 一個名稱很長的班別：班別卡片、用戶管理的「依班級篩選」下拉都會被撐寬。
    await admin.post('/api/coach/groups', { data: { name: '[測試] 手機版溢出檢查用的很長班級名稱：包含公司名稱、梯次與場次說明', companyName: '某某股份有限公司（很長的公司名稱，用來檢查版面）', assessmentId: 'ai-competency' } });

    const ctx = await browser.newContext({ storageState: await admin.storageState(), viewport: { width, height: 900 }, ...(mobile ? { isMobile: true, hasTouch: true } : {}) });
    const page = await ctx.newPage();
    for (const tab of TABS) {
      await page.goto(`/admin?tab=${tab}`);
      await acceptConsentIfAsked(page);
      await page.waitForLoadState('networkidle');
      await expect(page.getByRole('navigation', { name: '主要導覽' }).or(page.getByRole('banner')).first()).toBeVisible();
      await page.waitForTimeout(600);
      const over = await page.evaluate((w) => document.documentElement.scrollWidth - w, width);
      expect(over, `${label}「${tab}」橫向溢出 ${over}px`).toBeLessThanOrEqual(0);
      // 內容區的表單欄位與按鈕都要完整在畫面內（右緣不超過視窗寬度）。
      const clipped = await page.evaluate((w) => [...document.querySelectorAll('main select, main input, main button, main textarea')]
        .filter((el) => !el.closest('nav') && !el.closest('[class*="overflow-x-auto"]'))
        .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > w + 1; })
        .map((el) => `${el.tagName.toLowerCase()}:${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 24)}`), width);
      expect(clipped, `${label}「${tab}」被截掉的欄位或按鈕`).toEqual([]);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/def002-${tab}-${width}.png`, fullPage: true });
    }
    await ctx.close();
  });
}
