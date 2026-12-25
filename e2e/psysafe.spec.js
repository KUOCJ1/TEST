/* global process */
import { test, expect } from '@playwright/test';
import { API, account, adminCtx, noOverflow, ok, openAs, seedClass, SIZES } from './seed.js';
import { acceptConsentIfAsked } from './helpers.js';

const U = '/api/engagement'; const L = '/api/psysafe';
const full = async (page, name) => { if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true }); };
const TEAMS = ['產品一組', '產品二組', '客服組', '倉管組', '行政組'];

/** 用教練的個人邀請註冊，信箱就算驗證過（負責人身分只認驗證過的 Email）。 */
async function verifiedUser(name, email) {
  const { coach, group } = await seedClass('心安', ['旁人']);
  const added = await ok(await coach.ctx.post(`/api/coach/groups/${group.id}/roster`, { data: { entries: [{ email, name }] } }), 'invite');
  const code = added.memberInvites.find((i) => i.email === email).code;
  return account(name, email, { inviteCode: code });
}

for (const size of SIZES) {
  test(`團隊心理安全感 ${size.w}px：設定負責人、成員匿名填答、主管版、結果、客戶版`, async ({ browser, playwright }) => {
    test.setTimeout(180000);
    const admin = await adminCtx(); const { bank } = await ok(await admin.get(`${U}?surveyType=psysafe`)); await ok(await admin.post(`${U}/bank/approve`, { data: { version: bank.version, surveyType: 'psysafe' } }));
    const answers = (axis) => Object.fromEntries(bank.items.map((q) => { const v = axis[q.axis] ?? 4; return [q.id, q.reverse ? 6 - v : v]; }));
    const email = `e2e-lead-${size.w}-${Date.now()}@example.com`; const lead = await verifiedUser('示範主管', email);
    const ap = await openAs(browser, { ctx: await adminCtx() }, size); await ap.goto('/engagement?type=psysafe'); await acceptConsentIfAsked(ap); await ap.goto('/engagement?type=psysafe');
    await ap.getByRole('button', { name: '建立調查' }).click(); await expect(ap.getByText(/結果固定分團隊看/)).toBeVisible();
    await ap.getByLabel('組織名稱').fill('示範公司'); await ap.getByLabel('場次名稱').fill(`心理安全感 ${size.w}`); await noOverflow(ap, '建立'); await ap.getByRole('button', { name: '建立', exact: true }).click(); await expect(ap.getByRole('heading', { name: `心理安全感 ${size.w}` })).toBeVisible();
    const id = ap.url().split('/').pop(); const counts = [6, 6, 6, 3, 3];
    await ok(await admin.put(`${U}/${id}/roster`, { data: { rows: TEAMS.flatMap((dept, t) => Array.from({ length: counts[t] }, (_, i) => ({ name: `成員${t}${i}`, email: '', dept }))) } }));
    await ap.reload(); const box = ap.getByRole('region', { name: '團隊負責人' }); await box.getByLabel(/產品一組/).fill(email); await expect(box.getByText(/不到 5 人：只計入全公司/)).toHaveCount(2); await noOverflow(ap, '負責人'); await full(ap, `psysafe-leaders-${size.w}`);
    await box.getByRole('button', { name: '儲存負責人' }).click(); await expect(ap.getByText('已儲存團隊負責人。')).toBeVisible();
    await ap.getByRole('button', { name: '核准名單並準備發送' }).click(); await ap.getByRole('button', { name: '核准名單', exact: true }).click(); await expect(ap.getByRole('region', { name: '發送' })).toBeVisible();
    const { links } = await ok(await admin.post(`${U}/${id}/paper-links`)); const by = (team) => links.filter((l) => l.group === team).map((l) => l.url.split('#')[1]);

    // 成員：手動填一份，其餘用 API
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.mobile, hasTouch: size.mobile }); const rp = await ctx.newPage(); const first = by('產品一組');
    await rp.goto(`/engage#${first[0]}`); await expect(rp.getByText(/公司指定了團隊負責人/)).toBeVisible(); await noOverflow(rp, '說明'); await rp.getByRole('button', { name: '我了解，開始填答' }).click();
    for (const g of await rp.getByRole('radiogroup').all()) await g.locator('label').nth(2).click();
    await noOverflow(rp, '填答'); await rp.getByRole('button', { name: '匿名送出' }).click(); await expect(rp.getByText('你也可以這樣做')).toBeVisible(); await full(rp, `psysafe-done-${size.w}`);
    const anon = await playwright.request.newContext({ baseURL: API }); const send = (code, a, comments = {}) => anon.post(`${U}/answer`, { data: { code, answers: a, comments } }).then((r) => ok(r));
    for (const c of first.slice(1)) await send(c, answers({ P1: 3, P2: 2, P6: 2, P3: 3 }), { O1: '開會先讓大家把話講完' });
    for (const c of by('產品二組')) await send(c, answers({ P5: 3 }));
    for (const c of by('客服組')) await send(c, answers({ P4: 5, P2: 5, P3: 3 }));

    // 負責人：首頁入口 → 填主管版；截止前沒有團隊資訊
    const lp = await openAs(browser, lead, size); await lp.goto('/home'); await acceptConsentIfAsked(lp); await lp.goto('/home'); await expect(lp.getByRole('region', { name: '團隊心理安全感盤點' })).toBeVisible(); await noOverflow(lp, '首頁'); await full(lp, `psysafe-home-${size.w}`);
    await lp.getByRole('link', { name: '去填寫' }).click(); await lp.getByRole('button', { name: '開始填答' }).click(); await expect(lp.getByText('我認為我的團隊成員會同意：')).toBeVisible();
    for (const g of await lp.getByRole('radiogroup').all()) await g.locator('label').nth(3).click();
    await noOverflow(lp, '主管版'); if (process.env.SHOTS_DIR) await lp.screenshot({ path: `${process.env.SHOTS_DIR}/psysafe-leader-form-${size.w}.png` });
    await lp.getByRole('button', { name: '送出', exact: true }).click(); await expect(lp.getByText(/你已經送出/)).toBeVisible(); expect((await ok(await lead.ctx.get(`${L}/${id}`))).result).toBeUndefined();
    await ok(await admin.post(`${U}/${id}/close`));
    await lp.reload(); await expect(lp.getByRole('region', { name: '團隊結果' })).toBeVisible(); await expect(lp.getByRole('region', { name: '教練提問' })).toBeVisible(); await expect(lp.locator('main')).not.toContainText('產品二組'); await noOverflow(lp, '負責人結果'); await full(lp, `psysafe-leader-${size.w}`);
    expect((await lead.ctx.get(`${U}/${id}/report`)).status()).toBe(403); expect((await admin.get(`${L}/${id}`)).status()).toBe(404);

    await ap.reload(); await expect(ap.getByRole('region', { name: '各團隊熱度表' })).toBeVisible(); await expect(ap.getByRole('region', { name: '主管看法落差' })).toContainText('產品一組'); await noOverflow(ap, '教練報告'); await full(ap, `psysafe-report-${size.w}`);
    await ap.getByRole('button', { name: '開啟客戶版報告' }).click(); const portal = ap.locator('#report-portal'); await expect(portal).toContainText('團隊 1'); await expect(portal).not.toContainText('產品一組');
    if (process.env.SHOTS_DIR) await ap.screenshot({ path: `${process.env.SHOTS_DIR}/psysafe-client-${size.w}.png` });
    if (!size.mobile && process.env.SHOTS_DIR) await ap.pdf({ path: `${process.env.SHOTS_DIR}/psysafe-client.pdf`, format: 'A4', printBackground: true });
  });
}
