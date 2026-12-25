/* global process */
import { test, expect } from '@playwright/test';
import { acceptConsentIfAsked } from './helpers.js';
import { adminCtx, seedClass, openAs, noOverflow, SIZES } from './seed.js';

const shot = async (page, name) => { if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true }); };
for (const size of SIZES) {
  test(`題庫分類 ${size.w}px：學員首頁、教練開班、管理後台都依類別分組`, async ({ browser }) => {
    test.setTimeout(90000);
    const { coach, learners } = await seedClass(`cat${size.w}`, ['甲']);
    const lp = await openAs(browser, learners[0], size); await lp.goto('/home'); await expect(lp.getByRole('heading', { name: '選擇評量' })).toBeVisible({ timeout: 20000 });
    for (const name of ['班級指定', '性格與性向']) await expect(lp.getByRole('region', { name, exact: true })).toBeVisible();
    await noOverflow(lp, '我的評量'); await shot(lp, `cat-home-${size.w}`);

    const cp = await openAs(browser, coach, size); await cp.goto('/coach');
    if (size.w < 640) await cp.getByRole('button', { name: /目前班級/ }).click();
    await cp.getByRole('button', { name: /建立班別/ }).first().click();
    const groups = cp.getByLabel('評量題庫').locator('optgroup'); await expect(groups.first()).toHaveAttribute('label', 'AI 相關'); await expect(groups.last()).toHaveAttribute('label', '性格與性向');
    await noOverflow(cp, '教練開班');

    const ap = await openAs(browser, { ctx: await adminCtx() }, size); await ap.goto('/admin?tab=analytics'); await acceptConsentIfAsked(ap); await ap.goto('/admin?tab=analytics');
    if (size.w < 640) await ap.locator('summary', { hasText: '題庫啟用狀態' }).click();
    const org = ap.getByRole('group', { name: '組織與團隊' }).first(); await expect(org).toContainText('敬業度調查'); await expect(ap.getByRole('group', { name: '管理職能' }).first()).toContainText('領導力羅盤');
    await noOverflow(ap, '管理後台'); await shot(ap, `cat-admin-${size.w}`);
  });
}
