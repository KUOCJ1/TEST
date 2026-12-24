/* global process */
import { test, expect } from '@playwright/test';
import { seedClass, openAs, noOverflow, SIZES } from './seed.js';

// 教練功能拆成子頁面：電腦在左側選單切換，手機在底部導覽（放不下的收在「更多」）切換；換頁保留班別、未儲存要先問。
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
    const nav = page.getByRole('navigation', { name: size.w >= 640 ? '側邊導覽' : '主要導覽' });
    // 手機放不下的功能收在「更多」
    const go = async (name) => {
      const item = nav.getByRole('button', { name, exact: true });
      if (!(await item.isVisible())) { await nav.getByRole('button', { name: /^更多/ }).click(); await shot(page, `nav-more-${size.w}`); }
      await item.click();
    };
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
      const here = nav.getByRole('button', { name, exact: true });
      if (await here.isVisible()) await expect(here).toHaveAttribute('aria-current', 'page');
      else await expect(nav.getByRole('button', { name: `更多，目前在${name}` })).toBeVisible();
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

for (const size of SIZES) {
  test(`專案：建立、放班級、開啟班級 ${size.w}px`, async ({ browser }) => {
    test.setTimeout(120000);
    const { coach, group } = await seedClass(`prj${size.w}`, ['林學員']);
    const page = await openAs(browser, coach, size);
    await page.goto('/coach/projects');
    const form = page.getByRole('form', { name: '新增專案' });
    const name = `客戶甲年度專案 ${size.w} ${group.id.slice(0, 6)}`;
    await form.getByLabel('專案名稱').fill(name);
    await form.getByRole('button', { name: '建立專案' }).click();
    const card = page.getByRole('region', { name, exact: true });
    await card.getByLabel(`加入 ${name}`).selectOption(`groups:${group.id}`);
    await expect(card).toContainText(group.name);
    await expect(card).toContainText('已完成 0／1 人');
    await noOverflow(page, '專案'); await shot(page, `nav-projects-${size.w}`);
    await card.getByRole('button', { name: '開啟班級' }).click();
    await expect(page).toHaveURL(/\/coach$/);
    await expect(page.getByRole('heading', { level: 3, name: group.name })).toBeVisible({ timeout: 20000 });
  });
}
