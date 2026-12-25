import { test, expect, request as pwRequest } from '@playwright/test';
import { startBackend } from './backend.js';
import { noOverflow, shot } from './seed.js';

// 12/29 起對外推廣的兩個入口，手機與桌機各走完整條路：
//   /ai-check：作答 → 簡要結果 → 留資料 → 完整報告 → 預約（按鈕／嵌入／沒設定）→ 報告信與名單通知
//   /company-check：Email 登入連結（信裡的真連結）→ 作答 → 補公司職稱 → 報告（同意聯繫才有預約按鈕）
// 沒有涵蓋：真的 Google 登入、真的 Google 預約頁（外部服務），要在正式站人工確認。

const BOOKING = 'https://calendar.app.google/e2e-booking';
const EMBED = 'https://calendar.google.com/calendar/appointments/schedules/e2e';
const NOTIFY = 'notify@e2e.test';
const SIZES = [{ w: 375, h: 812, mobile: true }, { w: 1280, h: 900, mobile: false }];

let button; let embed; let plain;
test.beforeAll(async () => {
  [button, embed, plain] = await Promise.all([
    startBackend({ CAMPAIGN_BOOKING_URL: BOOKING, CAMPAIGN_NOTIFY_EMAIL: NOTIFY }),
    startBackend({ CAMPAIGN_BOOKING_URL: BOOKING, CAMPAIGN_BOOKING_EMBED_URL: EMBED }),
    startBackend(),
  ]);
});
test.afterAll(() => { for (const b of [button, embed, plain]) b?.stop(); });

