import { test, expect } from '@playwright/test';
import { register, acceptConsentIfAsked, goToLoginForm } from './helpers.js';

// UX-1：鍵盤焦點要看得見（2px 實線外框、對比 ≥ 3:1），輸入框邊框也要 ≥ 3:1。
// 標準答案來自榕耀管顧設計系統 v1.0：focus #153F36、border-strong #6F7F79。
const lum = ([r, g, b]) => {
  const f = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const rgb = (css) => (css.match(/\d+/g) || []).slice(0, 3).map(Number);
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

test('鍵盤 Tab 到按鈕：焦點外框 2px 實線，對頁面底 ≥ 3:1', async ({ page }) => {
  await page.goto('/welcome');
  await page.getByRole('button', { name: '登入平台' }).first().waitFor({ timeout: 20000 }); // 畫面出來才按 Tab
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.locator(':focus')).toHaveCSS('outline-width', '2px'); // 有 transition 的元件要等動畫跑完
  const info = await page.evaluate(() => {
    const el = document.activeElement;
    const cs = getComputedStyle(el);
    return { tag: el.tagName, width: cs.outlineWidth, style: cs.outlineStyle, color: cs.outlineColor, bg: getComputedStyle(document.body).backgroundColor };
  });
  expect(info.tag).not.toBe('BODY');
  expect(info.width).toBe('2px');
  expect(info.style).toBe('solid');
  expect(ratio(rgb(info.color), rgb(info.bg))).toBeGreaterThanOrEqual(3);
});

test('登入頁輸入框：邊框對底色 ≥ 3:1，聚焦時有外框', async ({ page }) => {
  await page.goto('/');
  await goToLoginForm(page);
  const input = page.getByPlaceholder('you@example.com');
  await input.waitFor({ timeout: 20000 });
  const border = await input.evaluate((el) => ({ c: getComputedStyle(el).borderTopColor, bg: getComputedStyle(el).backgroundColor }));
  expect(ratio(rgb(border.c), rgb(border.bg))).toBeGreaterThanOrEqual(3);
  await input.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(input).toHaveCSS('outline-width', '2px');
  await expect(input).toHaveCSS('outline-style', 'solid');
});

test('作答量表：用鍵盤選到的那一格，外框畫在整格（label）上', async ({ page }) => {
  await page.goto('/');
  await register(page, 'E2E 焦點學員', `e2e-focus-${Date.now()}@example.com`, 'abcdef12');
  await acceptConsentIfAsked(page);
  await page.goto('/survey/ai-competency');
  const radio = page.locator('input[type="radio"].sr-only').first();
  await radio.waitFor({ timeout: 20000 });
  await radio.focus();
  await page.keyboard.press('ArrowRight');
  // 會重試的檢查：transition-all 跑完前讀到的是動畫中間值
  const label = page.locator('label:has(:focus)');
  await expect(label).toHaveCSS('outline-width', '2px');
  await expect(label).toHaveCSS('outline-style', 'solid');
});
