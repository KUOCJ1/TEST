/* global process */
import { test, expect } from '@playwright/test';
import { readSheet } from 'read-excel-file/universal';
import { acceptConsentIfAsked } from './helpers.js';
import { API, adminCtx, seedClass, openAs, noOverflow, ok, SIZES } from './seed.js';

const full = async (page, name) => { if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true }); };
const U = '/api/engagement';
for (const size of SIZES) {
  test(`敬業度調查 ${size.w}px：核可、名單、匿名連結、填答、結果、行動、列印`, async ({ browser, playwright }) => {
    test.setTimeout(150000);
    const { sfx, admin, coach } = await seedClass(`eng${size.w}`, []);
    const list = await ok(await admin.get(U)); await ok(await admin.post(`${U}/bank/approve`, { data: { version: list.bank.version } }));
    const ap = await openAs(browser, { ctx: await adminCtx() }, size);
    await ap.goto('/engagement'); await acceptConsentIfAsked(ap); await ap.goto('/engagement');
    await ap.getByRole('button', { name: '建立調查' }).click();
    await ap.getByLabel('組織名稱').fill(`示範公司 ${sfx}`); await ap.getByLabel('場次名稱').fill('第一次'); await ap.getByLabel('指派教練（選填）').selectOption(coach.id);
    await noOverflow(ap, '建立調查'); await full(ap, `s6-create-${size.w}`);
    await ap.getByRole('button', { name: '建立', exact: true }).click(); await expect(ap.getByRole('heading', { name: '第一次' })).toBeVisible();
    const id = ap.url().split('/').pop();

    const cp = await openAs(browser, coach, size); await cp.goto(`/engagement/${id}`);
    await cp.getByRole('textbox', { name: '名單' }).fill(['姓名\tEmail\t部門\t課別\t層級', ...Array.from({ length: 14 }, (_, i) => `員工${i}\t\t${i < 7 ? '營運' : '業務'}\t\t${i % 7 ? '同仁' : '主管'}`)].join('\n'));
    await cp.getByRole('button', { name: '儲存名單' }).click(); await expect(cp.getByText('受邀名單（14 人）')).toBeVisible();
    if (size.w === 375) { const nav = cp.getByRole('navigation', { name: '主要導覽' }); await expect(nav.getByRole('button', { name: '教練後台' })).toBeVisible(); await expect(nav.getByRole('button', { name: '敬業度調查' })).toBeVisible(); }
    await noOverflow(cp, '名單'); await full(cp, `s6-roster-${size.w}`);
    await cp.getByRole('button', { name: '鎖定名單並送審' }).click(); await cp.getByRole('button', { name: '送審', exact: true }).click(); await expect(cp.getByText(/已經送審，等管理員核准/)).toBeVisible(); await expect(cp.getByRole('button', { name: /產生匿名連結/ })).toHaveCount(0); await noOverflow(cp, '送審'); await full(cp, `s6-pending-${size.w}`);
    await ap.goto('/engagement'); await expect(ap.getByRole('status')).toContainText('等您核准'); await ap.goto(`/engagement/${id}`); await expect(ap.getByLabel('名單摘要')).toContainText('14 人'); await noOverflow(ap, '核准'); await full(ap, `s6-approve-${size.w}`);
    await ap.getByRole('button', { name: '核准名單並準備發送' }).click(); await ap.getByRole('button', { name: '核准名單', exact: true }).click(); await expect(ap.getByText(/填答中/)).toBeVisible(); await cp.reload();
    await cp.getByRole('button', { name: /產生匿名連結/ }).click(); await cp.getByRole('button', { name: '產生', exact: true }).click();
    const box = cp.getByRole('region', { name: '匿名連結' }); await expect(box.getByRole('listitem')).toHaveCount(14);
    const links = (await box.getByRole('listitem').allTextContents()).map((t) => ({ unit: t.includes('營運') ? '營運' : '業務', code: t.split('#')[1].trim() }));
    await noOverflow(cp, '匿名連結'); await full(cp, `s6-links-${size.w}`);

    // 受訪者：全新瀏覽器，不登入
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.mobile, hasTouch: size.mobile }); const rp = await ctx.newPage();
    await rp.goto(`/engage#${links[0].code}`); await expect(rp.getByRole('heading', { name: '匿名工作意見調查' })).toBeVisible(); await noOverflow(rp, '填答說明'); await full(rp, `s6-intro-${size.w}`);
    await rp.getByRole('button', { name: '我了解，開始填答' }).click();
    for (const g of await rp.getByRole('radiogroup').all()) await g.locator('label').nth(3).click();
    await noOverflow(rp, '填答'); await full(rp, `s6-answer-${size.w}`); await rp.getByRole('button', { name: '匿名送出' }).click(); await expect(rp.getByText('已經送出，謝謝你')).toBeVisible();
    await rp.goto('about:blank'); await rp.goto(`/engage#${links[0].code}`); await expect(rp.getByRole('alert')).toContainText('只能用一次');
    const anon = await playwright.request.newContext({ baseURL: API });
    for (const { code, unit } of links.slice(1)) await ok(await anon.post(`${U}/answer`, { data: { code, answers: Object.fromEntries(list.bank.items.map((q, i) => [q.id, unit === '營運' ? 4 : 1 + (i % 4)])), comments: { O1: '希望排程早一點公布' } } }));

    await cp.reload(); await cp.getByRole('button', { name: '提前截止' }).click(); await cp.getByRole('button', { name: '截止', exact: true }).click();
    await expect(cp.getByRole('region', { name: '整體結果' })).toContainText('14／14 人');
    await noOverflow(cp, '結果'); await full(cp, `s6-report-${size.w}`);
    const dl = cp.waitForEvent('download'); await cp.getByRole('button', { name: '匯出彙總 Excel' }).click(); const units = await readSheet(new Blob([await (await import('node:fs/promises')).readFile(await (await dl).path())]), '單位'); expect(units.map((r) => [r[0], r[2]]).slice(1)).toEqual([[`示範公司 ${sfx}`, 14], ['營運', 7], ['業務', 7]]);

    await cp.getByRole('tab', { name: '焦點團體與行動' }).click();
    await cp.getByRole('button', { name: '新增摘要' }).click(); await cp.getByRole('textbox', { name: /^摘要/ }).fill('主題：排程太晚公布'); await cp.getByRole('button', { name: '儲存摘要' }).click(); await expect(cp.getByText('主題：排程太晚公布')).toBeVisible();
    await cp.getByRole('button', { name: '新增行動' }).click(); const form = cp.getByRole('form', { name: '行動方案' });
    await form.getByLabel('單位').selectOption('業務'); await form.getByLabel('行動', { exact: true }).fill('每週一公布本週優先順序'); await form.getByLabel('負責角色').fill('業務主管'); await form.getByLabel('期限').fill('2027-03-31');
    await noOverflow(cp, '行動表單'); await form.getByRole('button', { name: '儲存行動' }).click(); await expect(cp.getByText('複測：尚無複測')).toBeVisible(); await noOverflow(cp, '行動'); await full(cp, `s6-actions-${size.w}`);
    const pr = cp.getByRole('region', { name: '列印' }); await pr.getByLabel('單位').selectOption('業務'); await pr.getByRole('button', { name: '開啟一頁報告' }).click();
    await expect(cp.locator('#report-portal')).toContainText('每週一公布本週優先順序'); await expect(cp.locator('#report-portal')).toContainText('分數最低的 3 題'); await expect(cp.locator('#report-portal')).not.toContainText('排程太晚公布');
    if (process.env.SHOTS_DIR) await cp.screenshot({ path: `${process.env.SHOTS_DIR}/s6-print-${size.w}.png` });
    if (!size.mobile) { const pdf = await cp.pdf({ format: 'A4', printBackground: true }); expect((pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(1); }

    for (const p of [ap, cp]) { await p.reload(); await p.getByRole('button', { name: '看文字題' }).click(); await expect(p.getByText('希望排程早一點公布').first()).toBeVisible(); await noOverflow(p, '文字題'); }
  });
}
