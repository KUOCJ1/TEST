/* global process */
import { test, expect, request as pwRequest } from '@playwright/test';
import { acceptConsentIfAsked } from './helpers.js';

// Sprint E5：管理後台「AI 營運員」分頁。伺服器端的營運員功能預設關閉，這裡只驗證畫面：
// 用 page.route 假造三支管理 API 的回應（金鑰一把、待核准一筆、活動一筆），三種寬度都不橫向捲動、觸控目標 ≥ 44px。
const API = 'http://localhost:3001';
const SHOTS = process.env.SHOTS_DIR;
const NOW = '2026-12-21T09:30:00.000Z';

async function adminContext(browser, viewport, extra = {}) {
  const admin = await pwRequest.newContext({ baseURL: API });
  await admin.post('/api/auth/login', { data: { email: 'admin@e2e.test', password: 'E2eTest1234' } });
  await admin.post('/api/auth/consent', { data: { accept: true } });
  return browser.newContext({ storageState: await admin.storageState(), viewport, ...extra });
}

for (const [label, size, mobile] of [['桌機', { width: 1280, height: 900 }, false], ['平板', { width: 768, height: 1000 }, false], ['手機', { width: 375, height: 800 }, true]]) {
  test(`${label}：AI 營運員分頁顯示金鑰、待核准與活動，不橫向捲動`, async ({ browser }) => {
    const ctx = await adminContext(browser, size, mobile ? { isMobile: true, hasTouch: true } : {});
    const page = await ctx.newPage();
    await page.route('**/api/admin/ai-operator/keys', (r) => r.request().method() === 'GET' ? r.fulfill({ json: {
      enabled: true, totpEnabled: true, ipAllowlist: false,
      limits: { maxActive: 3, defaultTtlDays: 90, maxTtlDays: 180, perMinute: 60, writesPerMinute: 20 },
      keys: [{ id: 'k1', name: 'Claude 營運', prefix: 'aiop_ab12cd34', status: 'active', daysLeft: 80, expiresAt: NOW, lastUsedAt: NOW, lastUsedIp: '203.0.113.7', revokedAt: null }],
    } }) : r.continue());
    await page.route('**/api/admin/ai-operator/approvals', (r) => r.fulfill({ json: { approvals: [
      { id: 'a1', status: 'pending', kindLabel: '結案並封存班級', summary: '封存「示範班」（12 人）；封存後教練端唯讀，資料保存 1 年', keyName: 'Claude 營運', createdAt: NOW, expiresAt: NOW },
    ] } }));
    await page.route('**/api/admin/ai-operator/activity', (r) => r.fulfill({ json: { callsToday: 7, lastCallAt: NOW, recent: [
      { ts: NOW, keyName: 'Claude 營運', method: 'GET', path: '/api/operator/groups', status: 200, tier: 'A' },
    ] } }));

    await page.goto('/admin?tab=operator');
    await acceptConsentIfAsked(page);
    await expect(page.getByRole('heading', { name: '待核准' })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('封存「示範班」', { exact: false })).toBeVisible();
    await expect(page.getByText(/aiop_ab12cd34…/)).toBeVisible();
    await expect(page.getByText('今天呼叫 7 次', { exact: false })).toBeVisible();
    for (const name of ['核准並執行', '拒絕', '撤銷', '產生金鑰']) {
      const box = await page.getByRole('button', { name }).first().boundingBox();
      expect(box.height, `${name} 觸控高度`).toBeGreaterThanOrEqual(44);
    }
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over, `${label}橫向溢出 ${over}px`).toBeLessThanOrEqual(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/e-operator-${label}.png`, fullPage: true });
    await ctx.close();
  });
}