async function open(browser, backend, { w, h, mobile }) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile });
  await backend.use(context);
  await context.route('https://calendar.google.com/**', (r) => r.fulfill({ contentType: 'text/html', body: 'booking' }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { context, page, errors };
}

async function answerAiCheck(page, company, email) {
  await page.goto('/ai-check?utm_source=e2e');
  await page.getByRole('button', { name: '開始評估' }).click({ timeout: 20000 });
  for (let i = 0; i < 6; i += 1) {
    for (const g of await page.getByRole('group').all()) await g.locator('label', { hasText: /^3/ }).click();
    await noOverflow(page, `/ai-check 第 ${i + 1} 步`);
    await page.getByRole('button', { name: i < 5 ? '下一步' : '看結果' }).click();
  }
  await expect(page.getByRole('region', { name: '簡要結果' })).toContainText('導入期');
  await noOverflow(page, '/ai-check 留資料');
  const submit = page.getByRole('button', { name: '領取完整報告' });
  await page.getByLabel(/^姓名/).fill('受評者甲');
  await page.getByLabel(/^公司名稱/).fill(company);
  await page.getByLabel(/^職稱/).fill('總經理');
  await page.getByLabel(/^員工人數/).selectOption('10–50人');
  await page.getByLabel(/^Email/).fill(email);
  await page.getByLabel(/^電話或 LINE ID/).fill('0912000000');
  await expect(submit).toBeDisabled(); // 沒勾同意不能送
  await page.getByRole('checkbox', { name: /同意貴公司用以上資料/ }).check();
  await submit.click();
  const report = page.getByRole('article', { name: 'AI 成熟度完整報告' });
  await expect(report).toContainText(company);
  await expect(report).toContainText('建議先做的三件事');
  await noOverflow(page, '/ai-check 報告');
  return report;
}

for (const size of SIZES) {
  test(`/ai-check 全流程，有預約按鈕（${size.w}px）：報告信與名單通知都寄出，信裡的連結打得開`, async ({ browser }) => {
    const { context, page, errors } = await open(browser, button, size);
    const company = `客戶甲${size.w}`; const email = `ai-check-${size.w}@example.com`;
    const report = await answerAiCheck(page, company, email);
    await expect(report.getByRole('link', { name: '選擇諮詢時段' })).toHaveAttribute('href', BOOKING);
    await expect(report.locator('iframe')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await shot(page, `ai-check-report-${size.w}`);

    const mailTo = (to) => button.mails.find((m) => m.to === to && m.text.includes(company))?.text ?? '';
    await expect.poll(() => mailTo(NOTIFY)).toContain(email);
    await expect.poll(() => mailTo(email)).toContain('/ai-check?report=');
    const link = new URL(mailTo(email).match(/https:\/\/\S+\/ai-check\?report=[\w-]+/)[0]);
    await page.goto(link.pathname + link.search);
    await expect(page.getByRole('article', { name: 'AI 成熟度完整報告' })).toContainText(company, { timeout: 20000 });

    const admin = await pwRequest.newContext({ baseURL: button.url });
    expect((await admin.post('/api/auth/login', { data: { email: 'admin@e2e.test', password: 'E2eTest1234' } })).ok()).toBeTruthy();
    const { leads } = await (await admin.get('/api/admin/campaign-leads')).json();
    expect(leads.find((l) => l.contact.company === company).source).toEqual({ utm_source: 'e2e' });
    await admin.dispose();
    expect(errors, errors.join('\n')).toHaveLength(0);
    await context.close();
  });

  test(`/ai-check 預約：嵌入預約頁與備用連結；都沒設定時改寫說明（${size.w}px）`, async ({ browser }) => {
    const a = await open(browser, embed, size);
    const withEmbed = await answerAiCheck(a.page, '客戶乙', `embed-${size.w}@example.com`);
    await expect(withEmbed.getByTitle('選擇諮詢時段')).toHaveAttribute('src', `${EMBED}?gv=true`);
    await expect(withEmbed.getByRole('link', { name: /在新視窗開啟預約頁/ })).toHaveAttribute('href', BOOKING);
    await a.context.close();

    const b = await open(browser, plain, size);
    const without = await answerAiCheck(b.page, '客戶丙', `plain-${size.w}@example.com`);
    await expect(without).toContainText('2 個工作天內與您聯絡');
    await expect(without.getByRole('link')).toHaveCount(1); // 只有深度版，沒有預約連結
    await expect(without.getByRole('link', { name: /開始深度版評測/ })).toHaveAttribute('href', '/company-check');
    await expect(without.locator('iframe')).toHaveCount(0);
    await b.context.close();
  });

  test(`/company-check 全流程（${size.w}px）：信裡的連結 → 作答 → 補公司職稱 → 報告與預約按鈕`, async ({ browser }) => {
    const { context, page, errors } = await open(browser, button, size);
    const email = `company-check-${size.w}@example.com`;
    await page.goto('/company-check');
    await page.getByLabel(/用 Email 開始/).fill(email, { timeout: 20000 });
    await page.getByRole('checkbox', { name: /隱私權政策/ }).check();
    await page.getByRole('button', { name: '寄登入連結給我' }).click();
    const mail = () => button.mails.find((m) => m.to === email)?.text ?? '';
    await expect.poll(mail).toMatch(/\/company-check\?link=/);
    const link = new URL(mail().match(/https:\/\/\S+\/company-check\?link=\w+/)[0]);
    await page.goto(link.pathname + link.search);
    await expect(page).toHaveURL(/\/company-maturity$/, { timeout: 20000 });
    await noOverflow(page, '/company-check 評測首頁');

    await page.getByRole('button', { name: '我了解了' }).click();
    await page.getByRole('button', { name: '開始評測' }).click();
    await page.getByRole('radio', { name: /完全沒有/ }).click();
    await page.getByRole('radio', { name: '11–30' }).click();
    await page.getByRole('radio', { name: '製造' }).click();
    await page.getByRole('button', { name: '開始作答' }).click();
    for (let p = 0; p < 4; p += 1) {
      await expect(page.getByText(`起步版・第 ${p + 1} / 5 頁`)).toBeVisible();
      for (const q of await page.locator('fieldset[data-question-id]').all()) await q.locator('label').nth(3).click();
      if (p === 3) await page.getByRole('radio', { name: '有', exact: true }).click();
      await noOverflow(page, `/company-check 第 ${p + 1} 頁`);
      await page.getByRole('button', { name: '下一頁' }).click();
    }
    await page.getByRole('group', { name: /最希望 AI 先幫公司改善/ }).getByRole('checkbox', { name: '行銷內容' }).click();
    await page.getByRole('group', { name: /最想看到什麼改變/ }).getByRole('checkbox', { name: '降成本' }).click();
    await page.getByRole('group', { name: /目前最擔心什麼/ }).getByRole('checkbox', { name: '缺人才' }).click();
    await page.getByRole('radiogroup', { name: /希望多久看到初步成果/ }).getByRole('radio', { name: '半年' }).click();
    await page.getByRole('radiogroup', { name: /今年預計投入多少/ }).getByRole('radio', { name: '不想回答' }).click();
    await page.locator('input[type=checkbox]').last().check(); // 同意顧問聯繫（N6）
    const submit = page.getByRole('button', { name: '送出，看我的報告' });
    await submit.click();
    await expect(page.getByText('請填寫公司／組織與職稱，我們才能產生報告。')).toBeVisible();
    await page.getByLabel(/^公司／組織/).fill(`客戶丁${size.w}`);
    await page.getByLabel(/^職稱/).fill('總經理');
    await noOverflow(page, '/company-check 需求頁');
    await submit.click();
    const report = page.getByRole('article', { name: '企業 AI 成熟度評測報告' });
    await expect(report).toBeVisible({ timeout: 15000 });
    await expect(report.getByRole('region', { name: '預約面談' }).getByRole('link')).toHaveAttribute('href', BOOKING);
    await expect(report).not.toContainText(/矛盾|紅燈|黃燈|綠燈/);
    await noOverflow(page, '/company-check 報告');
    await shot(page, `company-check-report-${size.w}`);

    // 同一個連結只能用一次
    await context.clearCookies();
    await page.goto(link.pathname + link.search);
    await expect(page.getByRole('alert').first()).toContainText(/失效|用過/, { timeout: 20000 });
    expect(errors, errors.join('\n')).toHaveLength(0);
    await context.close();
  });
}
