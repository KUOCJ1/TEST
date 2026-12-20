/* global process */
import { test, expect } from '@playwright/test';

// 新版本提示：有新版時畫面角落出現提示，按「立即更新」才換版；手機與桌機都不能橫向溢出、不能被底部導覽蓋住。
// （開發伺服器不註冊 Service Worker，這裡直接呼叫更新模組，驗畫面與互動。）
const SHOTS = process.env.STAGE_SHOTS || '';

async function showBanner(page) {
  await page.goto('/');
  await page.evaluate(async () => {
    const m = await import('/src/survey/pwa/updatePrompt.js');
    window.__applied = 0;
    m.markUpdateAvailable(() => { window.__applied += 1; });
  });
}

for (const vp of [{ name: 'mobile-375', width: 375, height: 760 }, { name: 'desktop-1280', width: 1280, height: 800 }]) {
  test(`新版本提示（${vp.name}）：顯示、不溢出、按下去才換版`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await showBanner(page);
    const banner = page.getByRole('status').filter({ hasText: '有新版本可以使用' });
    await expect(banner).toBeVisible();
    const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: window.innerWidth }));
    expect(m.doc).toBeLessThanOrEqual(m.vw);
    const box = await banner.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
    expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
    const btn = await page.getByRole('button', { name: '立即更新' }).boundingBox();
    expect(btn.height).toBeGreaterThanOrEqual(44);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/update-banner-${vp.name}.png` });
    // 還沒按之前不會換版。
    expect(await page.evaluate(() => window.__applied)).toBe(0);
    await page.getByRole('button', { name: '立即更新' }).click();
    expect(await page.evaluate(() => window.__applied)).toBe(1);
    await expect(banner).toBeHidden();
  });
}

test('新版本提示：按「稍後」只收起，不換版', async ({ page }) => {
  await showBanner(page);
  await page.getByRole('button', { name: '稍後再更新' }).click();
  await expect(page.getByRole('status').filter({ hasText: '有新版本可以使用' })).toBeHidden();
  expect(await page.evaluate(() => window.__applied)).toBe(0);
});
