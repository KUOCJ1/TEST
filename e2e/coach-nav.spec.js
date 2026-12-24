/* global process */
import { test, expect } from '@playwright/test';
import { seedClass, openAs, noOverflow, SIZES } from './seed.js';

// 教練功能拆成子頁面：電腦在左側選單切換，手機與平板在頁面上方切換；換頁保留班別、未儲存要先問。
const shot = async (page, name) => { if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` }); };
for (const size of SIZES) {
  test(`教練子頁面 ${size.w}px`, async ({ browser }) => {
    test.setTimeout(120000);
    const { coach, group } = await seedClass(`nav${size.w}`, ['林學員']);
    await coach.ctx.post(`/api/coach/groups/${group.id}/join-code`);
    const page = await openAs(browser, coach, size);
    await page.goto('/coach');
    const title = page.getByRole('heading', { level: 3, name: group.name });
    await expect(title).toBeVisible({ timeout: 20000 });
    const nav = page.getByRole('navigation', { name: size.w >= 1024 ? '側邊導覽' : '教練功能' });
    const go = (name) => nav.getByRole('button', { name, exact: true }).click();
    for (const [name, path, probe] of [['會談', '/coach/sessions', null], ['報到與名單', '/coach/members', '報到 QR Code'], ['施測與提醒', '/coach/schedule', '施測時間軸'], ['評量設定', '/coach/assessment', null], ['360° 進度', '/coach/360', null]]) {
      await go(name);
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
      if (path !== '/coach/360') await expect(title).toBeVisible();
      if (probe) await expect(page.getByRole('heading', { name: probe }).first()).toBeVisible();
      if (path === '/coach/members') { // 報到連結要指到網站根目錄，學員掃了不會進到教練頁面
        const link = new URL((await page.locator('p.break-all').first().textContent()).trim());
        expect(link.pathname).toBe('/');
      }
      await expect(nav.getByRole('button', { name, exact: true })).toHaveAttribute('aria-current', 'page');
      await noOverflow(page, name); await shot(page, `nav-${path.split('/')[2]}-${size.w}`);
    }
    // 直接開網址、重新整理都停在同一頁
    await page.goto('/coach/assessment');
    await expect(page.getByLabel('目標人數', { exact: true })).toBeVisible({ timeout: 20000 });
    // 有未儲存的改動：換頁先問，選「回去儲存」就留下
    await page.getByLabel('目標人數', { exact: true }).fill('12');
    await go('會談');
    await page.getByRole('alertdialog').getByRole('button', { name: '回去儲存' }).click();
    await expect(page).toHaveURL(/\/coach\/assessment$/);
    await expect(page.getByLabel('目標人數', { exact: true })).toHaveValue('12');
    await go('會談');
    await page.getByRole('alertdialog').getByRole('button', { name: '不儲存，離開' }).click();
    await expect(page).toHaveURL(/\/coach\/sessions$/);
    await page.goto('/coach/nothing');
    await expect(page).toHaveURL(/\/coach$/);
  });
}
