/* global process */
import { test, expect, request as pwRequest } from '@playwright/test';

// Sprint T3：學員×階段矩陣。個人格由伺服器算；目標設定是「僅班級人數」，API 就不回個人狀態。
const API = 'http://localhost:3001';
const SHOTS = process.env.STAGE_SHOTS || '';
const DAY = 86400000;
const ymd = (d) => new Date(Date.now() + d * DAY + 8 * 3600000).toISOString().slice(0, 10);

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
  const email = `e2e-mx-coach-${suffix}@example.com`;
  const reg = await ok(await coach.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name: '矩陣教練', email, password: 'abcdef12' } }), 'coach');
  await ok(await admin.patch(`/api/admin/users/${reg.user.id}/role`, { data: { role: 'coach' } }), 'promote');
  await ok(await coach.post('/api/auth/login', { data: { email, password: 'abcdef12' } }), 'coach login');
  const memberIds = [];
  for (const n of ['甲同學', '乙同學', '丙同學', '丁同學']) {
    const ctx = await pwRequest.newContext({ baseURL: API });
    const r = await ok(await ctx.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name: `${n}${suffix.slice(-4)}`, email: `e2e-mx-${n === '甲同學' ? 'a' : n === '乙同學' ? 'b' : n === '丙同學' ? 'c' : 'd'}-${suffix}@example.com`, password: 'abcdef12' } }), `member ${n}`);
    memberIds.push(r.user.id);
  }
  const g = await ok(await coach.post('/api/coach/groups', { data: { name: `矩陣班 ${suffix}`, assessmentId: 'ai-competency' } }), 'group');
  const id = g.id ?? g.group?.id;
  // 教練只能「邀請」已有帳號的人；管理員直接加入 → 由管理員把四位學員放進班級
  await ok(await admin.put(`/api/coach/groups/${id}`, { data: { memberIds } }), 'members');
  const stages = [
    { name: '課前評測', type: 'pre', startDate: ymd(-10), endDate: ymd(-5) },
    { name: '目標設定', type: 'goal', startDate: ymd(-10), endDate: ymd(-5) },
    { name: '上課', type: 'session', startDate: ymd(2), endDate: ymd(2) },
    { name: '課後複測', type: 'post', startDate: ymd(10), endDate: ymd(20) },
  ];
  await ok(await coach.put(`/api/coach/groups/${id}`, { data: { stages } }), 'stages');
  return { coach, name: `矩陣班 ${suffix}`, id };
}

for (const vp of [{ w: 375, h: 812, mobile: true }, { w: 768, h: 1024, mobile: true }, { w: 1280, h: 900, mobile: false }]) {
  test(`學員×階段矩陣（${vp.w}px）：逾期、僅班級人數、篩選、個人側欄`, async ({ browser }) => {
    const suffix = `${Date.now()}-${vp.w}`;
    const { coach, name, id } = await setup(suffix);

    // API：目標設定的個人格全是 class-only，整份回應沒有個人是否完成
    const raw = await ok(await coach.get(`/api/coach/groups/${id}/stage-matrix`), 'matrix');
    const goalCol = raw.columns.find((c) => c.type === 'goal');
    expect(raw.rows.map((r) => r.cells[goalCol.id])).toEqual(['class-only', 'class-only', 'class-only', 'class-only']);
    expect(raw.rows.every((r) => r.light === 'yellow')).toBeTruthy(); // 課前逾期 1 項

    const context = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, isMobile: vp.mobile, hasTouch: vp.mobile, storageState: await coach.storageState() });
    const page = await context.newPage();
    await page.goto('/coach');
    // 只有一個班時會自動選中；若沒有就從（手機的）班級選單選。每圈先把可能開著的選單關掉，避免擋住點擊。
    await expect(async () => {
      const closeSheet = page.getByRole('button', { name: '關閉', exact: true });
      if (await closeSheet.isVisible().catch(() => false)) await closeSheet.click({ timeout: 2000 });
      if (!(await page.getByTestId('stage-matrix').isVisible().catch(() => false))) {
        const picker = page.getByRole('button', { name: /目前班級/ });
        if (await picker.isVisible().catch(() => false)) {
          await picker.click({ timeout: 2000 });
          await page.getByRole('dialog').getByText(name, { exact: false }).first().click({ timeout: 2000 });
        } else {
          await page.getByText(name, { exact: false }).first().click({ timeout: 2000 });
        }
      }
      await expect(page.getByTestId('stage-matrix')).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 45000 });

    await expect(page.getByTestId('class-light')).toHaveAttribute('data-light', 'red'); // 課前逾期未完成
    await page.getByTestId('stage-matrix').scrollIntoViewIfNeeded();
    // 手機（< 640px）是學員清單＋「查看哪一個階段」下拉；平板以上是完整矩陣表
    const list = vp.w < 640;
    if (list) await page.getByTestId('matrix-stage-select').selectOption({ index: 1 }); // 目標設定
    else await expect(page.getByTestId('matrix-table-wrap')).toBeVisible();
    await expect(page.getByTestId('stage-matrix').getByText('僅班級人數').first()).toBeVisible();
    await expect(page.getByTestId('stage-matrix').getByText('甲同學').first()).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/matrix-${vp.w}.png` });

    // 篩選：有逾期（4 人都有）→ 搜尋縮成一人 → 沒有符合
    await page.getByTestId('filter-overdue').click();
    await page.getByLabel('搜尋姓名').fill('乙同學');
    await expect(page.getByTestId('stage-matrix').getByText('乙同學').first()).toBeVisible();
    await expect(page.getByTestId('stage-matrix').getByText('甲同學')).toHaveCount(0);
    await page.getByLabel('搜尋姓名').fill('沒有這個人');
    await expect(page.getByTestId('matrix-empty')).toBeVisible();
    await page.getByLabel('搜尋姓名').fill('');

    // 點一位學員開側欄：個人時間軸；e2e 沒設定 SMTP → 提醒按鈕停用並說明
    const first = list ? page.getByTestId('matrix-list').getByRole('button').first() : page.locator('[data-testid^="row-"]').first();
    await first.click();
    const panel = page.getByTestId('person-panel');
    await expect(panel).toBeVisible();
    await expect(panel.getByText('課前評測', { exact: true })).toBeVisible();
    await expect(panel.getByText(/最後上線日/)).toBeVisible();
    await expect(panel.getByText(/不會顯示個人是否完成/)).toBeVisible();
    await expect(panel.getByTestId('remind-member')).toBeDisabled();
    await expect(panel.getByText('建立一對一會談')).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/matrix-panel-${vp.w}.png` });
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);

    await noOverflow(page, `${vp.w}px 矩陣`);
    await context.close();
  });
}
