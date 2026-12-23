/* global process */
import { test, expect } from '@playwright/test';
import { register } from './helpers.js';

// 榕蔭光斑第二階段：按鈕／卡片回饋、四步驟連線、作答勾選、進度條、送出光斑；「減少動態」時全部關閉。
// 設了 GLOW_SHOTS 就存截圖供人工檢查。
const SHOTS = process.env.GLOW_SHOTS || '';
const shot = (page, name, opts) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png`, ...opts }) : null);
const css = (loc, prop, pseudo) => loc.evaluate((el, [p, ps]) => getComputedStyle(el, ps || null).getPropertyValue(p), [prop, pseudo]);
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const reduced of [false, true]) {
  const label = reduced ? '減少動態' : '一般';

  test(`介紹頁互動（${label}）：主要按鈕、工具卡片、四步驟連線`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: reduced ? 'reduce' : 'no-preference' });
    const page = await context.newPage();
    await page.goto('/welcome');

    const cta = page.getByRole('button', { name: '立即開始' });
    await cta.hover();
    await expect.poll(() => css(cta, 'transform')).toBe(reduced ? 'none' : 'matrix(1, 0, 0, 1, 0, -1)');
    if (reduced) expect(await css(cta, 'display', '::after')).toBe('none');
    else expect(await css(cta, 'animation-name', '::after')).toBe('btn-sweep');
    await page.mouse.down();
    await expect.poll(() => css(cta, 'transform')).toBe(reduced ? 'none' : 'matrix(0.97, 0, 0, 0.97, 0, 0)');
    await page.mouse.move(2, 2);
    await page.mouse.up();

    const card = page.locator('.tool-card').first();
    await card.scrollIntoViewIfNeeded();
    const box = await card.boundingBox();
    await page.mouse.move(box.x + 80, box.y + 60);
    await expect.poll(() => css(card.locator('.tool-card-shadow'), 'opacity')).toBe('1');
    await expect.poll(() => css(card, 'transform')).toBe(reduced ? 'none' : 'matrix(1, 0, 0, 1, 0, -2)');
    expect(await css(card.locator('.tool-card-glow'), 'display')).toBe(reduced ? 'none' : 'block');
    await shot(page, `tool-card-${reduced ? 'reduced' : 'hover'}`);

    const flow = page.getByTestId('steps-flow');
    await expect(flow).toHaveAttribute('data-drawn', 'false');
    await flow.scrollIntoViewIfNeeded();
    await expect(flow).toHaveAttribute('data-drawn', 'true');
    const links = flow.locator('.step-link');
    await expect(links).toHaveCount(3);
    for (let i = 0; i < 3; i++) await expect.poll(() => css(links.nth(i), 'transform')).toBe('matrix(1, 0, 0, 1, 0, 0)');
    await shot(page, `steps-${reduced ? 'reduced' : 'drawn'}`);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await context.close();
  });

  test(`作答到送出（${label}）：勾選回饋、進度條、送出中狀態、光斑一次`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, reducedMotion: reduced ? 'reduce' : 'no-preference' });
    const page = await context.newPage();
    await page.goto('/');
    await register(page, 'E2E 光斑學員', `e2e-glow-${Date.now()}-${reduced ? 1 : 0}@example.com`, 'abcdef12');
    await page.getByRole('button', { name: '開始作答' }).first().click();
    await page.waitForSelector('fieldset[data-question-id]', { timeout: 10000 });

    const sets = page.locator('fieldset[data-question-id]');
    await sets.first().locator('label').nth(3).click();
    const check = sets.first().locator('.likert-check');
    await expect(check).toHaveCount(1);
    expect(await css(check, 'animation-name')).toBe(reduced ? 'none' : 'likert-pick');
    const fill = page.getByRole('progressbar', { name: '作答進度' }).locator('div');
    await expect.poll(() => css(fill, 'transform')).not.toBe('none');
    if (SHOTS) await page.waitForTimeout(500); // 等顏色過渡完再截圖
    await shot(page, `answering-${reduced ? 'reduced' : 'picked'}`);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await expect(page.getByTestId('banyan-glow')).toHaveCount(0); // 作答頁沒有背景動畫

    const n = await sets.count();
    // 其餘題目一次點完（逐題點擊會等每次自動捲動，太慢）。
    await sets.evaluateAll((els) => els.slice(1).forEach((el) => el.querySelectorAll('label')[2].click()));
    await expect(page.locator('fieldset[data-question-id] input:checked')).toHaveCount(n);

    // 讓送出慢一點，看得到送出中的狀態。
    await page.route('**/api/submissions', async (route) => {
      if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 1200));
      await route.continue();
    });
    const submit = page.getByRole('button', { name: /送出評測/ });
    await submit.click();
    const busy = page.getByRole('button', { name: '送出中…' });
    await expect(busy).toBeDisabled();
    await expect(busy).toHaveAttribute('aria-busy', 'true');
    expect(await css(busy, 'animation-name', '::before')).toBe(reduced ? 'none' : 'btn-spin');
    await shot(page, `busy-${reduced ? 'reduced' : 'spinner'}`);

    const burst = page.getByTestId('submit-burst');
    await expect(burst).toHaveCount(1, { timeout: 15000 });
    expect(await css(burst, 'display')).toBe(reduced ? 'none' : 'block');
    expect(await css(burst, 'pointer-events')).toBe('none');
    if (!reduced) { await page.waitForTimeout(300); await shot(page, 'burst'); }
    await expect(burst).toHaveCount(0, { timeout: 4000 });
    await expect(page.getByRole('button', { name: '查看完整分析 →' })).toBeVisible();

    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.banyan, .submit-burst, .tool-card-glow')).toHaveCount(0);
    await context.close();
  });
}
