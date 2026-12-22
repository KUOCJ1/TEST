/* global process */
import { test, expect } from '@playwright/test';
import { register } from './helpers.js';

// 登入後從帳號選單回到平台介紹頁；兩份新說明頁在手機寬度不橫向溢出。
for (const vp of [{ w: 375, h: 812 }, { w: 1280, h: 900 }]) {
  test(`平台介紹與說明頁（${vp.w}px）`, async ({ page }) => {
    await page.setViewportSize({ width: vp.w, height: vp.h });
    await page.goto('/');
    await register(page, 'E2E 介紹頁', `e2e-about-${vp.w}-${Date.now()}@example.com`, 'abcdef12');
    await expect(page.getByRole('heading', { name: '選擇評量' })).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: /的帳號選單/ }).click();
    await page.getByRole('menuitem', { name: '平台介紹' }).click();
    await expect(page).toHaveURL(/\/welcome$/);
    await expect(page.getByText(/榕光評測是給中小企業與工作者用的評測平台/)).toBeVisible();
    const over = () => page.evaluate((w) => document.documentElement.scrollWidth - w, vp.w);
    expect(await over()).toBeLessThanOrEqual(0);
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/welcome-${vp.w}.png` });
    await page.getByRole('link', { name: '前往我的評量' }).first().click();
    await expect(page).toHaveURL(/\/home$/);

    for (const id of ['ai-course-post', 'company-ai-maturity']) {
      await page.goto(`/guide/${id}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await over(), `${id} 橫向溢出`).toBeLessThanOrEqual(0);
      if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/guide-${id}-${vp.w}.png`, fullPage: true });
    }
  });
}
