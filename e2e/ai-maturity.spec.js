import { test, expect, request as pwRequest } from '@playwright/test';
import { acceptConsentIfAsked, showTestData } from './helpers.js';

// 行銷活動：中小企業 AI 成熟度快速評估（/ai-check）。手機免註冊作答 → 簡要分數 → 留資料 → 完整報告；
// 管理員在「活動名單」看得到這筆名單；信裡的報告連結（?report=）打得開。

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
  await ap.getByRole('button', { name: '活動名單', exact: true }).click();
  await showTestData(ap);
  await expect(ap.getByRole('region', { name: '活動名單' })).toContainText(`E2E 商行 ${sfx}`);

  // 信裡的報告連結
  const rp = await ctx.newPage();
  await rp.goto(`/ai-check?report=${lead.id}`);
  await expect(rp.getByRole('article', { name: 'AI 成熟度完整報告' })).toContainText('導入期');
});
