/* global process */
import { test, expect } from '@playwright/test';
import { register } from './helpers.js';

// 專用入口 /company-check：陌生用戶不用登入就能看到入口頁；手機與桌機都不橫向溢出；同意沒勾不能繼續；
// 連結失效會說明；已登入的人打開它直接進企業 AI 成熟度評測。
// （E2E 後端沒有設定寄信，所以「寄出連結」會看到「目前無法寄送」；完整的寄信、點連結、建帳號流程由後端測試與元件測試涵蓋。）
for (const vp of [{ w: 375, h: 812 }, { w: 1280, h: 900 }]) {
  test(`入口頁（${vp.w}px）：看得到說明與表單、不溢出、同意沒勾不能繼續`, async ({ page }) => {
    await page.setViewportSize({ width: vp.w, height: vp.h });
    await page.goto('/company-check');
    await expect(page.getByRole('heading', { name: '企業 AI 成熟度評測', level: 1 })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('約 9 分鐘')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /隱私權政策/ })).not.toBeChecked();
    // 陌生用戶：沒有密碼欄、沒有公司與職稱欄。
    await expect(page.locator('input[type=password]')).toHaveCount(0);
    const over = await page.evaluate((w) => document.documentElement.scrollWidth - w, vp.w);
    expect(over, `橫向溢出 ${over}px`).toBeLessThanOrEqual(0);

    await page.getByLabel(/用 Email 開始/).fill('boss@company.example.com');
    await page.getByRole('button', { name: '寄登入連結給我' }).click();
    await expect(page.getByText(/請先勾選上面的同意/)).toBeVisible();
    await page.getByRole('checkbox', { name: /隱私權政策/ }).check();
    await page.getByRole('button', { name: '寄登入連結給我' }).click();
    await expect(page.getByRole('alert')).toContainText(/目前無法寄送登入連結/); // E2E 後端沒設定寄信
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/company-check-${vp.w}.png`, fullPage: true });
  });
}

test('連結失效：說明原因，表單還在可以重寄', async ({ page }) => {
  await page.goto('/company-check?link=' + 'f'.repeat(48));
  await expect(page.getByRole('alert').first()).toContainText(/失效|用過/, { timeout: 20000 });
  await expect(page.getByRole('button', { name: '寄登入連結給我' })).toBeVisible();
});

test('已登入的人打開 /company-check：直接進企業 AI 成熟度評測', async ({ page }) => {
  await page.goto('/');
  await register(page, 'E2E 入口測試', `e2e-entry-${Date.now()}@example.com`, 'abcdef12');
  await expect(page.getByRole('heading', { name: '選擇評量' })).toBeVisible({ timeout: 15000 });
  await page.goto('/company-check');
  await expect(page).toHaveURL(/\/company-maturity$/, { timeout: 15000 });
});
