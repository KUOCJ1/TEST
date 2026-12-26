/* global process */
import { test, expect } from '@playwright/test';
import { API, adminCtx, noOverflow, ok, openAs, SIZES } from './seed.js';
import { acceptConsentIfAsked } from './helpers.js';

const full = async (page, name) => { if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true }); };
const U = '/api/engagement';
const NOTICE = /這份問卷不是申訴管道，填答不會啟動調查。.*人資窗口 分機 100.*1955.*1925/;
for (const size of SIZES) {
  test(`職場健檢 ${size.w}px：建立、填答（分頁、經歷、來源）、報告、客戶版`, async ({ browser, playwright }) => {
    test.setTimeout(150000);
    const ctx0 = await adminCtx(); const admin = ctx0.ctx ?? ctx0;
    const list = await ok(await admin.get(`${U}?surveyType=wpv`)); await ok(await admin.post(`${U}/bank/approve`, { data: { version: list.bank.version, surveyType: 'wpv' } }));
    const ap = await openAs(browser, { ctx: await adminCtx() }, size); await ap.goto('/engagement?type=wpv'); await acceptConsentIfAsked(ap); await ap.goto('/engagement?type=wpv');
    await expect(ap.getByRole('heading', { name: '職場不法侵害風險健檢' })).toBeVisible(); await ap.getByRole('button', { name: '建立調查' }).click();
    await ap.getByLabel('組織名稱').fill('示範公司'); await ap.getByLabel('場次名稱').fill(`健檢 ${size.w}`); await ap.getByLabel(/公司申訴窗口/).fill('人資窗口 分機 100');
    await noOverflow(ap, '建立健檢'); await full(ap, `wpv-create-${size.w}`); await ap.getByRole('button', { name: '建立', exact: true }).click(); await expect(ap.getByRole('heading', { name: `健檢 ${size.w}` })).toBeVisible();
    const id = ap.url().split('/').pop();
    await ok(await admin.put(`${U}/${id}/roster`, { data: { rows: Array.from({ length: 14 }, (_, i) => ({ name: `員工${i}`, email: '', dept: i < 7 ? '營運' : '業務', team: '', level: '同仁' })) } }));
    const rev = (await ok(await admin.get(`${U}/${id}`))).roster.rev; await ok(await admin.post(`${U}/${id}/launch`, { data: { rosterRev: rev } }));
    const codes = (await ok(await admin.post(`${U}/${id}/paper-links`))).links.map((l) => l.url.split('#')[1]);

    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.mobile, hasTouch: size.mobile }); const rp = await ctx.newPage();
    await rp.goto(`/engage#${codes[0]}`); await expect(rp.getByText(NOTICE)).toBeVisible(); await noOverflow(rp, '說明'); await full(rp, `wpv-intro-${size.w}`);
    await rp.getByRole('button', { name: '我了解，開始填答' }).click();
    for (let p = 0; p < 6; p += 1) {
      await expect(rp.getByText(NOTICE)).toBeVisible();
      for (const g of await rp.getByRole('radiogroup').all()) await g.locator('label').nth(3).click();
      if (p === 3) { await noOverflow(rp, 'D4'); await full(rp, `wpv-d4-${size.w}`); }
      await rp.getByRole('button', { name: '下一頁' }).click();
    }
    for (const g of await rp.getByRole('radiogroup').all()) await g.getByText('一兩次').click();
    await rp.getByRole('checkbox', { name: '外部人員' }).check(); await noOverflow(rp, '經歷'); await full(rp, `wpv-experience-${size.w}`);
    await rp.getByRole('button', { name: '匿名送出' }).click(); await expect(rp.getByText('已經送出，謝謝你')).toBeVisible(); await expect(rp.getByText(NOTICE)).toBeVisible(); await expect(rp.getByText('你可以怎麼保護自己')).toBeVisible(); await full(rp, `wpv-done-${size.w}`);
    const anon = await playwright.request.newContext({ baseURL: API });
    for (const [i, code] of codes.slice(1).entries()) await ok(await anon.post(`${U}/answer`, { data: { code, answers: { ...Object.fromEntries(list.bank.items.map((q, j) => [q.id, i < 6 ? 4 : 1 + ((i + j) % 4)])), ...Object.fromEntries(list.bank.experience.map((q) => [q.id, 0])) } } }));
    await ok(await admin.post(`${U}/${id}/close`));

    await ap.reload(); await expect(ap.getByRole('region', { name: '整體判讀' })).toBeVisible(); const exp = ap.getByRole('region', { name: '經歷與來源' }); await expect(exp).toContainText('5%–9%');
    await noOverflow(ap, '健檢報告'); await full(ap, `wpv-report-${size.w}`);
    await ap.getByRole('button', { name: '開啟客戶版報告' }).click(); const portal = ap.locator('#report-portal'); await expect(portal).toContainText('不是個案調查，也不是職場霸凌的認定');
    if (process.env.SHOTS_DIR) await ap.screenshot({ path: `${process.env.SHOTS_DIR}/wpv-client-${size.w}.png` });
    if (!size.mobile && process.env.SHOTS_DIR) await ap.pdf({ path: `${process.env.SHOTS_DIR}/wpv-client.pdf`, format: 'A4', printBackground: true });
  });
}
