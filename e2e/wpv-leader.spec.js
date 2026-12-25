/* global process */
import { test, expect } from '@playwright/test';
import { adminCtx, noOverflow, ok, openAs, seedClass, submitSelf, SIZES } from './seed.js';
import { acceptConsentIfAsked } from './helpers.js';

const full = async (page, name) => { if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true }); };
const ID = 'wpv-leader';
// 假答案：每次隨機產生，和真正的答案無關。
const fakeKey = (d) => Object.fromEntries(d.items.map((x) => [x.id, { answer: d.choices[Math.floor(Math.random() * d.choices.length)].id, reason: '測試用理由' }]));

test.describe('主管處理準備度自評', () => {
  test.describe.configure({ mode: 'serial' });
  test.afterAll(async () => { const admin = await adminCtx(); await ok(await admin.put('/api/admin/wpv-leader', { data: { scenarioConfirmed: false } })); await ok(await admin.patch(`/api/admin/assessments/${ID}`, { data: { enabled: false } })); });
  for (const size of SIZES) {
    test(`${size.w}px：作答、鎖住、開放後判讀、班級報告的客戶門檻`, async ({ browser }) => {
      test.setTimeout(150000);
      const admin = await adminCtx(); await ok(await admin.patch(`/api/admin/assessments/${ID}`, { data: { enabled: true } })); await ok(await admin.put('/api/admin/wpv-leader', { data: { scenarioConfirmed: false } }));
      const c = await seedClass(`霸凌防治${size.w}`, ['甲主管', '乙主管', '丙主管', '丁主管', '戊主管'], ID); const [me, ...rest] = c.learners;
      const p = await openAs(browser, me, size); await p.goto(`/survey/${ID}`); await acceptConsentIfAsked(p); await p.goto(`/survey/${ID}`);
      const groups = p.getByRole('radiogroup'); await expect(groups).toHaveCount(21); await noOverflow(p, '作答');
      for (let i = 0; i < 21; i += 1) await groups.nth(i).locator('label, [role="radio"]').nth(i % 5).click();
      await p.getByRole('button', { name: /送出/ }).last().click();
      const weak = p.getByRole('region', { name: '最需要補的兩個構面' }); await expect(weak).toBeVisible(); await expect(p.getByRole('region', { name: '接案五步、五不' })).toBeVisible(); await expect(p.getByRole('region', { name: '情境判讀' })).toHaveCount(0);
      await noOverflow(p, '結果'); await full(p, `leader-result-${size.w}`);

      const d = await ok(await admin.get('/api/admin/wpv-leader')); await ok(await admin.put('/api/admin/wpv-leader', { data: { key: fakeKey(d), scenarioConfirmed: true } }));
      await p.goto(`/analysis/${ID}`); const sec = p.getByRole('region', { name: '情境判讀' }); await expect(sec).toBeVisible();
      for (const g of await sec.getByRole('radiogroup').all()) await g.locator('label').nth(1).click();
      await noOverflow(p, '情境'); await sec.getByRole('button', { name: '送出情境判讀' }).click(); await expect(sec).toContainText(/答對 \d／6 題/); await expect(sec).toContainText('測試用理由'); await noOverflow(p, '情境結果');

      for (const l of rest.slice(0, 3)) await submitSelf(l, ID, 4);
      const cp = await openAs(browser, c.coach, size); await cp.goto('/coach'); await acceptConsentIfAsked(cp);
      const open = async () => { await cp.goto('/coach'); await expect(cp.getByRole('heading', { name: c.group.name })).toBeVisible(); await cp.getByRole('button', { name: /產出班級專業分析報告|班級報告/ }).first().click(); };
      await open(); const portal = cp.locator('#report-portal'); await expect(portal).toContainText('完成人數少於 5 位'); await expect(portal).not.toContainText('甲主管');
      await submitSelf(rest[3], ID, 2); await open(); await expect(portal).toContainText('接得住'); await expect(portal).not.toContainText('完成人數少於 5 位'); await expect(portal).not.toContainText('甲主管'); await noOverflow(cp, '班級報告');
      if (process.env.SHOTS_DIR) await cp.screenshot({ path: `${process.env.SHOTS_DIR}/leader-group-${size.w}.png` });
    });
  }
});
