import { test, expect, request as pwRequest } from '@playwright/test';
import { acceptConsentIfAsked, showTestData } from './helpers.js';

// 行銷活動：中小企業 AI 成熟度快速評估（/ai-check）。手機免註冊作答 → 簡要分數 → 留資料 → 完整報告；
// 管理員在「名單」看得到這筆名單（一家公司一列）、可改狀態與下次聯繫日，工作台會顯示今天到期；信裡的報告連結（?report=）打得開。

const API = 'http://localhost:3001';

test('手機：免註冊作答 → 留資料 → 完整報告；管理員看得到名單', async ({ browser }) => {
  const sfx = Date.now();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/ai-check?utm_source=e2e');
  await page.getByRole('button', { name: '開始評估' }).click();
  for (let i = 0; i < 6; i += 1) {
    for (const g of await page.getByRole('group').all()) await g.locator('label', { hasText: /^3/ }).click();
    await page.getByRole('button', { name: i < 5 ? '下一步' : '看結果' }).click();
  }
  await expect(page.getByRole('region', { name: '簡要結果' })).toContainText('導入期');
  await page.getByLabel(/^姓名/).fill('測試老闆');
  await page.getByLabel(/^公司名稱/).fill(`E2E 商行 ${sfx}`);
  await page.getByLabel(/^職稱/).fill('總經理');
  await page.getByLabel(/^員工人數/).selectOption('10–50人');
  await page.getByLabel(/^Email/).fill(`e2e-lead-${sfx}@example.com`);
  await page.getByLabel(/^電話或 LINE ID/).fill('0912000000');
  await page.getByRole('checkbox', { name: /同意貴公司用以上資料/ }).check();
  await page.getByRole('button', { name: '領取完整報告' }).click();
  const report = page.getByRole('article', { name: 'AI 成熟度完整報告' });
  await expect(report).toContainText(`E2E 商行 ${sfx}`);
  await expect(report).toContainText('建議先做的三件事');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(errors, errors.join('\n')).toHaveLength(0);

  // 管理員：活動名單
  const admin = await pwRequest.newContext({ baseURL: API });
  await admin.post('/api/auth/login', { data: { email: 'admin@e2e.test', password: 'E2eTest1234' } });
  const { leads } = await (await admin.get('/api/admin/campaign-leads')).json();
  const lead = leads.find((l) => l.contact.company === `E2E 商行 ${sfx}`);
  expect(lead.source).toEqual({ utm_source: 'e2e' });
  const actx = await browser.newContext({ storageState: await admin.storageState(), viewport: { width: 1280, height: 900 } });
  const ap = await actx.newPage();
  await ap.goto('/admin');
  await acceptConsentIfAsked(ap);
  // 預設進「工作台」（D1／D2）；網址帶 ?tab= 可直接分享。
  await expect(ap.getByRole('region', { name: '新名單' })).toBeVisible({ timeout: 20000 });
  await ap.getByRole('navigation', { name: '側邊導覽' }).getByRole('button', { name: '名單', exact: true }).click();
  await expect(ap).toHaveURL(/tab=leads/);
  await showTestData(ap);
  const funnel = ap.getByRole('region', { name: '名單' });
  await expect(funnel).toContainText(`E2E 商行 ${sfx}`);
  const card = funnel.getByTestId('funnel-account').filter({ hasText: `E2E 商行 ${sfx}` });
  await expect(card).toContainText('快速評估（/ai-check）');
  await expect(card).toContainText('未同意活動資訊');
  // 改狀態、設下次聯繫日（過去的日期＝今天到期）、寫備註
  await card.getByLabel(`E2E 商行 ${sfx} 的狀態`).selectOption('contacted');
  await expect(card.getByLabel(`E2E 商行 ${sfx} 的狀態`)).toHaveValue('contacted');
  await card.getByLabel(`E2E 商行 ${sfx} 的下次聯繫日`).fill('2020-01-01');
  await expect(card).toContainText('今天要聯繫');
  await card.getByLabel(`E2E 商行 ${sfx} 的備註`).fill('老闆想先看報價');
  await card.getByLabel(`E2E 商行 ${sfx} 的備註`).blur();
  await ap.reload();
  await expect(ap).toHaveURL(/tab=leads/);
  await showTestData(ap);
  const again = ap.getByRole('region', { name: '名單' }).getByTestId('funnel-account').filter({ hasText: `E2E 商行 ${sfx}` });
  await expect(again.getByLabel(`E2E 商行 ${sfx} 的備註`)).toHaveValue('老闆想先看報價');
  await expect(again.getByLabel(`E2E 商行 ${sfx} 的狀態`)).toHaveValue('contacted');
  // 這筆是測試帳號的名單（example.com）→ 工作台預設不計入；活動名單本身的狀態也同步了
  const after = (await (await admin.get('/api/admin/campaign-leads')).json()).leads.find((l) => l.id === lead.id);
  expect(after.status).toBe('contacted');

  // 信裡的報告連結
  const rp = await ctx.newPage();
  await rp.goto(`/ai-check?report=${lead.id}`);
  await expect(rp.getByRole('article', { name: 'AI 成熟度完整報告' })).toContainText('導入期');
});
