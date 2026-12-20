/* global process */
import { test, expect, request as pwRequest } from '@playwright/test';

// 補強：「結案並封存」要找得到、手機點得到。
// 四個入口（班別列表卡片、手機底部選單、班級標題列、工作台「可以結案了」每一列）開同一個確認視窗（含 C2 的報告檢查與「先產報告」）。
const API = 'http://localhost:3001';
const SHOTS = process.env.CLOSE_SHOTS_DIR || '';

async function ok(res, label) {
  expect(res.ok(), `${label}: ${res.status()} ${await res.text()}`).toBeTruthy();
  return res.json();
}
async function noOverflow(page, label) {
  const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: window.innerWidth }));
  expect(m.doc, `${label}：整頁水平溢出（${m.doc} > ${m.vw}）`).toBeLessThanOrEqual(m.vw);
}

async function setup(suffix) {
  const admin = await pwRequest.newContext({ baseURL: API });
  await ok(await admin.post('/api/auth/login', { data: { email: 'admin@e2e.test', password: 'E2eTest1234' } }), 'admin login');
  const coach = await pwRequest.newContext({ baseURL: API });
  const email = `e2e-close-coach-${suffix}@example.com`;
  const reg = await ok(await coach.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name: '結案教練', email, password: 'abcdef12' } }), 'coach');
  await ok(await admin.patch(`/api/admin/users/${reg.user.id}/role`, { data: { role: 'coach' } }), 'promote');
  await ok(await coach.post('/api/auth/login', { data: { email, password: 'abcdef12' } }), 'coach login');
  const oldName = `舊班 ${suffix}`;
  const curName = `現有班 ${suffix}`;
  const { group: old } = await ok(await coach.post('/api/coach/groups', { data: { name: oldName, assessmentId: 'ai-competency' } }), 'old group');
  await ok(await coach.put(`/api/coach/groups/${old.id}`, { data: { endDate: '2026-01-05' } }), 'old endDate');
  const { group: cur } = await ok(await coach.post('/api/coach/groups', { data: { name: curName, assessmentId: 'ai-competency' } }), 'cur group');
  return { coach, oldName, curName, old, cur };
}

