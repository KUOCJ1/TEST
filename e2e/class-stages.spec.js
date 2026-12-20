/* global process */
import { test, expect, request as pwRequest } from '@playwright/test';

// Sprint T1：班級階段。範本帶預設階段、教練只填上課日就帶出全部日期、可逐項改；舊班不受影響。
// 設了 STAGE_SHOTS 就把畫面存成截圖，供人工逐屏檢查。
const API = 'http://localhost:3001';
const SHOTS = process.env.STAGE_SHOTS || '';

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
  const email = `e2e-stage-coach-${suffix}@example.com`;
  const reg = await ok(await coach.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name: '階段教練', email, password: 'abcdef12' } }), 'coach');
  await ok(await admin.patch(`/api/admin/users/${reg.user.id}/role`, { data: { role: 'coach' } }), 'promote');
  await ok(await coach.post('/api/auth/login', { data: { email, password: 'abcdef12' } }), 'coach login');
  const { template } = await ok(await admin.post('/api/admin/project-templates', { data: { name: `AI 職能工作坊 ${suffix}`, assessmentId: 'ai-competency', stagePreset: 'workshop' } }), 'template');
  return { coach, template };
}

for (const vp of [{ w: 375, h: 812, mobile: true }, { w: 768, h: 1024, mobile: true }, { w: 1280, h: 900, mobile: false }]) {
  test(`階段（${vp.w}px）：選範本、只填上課日，八個階段自動帶出，可逐項改日期`, async ({ browser }) => {
    const suffix = `${Date.now()}-${vp.w}`;
    const { coach, template } = await setup(suffix);
    const context = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, isMobile: vp.mobile, hasTouch: vp.mobile, storageState: await coach.storageState() });
    const page = await context.newPage();
    await page.goto('/coach');
    const name = `階段班 ${suffix}`;

    // 建立班別：選範本 → 出現「上課日」→ 只填上課日。整段包進可重試區塊（開發伺服器剛啟動時頁面會重新載入一次）。
    await expect(async () => {
      if (!(await page.getByLabel('班別名稱').isVisible().catch(() => false))) {
        const picker = page.getByRole('button', { name: /目前班級/ });
        if (await picker.isVisible().catch(() => false)) await picker.click({ timeout: 3000 });
        await page.getByRole('button', { name: /建立班別/ }).first().click({ timeout: 3000 });
      }
      await page.getByLabel('班別名稱').fill(name, { timeout: 3000 });
      await page.getByLabel('專案範本').selectOption({ label: `專案範本：${template.name}` }, { timeout: 3000 });
      await expect(page.getByLabel('上課日（選填）')).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 45000 });
    await page.getByLabel('上課日（選填）').fill('2027-06-15');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/create-${vp.w}.png` });
    await page.getByRole('button', { name: '建立', exact: true }).click();
    await expect(page.getByRole('heading', { name })).toBeVisible({ timeout: 15000 });

    // 「成員與設定」→「施測與提醒」：八個階段、日期照範本推算
    await page.getByRole('button', { name: '成員與設定' }).click();
    await page.getByRole('button', { name: '施測與提醒' }).click();
    const list = page.getByRole('list', { name: '班級階段' });
    await expect(list.getByRole('listitem')).toHaveCount(8, { timeout: 10000 });
    await expect(list.getByLabel('開始日').first()).toHaveValue('2027-06-01'); // 名單 D-14
    await expect(page.getByLabel('名稱').nth(1)).toHaveValue('課前評測');
    await expect(list.getByLabel('開始日').nth(1)).toHaveValue('2027-06-05'); // 課前 D-10
    await expect(list.getByLabel('截止日').nth(1)).toHaveValue('2027-06-13'); // 課前 D-2
    await expect(list.getByLabel('開始日').nth(5)).toHaveValue('2027-07-06'); // 課後 D+21
    await noOverflow(page, `${vp.w}px 階段編輯器`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/editor-${vp.w}.png`, fullPage: true });

    // 逐項改：課後截止日改成 7/30 → 儲存 → 班級截止日同步
    await list.getByLabel('截止日').nth(5).fill('2027-07-30');
    await expect(page.getByText('有尚未儲存的變更')).toBeVisible();
    await page.getByRole('button', { name: '儲存階段' }).click();
    await expect(page.getByText('已儲存階段')).toBeVisible({ timeout: 10000 });
    const groups = await (await coach.get('/api/coach/groups')).json();
    const g = groups.groups.find((x) => x.name === name);
    expect(g.endDate).toBe('2027-07-30');
    expect(g.stages.length).toBe(8);
    await context.close();
  });
}

test('舊班（沒有階段）：還是兩個日期，可以改用階段管理時程', async ({ browser }) => {
  const suffix = `${Date.now()}-legacy`;
  const { coach } = await setup(suffix);
  const { group } = await ok(await coach.post('/api/coach/groups', { data: { name: `舊式班 ${suffix}`, assessmentId: 'ai-competency' } }), 'group');
  await ok(await coach.put(`/api/coach/groups/${group.id}`, { data: { startDate: '2027-03-01', endDate: '2027-03-31' } }), 'dates');
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, storageState: await coach.storageState() });
  const page = await context.newPage();
  await page.goto('/coach');
  await expect(async () => {
    await page.getByRole('button', { name: '成員與設定' }).click({ timeout: 3000 });
    await page.getByRole('button', { name: '施測與提醒' }).click({ timeout: 3000 });
    await expect(page.getByLabel('開始日期')).toHaveValue('2027-03-01', { timeout: 3000 });
  }).toPass({ timeout: 45000 });
  await expect(page.getByLabel('截止日期')).toHaveValue('2027-03-31');
  await page.getByRole('button', { name: '改用階段管理時程' }).click();
  const list = page.getByRole('list', { name: '班級階段' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list.getByLabel('開始日').first()).toHaveValue('2027-03-01');
  await noOverflow(page, '舊班改用階段');
  await context.close();
});
