/* global process */
import { test, expect } from '@playwright/test';
import { register } from './helpers.js';

// 作答到一半離開：首頁要看得到「你有一份作答進行中」，按「繼續作答」回到原本的題目、答案還在；
// 送出之後這張卡就消失。（草稿只存在這台裝置。）
for (const vp of [{ w: 375, h: 812 }, { w: 1280, h: 900 }]) {
  test(`作答進行中提示與續答（${vp.w}px）`, async ({ page }) => {
    await page.setViewportSize({ width: vp.w, height: vp.h });
    const email = `e2e-draft-${Date.now()}${vp.w}@example.com`;
    await page.goto('/');
    await register(page, 'E2E 續答學員', email, 'abcdef12');
    await expect(page.getByRole('heading', { name: '選擇評量' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('region', { name: '作答進行中' })).toHaveCount(0);

    // 開始作答、答三題就離開。
    await page.getByRole('button', { name: '開始作答' }).first().click();
    await page.waitForSelector('fieldset[data-question-id]', { timeout: 10000 });
    const fieldsets = page.locator('fieldset[data-question-id]');
    for (let i = 0; i < 3; i++) await fieldsets.nth(i).locator('label').nth(2).click();
    await page.goto('/home');
    await expect(page.getByRole('heading', { name: '選擇評量' })).toBeVisible({ timeout: 15000 });

    // 首頁有提示，且第一屏看得到、不橫向溢出。
    const card = page.getByRole('region', { name: '作答進行中' });
    await expect(card).toBeVisible();
    await expect(card).toContainText('你有一份作答進行中');
    await expect(card).toContainText('已作答 3 題');
    await expect(card.getByRole('button', { name: '繼續作答' })).toBeVisible();
    const box = await card.boundingBox();
    expect(box.y, '提示卡在第一屏內').toBeLessThan(vp.h);
    const over = await page.evaluate((w) => document.documentElement.scrollWidth - w, vp.w);
    expect(over).toBeLessThanOrEqual(0);
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/draft-resume-${vp.w}.png` });

    // 一鍵繼續：回到題目，前三題的答案還在。
    await card.getByRole('button', { name: '繼續作答' }).click();
    await page.waitForSelector('fieldset[data-question-id]', { timeout: 10000 });
    await expect(page.locator('fieldset[data-question-id] input:checked')).toHaveCount(3);

    // 答完送出：提示消失。
    const sets = page.locator('fieldset[data-question-id]');
    const n = await sets.count();
    for (let i = 3; i < n; i++) await sets.nth(i).locator('label').nth(2).click();
    await page.getByRole('button', { name: /送出評測/ }).click();
    await expect(page.getByText('您的總得分')).toBeVisible({ timeout: 10000 });
    await page.goto('/home');
    await expect(page.getByRole('heading', { name: '選擇評量' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('region', { name: '作答進行中' })).toHaveCount(0);
  });
}