for (const vp of [{ w: 375, h: 812, mobile: true }, { w: 768, h: 1024, mobile: true }, { w: 1280, h: 800, mobile: false }]) {
  test(`結案入口（${vp.w}px）：工作台每列、班級標題列都找得到，開同一個確認視窗`, async ({ browser }) => {
    const suffix = `${Date.now()}-${vp.w}`;
    const { coach, oldName, curName } = await setup(suffix);
    const context = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, isMobile: vp.mobile, hasTouch: vp.mobile, storageState: await coach.storageState() });
    const page = await context.newPage();
    await page.goto('/coach');

    // 1. 工作台「可以結案了」：每一列有「結案並封存」，不只「去看」。
    //    手機的工作台預設收合：標題要提到「1 個班可結案」（不能只寫「沒有待辦」），展開後才看得到每一列。
    const note = page.getByRole('note').filter({ hasText: '可以結案了' });
    const summary = page.locator('summary', { hasText: '今天要做什麼' });
    // 進頁面後（Vite 開發伺服器冷啟動時）頁面會重新載入一次，剛展開的收合區塊會被收回去；
    // 所以整段「展開 → 檢查 → 開確認視窗 → 取消」包在可重試的區塊裡，被重新載入打斷就從頭再來。
    await expect(async () => {
      if (await summary.isVisible()) {
        await expect(summary).toContainText('1 個班可結案', { timeout: 3000 });
        const open = await page.locator('details').first().evaluate((d) => d.open).catch(() => false);
        if (!open) await summary.click();
      }
      await expect(note).toBeVisible({ timeout: 3000 });
      const rowBtn = note.getByRole('button', { name: `結案並封存 ${oldName}` });
      await expect(rowBtn).toBeVisible({ timeout: 3000 });
      await expect(rowBtn).toBeInViewport();
      await expect(rowBtn).toHaveText('結案並封存');
      await expect(note.getByRole('button', { name: `去看 ${oldName}` })).toBeVisible();
      await noOverflow(page, `${vp.w}px 工作台`);
      const box = await rowBtn.boundingBox();
      // 按鈕要整個在畫面裡（班名很長時不能被擠出右邊）
      expect(box.x, '工作台結案按鈕左緣').toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, '工作台結案按鈕右緣（不能超出畫面）').toBeLessThanOrEqual(vp.w);
      if (vp.mobile) expect(box.height, '工作台結案按鈕高度').toBeGreaterThanOrEqual(44);
      if (SHOTS) await note.screenshot({ path: `${SHOTS}/workbench-${vp.w}.png` });

      // 開同一個確認視窗：有影響數量、「還沒有產出過客戶版報告」、「先產報告」；取消不結案。
      await rowBtn.click();
      const dlg = page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: '結案並封存這個班？' });
      await expect(dlg).toBeVisible({ timeout: 3000 });
      await expect(dlg).toContainText('還沒有產出過客戶版報告');
      await expect(dlg.getByRole('button', { name: '先產報告' })).toBeVisible();
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/confirm-${vp.w}.png` });
      await dlg.getByRole('button', { name: /取消/ }).click();
      await expect(dlg).toHaveCount(0);
    }).toPass({ timeout: 45000 });

    // 2. 班級標題列的按鈕（手機與平板的班別列表是下拉選單，入口不能只靠班別卡片）。
    const picker = page.getByRole('button', { name: /目前班級/ });
    const usesPicker = await picker.isVisible({ timeout: 10000 }).catch(() => false);
    if (usesPicker) {
      await picker.click();
      await page.getByRole('dialog', { name: '切換班級' }).getByRole('button', { name: new RegExp(curName) }).first().click();
    } else {
      await page.getByText(curName).first().click();
    }
    await expect(page.getByRole('heading', { name: curName })).toBeVisible();
    const headBtn = page.getByRole('button', { name: `結案並封存 ${curName}` }).last();
    await expect(headBtn).toBeVisible();
    await expect(headBtn).toBeInViewport();
    const hbox = await headBtn.boundingBox();
    expect(hbox.x + hbox.width, '標題列結案按鈕右緣（不能超出畫面）').toBeLessThanOrEqual(vp.w);
    if (vp.mobile) expect(hbox.height, '標題列結案按鈕高度').toBeGreaterThanOrEqual(44);
    await noOverflow(page, `${vp.w}px 班級總覽`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/header-${vp.w}.png` });
    await headBtn.click();
    const dlg2 = page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: '結案並封存這個班？' });
    await expect(dlg2).toBeVisible();
    await expect(dlg2.getByRole('button', { name: '先產報告' })).toBeVisible();
    await dlg2.getByRole('button', { name: /取消/ }).click();

    // 3. 桌機（列表卡片可見時）：班別卡片的結案圖示有文字標籤與 aria-label。
    if (!usesPicker) {
      const cardBtn = page.getByRole('button', { name: `結案並封存 ${curName}` }).first();
      await expect(cardBtn).toBeVisible();
      await expect(cardBtn).toContainText('結案');
      await expect(cardBtn).toHaveAttribute('title', /結案並封存/);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/card-${vp.w}.png` });
    }
    await context.close();
  });
}

test('工作台「結案並封存」按下確認後：該班從「可以結案了」消失，教練列表也不再列出', async ({ browser }) => {
  const suffix = `${Date.now()}-do`;
  const { coach, oldName } = await setup(suffix);
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, storageState: await coach.storageState() });
  const page = await context.newPage();
  await page.goto('/coach');
  const note = page.getByRole('note').filter({ hasText: '可以結案了' });
  const dlg = page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: '結案並封存這個班？' });
  // 被頁面重新載入打斷（收合區塊被收回去）就從頭再來。
  await expect(async () => {
    const open = await page.locator('details').first().evaluate((d) => d.open).catch(() => false);
    if (!open) await page.locator('summary', { hasText: '今天要做什麼' }).click();
    await note.getByRole('button', { name: `結案並封存 ${oldName}` }).click({ timeout: 3000 });
    await expect(dlg).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 45000 });
  await dlg.getByRole('button', { name: '結案並封存', exact: true }).click();
  await expect(page.getByText('已結案並封存，資料保留')).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole('button', { name: `結案並封存 ${oldName}` })).toHaveCount(0);
  const list = await (await coach.get('/api/coach/groups')).json();
  expect((list.groups ?? list).some((g) => g.name === oldName)).toBe(false);
  await context.close();
});
