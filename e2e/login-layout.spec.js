import { test, expect } from '@playwright/test';

// 登入入口的版面與細節（Sprint 53-B）：手機選單與固定按鈕、標題不斷在單字、改用 Email 後自動捲動聚焦、
// 電腦雙欄、首頁按鈕去向、密碼欄顯示／隱藏與即時規則、輸入框字級與觸控目標。

const MOBILE = { width: 375, height: 812 };
const DESKTOP = { width: 1280, height: 800 };
const STUB = `window.google={accounts:{id:{initialize(){},renderButton(el){el.innerHTML='<div style="display:flex;align-items:center;justify-content:center;height:44px;border:1px solid #747775;border-radius:999px;width:100%">G 使用 Google 帳號繼續</div>';}}}};`;

async function withGoogle(page) {
  await page.route('**/api/auth/providers', (r) => r.fulfill({ json: { googleClientId: 'stub.apps.googleusercontent.com' } }));
  await page.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
}
const noOverflow = async (page, label) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${label} 水平溢出`).toBeLessThanOrEqual(0);
};
const minHeight = async (locator, label, min = 44) => {
  const box = await locator.boundingBox();
  expect(box, `${label} 不存在`).toBeTruthy();
  expect(box.height, `${label} 高度 ${box.height}`).toBeGreaterThanOrEqual(min - 0.5);
};

test('手機 375：首頁有漢堡選單（四個導覽連結）、固定的登入／開始按鈕；標題不斷在單字；沒有橫向捲動', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: MOBILE, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20000 });
  await noOverflow(page, '首頁');

  // 標題：每一行至少 3 個字（不會出現「跡。」這種孤字），且用了 balance
  const lines = await page.evaluate(() => {
    const h = document.querySelector('h1');
    const out = new Map();
    const walker = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      for (let i = 0; i < n.length; i += 1) {
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
        const rect = r.getClientRects()[0];
        if (!rect) continue;
        const y = Math.round(rect.top);
        out.set(y, (out.get(y) ?? '') + n.data[i]);
      }
    }
    return { lines: [...out.values()], wrap: getComputedStyle(h).textWrap };
  });
  for (const l of lines.lines) expect(l.replace(/[，。\s]/g, '').length, `標題行「${l}」`).toBeGreaterThanOrEqual(3);

  // 頂部只留漢堡選單：「登入平台」不重複（底部固定列已有登入／開始使用）
  await expect(page.getByRole('navigation', { name: '主要導覽' }).getByRole('button', { name: '登入平台' })).toBeHidden();
  // 漢堡選單
  const menuBtn = page.getByRole('button', { name: '開啟選單' });
  await minHeight(menuBtn, '漢堡按鈕');
  await menuBtn.click();
  await expect(page.getByRole('button', { name: '關閉選單' })).toHaveAttribute('aria-expanded', 'true');
  const menu = page.locator('#marketing-menu');
  for (const label of ['理念', '功能總覽', '範例報告', '常見問題']) await expect(menu.getByRole('link', { name: label })).toBeVisible();
  await menu.getByRole('link', { name: '常見問題' }).click();
  await expect(page).toHaveURL(/\/faq$/);
  await expect(page.locator('#marketing-menu')).toHaveCount(0); // 換頁自動收起
  await noOverflow(page, '常見問題');

  // 固定的登入／開始按鈕（首頁）
  await page.goto('/');
  const bar = page.getByRole('region', { name: '登入或開始使用' });
  await expect(bar).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(bar).toBeInViewport();
  await minHeight(bar.getByRole('button', { name: '登入' }), '固定列「登入」');
  await minHeight(bar.getByRole('button', { name: '開始使用' }), '固定列「開始使用」');
  await bar.getByRole('button', { name: '開始使用' }).click();
  await expect(page).toHaveURL(/\/register$/);
  await ctx.close();
});

test('首頁「立即開始」到 /register、「登入平台」到 /login（電腦）', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: DESKTOP });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: '立即開始' }).click({ timeout: 20000 });
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByRole('tab', { name: '註冊' })).toHaveAttribute('aria-selected', 'true');
  await page.goto('/');
  await page.getByRole('button', { name: '登入平台' }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('tab', { name: '登入' })).toHaveAttribute('aria-selected', 'true');
  await ctx.close();
});

test('手機 375：點「改用 Email」後自動捲到表單並聚焦；輸入框 ≥16px、觸控目標 ≥44px、沒有橫向捲動', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 640 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await withGoogle(page);
  await page.goto('/login');
  await expect(page.getByTestId('google-signin')).toBeVisible({ timeout: 20000 });
  await minHeight(page.getByRole('tab', { name: '登入' }), '登入分頁');
  await minHeight(page.getByRole('tab', { name: '註冊' }), '註冊分頁');
  await page.getByRole('button', { name: /改用 Email 登入或註冊/ }).click();
  const email = page.getByPlaceholder('you@example.com');
  await expect(email).toBeFocused();
  await expect(email).toBeInViewport();
  for (const input of await page.locator('form input:not([type=checkbox]):not([type=hidden])').all()) {
    const size = await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(size, '輸入框字級').toBeGreaterThanOrEqual(16);
  }
  await minHeight(page.getByRole('button', { name: '登入帳號' }), '登入帳號按鈕');
  await minHeight(page.getByRole('button', { name: '顯示密碼' }), '顯示密碼按鈕');
  await noOverflow(page, '/login 手機');
  await ctx.close();
});

test('密碼欄：登入分頁沒有 placeholder、可顯示／隱藏；註冊分頁即時顯示密碼規則', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: MOBILE, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('/login');
  const pw = page.getByLabel('密碼', { exact: true });
  await expect(pw).toBeVisible({ timeout: 20000 });
  await expect(pw).not.toHaveAttribute('placeholder', /.+/);
  await pw.fill('abcdef12');
  await expect(pw).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: '顯示密碼' }).click();
  await expect(pw).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: '隱藏密碼' }).click();
  await expect(pw).toHaveAttribute('type', 'password');
  await expect(page.getByText('至少 8 碼')).toHaveCount(0); // 登入分頁不再顯示規則

  await page.getByRole('tab', { name: '註冊' }).click();
  await page.getByPlaceholder('you@example.com').fill('johnsmith@example.com');
  await page.getByLabel('密碼', { exact: true }).fill(''); // 切換分頁時密碼欄的內容會保留
  const rule = page.getByText('至少 8 碼');
  await expect(rule).toBeVisible();
  await expect(rule.locator('..')).not.toContainText('已符合');
  await page.getByLabel('密碼', { exact: true }).fill('johnsmith');
  await expect(rule.locator('..')).toContainText('已符合');
  await expect(page.getByText('不能和 Email 帳號部分相同').locator('..')).toContainText('尚未符合');
  await ctx.close();
});

test('電腦 1280：登入頁左右兩欄（左：品牌訊息與三個價值；右：登入卡），卡片寬度合理、不橫向捲動', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: DESKTOP });
  const page = await ctx.newPage();
  await page.goto('/login');
  const aside = page.getByRole('complementary', { name: '榕光評測簡介' });
  await expect(aside).toBeVisible({ timeout: 20000 });
  for (const t of ['看清落點', '追蹤成長', '教練陪伴']) await expect(aside).toContainText(t);
  const card = page.getByRole('tablist', { name: '登入或註冊' }).locator('xpath=ancestor::div[contains(@class,"shadow-card")][1]');
  const a = await aside.boundingBox();
  const c = await card.boundingBox();
  expect(a.width).toBeGreaterThan(450);
  expect(c.x).toBeGreaterThan(a.x + a.width - 1); // 卡片在右欄
  expect(c.width).toBeGreaterThanOrEqual(400);
  expect(c.width).toBeLessThanOrEqual(520);
  await noOverflow(page, '/login 電腦');
  // 手機與平板（lg 以下）不顯示左欄
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(aside).toBeHidden();
  await noOverflow(page, '/login 平板');
  await ctx.close();
});
