/* global process */
import { test, expect, request as pwRequest } from '@playwright/test';

// Sprint T6：學員首頁「我的旅程」——第一屏看得到目前站與這週要做的；展開看全部階段與自己的狀態。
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
  const email = `e2e-jr-coach-${suffix}@example.com`;
  const reg = await ok(await coach.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name: '旅程教練', email, password: 'abcdef12' } }), 'coach');
  await ok(await admin.patch(`/api/admin/users/${reg.user.id}/role`, { data: { role: 'coach' } }), 'promote');
  await ok(await coach.post('/api/auth/login', { data: { email, password: 'abcdef12' } }), 'coach login');
  const learner = await pwRequest.newContext({ baseURL: API });
  const lreg = await ok(await learner.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name: `旅程學員${suffix.slice(-4)}`, email: `e2e-jr-learner-${suffix}@example.com`, password: 'abcdef12' } }), 'learner');
  await ok(await learner.post('/api/auth/login', { data: { email: `e2e-jr-learner-${suffix}@example.com`, password: 'abcdef12' } }), 'learner login');
  const g = await ok(await coach.post('/api/coach/groups', { data: { name: `旅程班 ${suffix}`, assessmentId: 'ai-competency' } }), 'group');
  const id = g.id ?? g.group?.id;
  await ok(await admin.put(`/api/coach/groups/${id}`, { data: { memberIds: [lreg.user.id] } }), 'member');
  const stages = [
    { name: '名單與報到', type: 'roster', startDate: ymd(-12), endDate: ymd(-6) },
    { name: '課前評測', type: 'pre', startDate: ymd(-5), endDate: ymd(3) },
    { name: '上課', type: 'session', startDate: ymd(6), endDate: ymd(6) },
    { name: '課後複測', type: 'post', startDate: ymd(20), endDate: ymd(30) },
  ];
  await ok(await coach.put(`/api/coach/groups/${id}`, { data: { stages } }), 'stages');
  return { learner, name: `旅程班 ${suffix}` };
}

for (const vp of [{ w: 375, h: 812, mobile: true }, { w: 768, h: 1024, mobile: true }, { w: 1280, h: 900, mobile: false }]) {
  test(`學員「我的旅程」（${vp.w}px）：第一屏有目前站與這週要做的；展開有全部階段與自己的狀態`, async ({ browser }) => {
    const suffix = `${Date.now()}-${vp.w}`;
    const { learner } = await setup(suffix);
    const context = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, isMobile: vp.mobile, hasTouch: vp.mobile, storageState: await learner.storageState() });
    const page = await context.newPage();
    await page.goto('/');

    const current = page.getByTestId('journey-current');
    await expect(current).toBeVisible({ timeout: 30000 });
    await expect(current).toContainText('第 2／4 站 課前評測');
    await expect(current).toContainText('還有 3 天截止');
    const week = page.getByTestId('journey-this-week');
    await expect(week).toContainText('這週要做的：開始「');
    // 第一屏（不捲動）就看得到目前站與這週要做的
    const bar = await page.getByTestId('my-journey').boundingBox();
    expect(bar.y + 80, '我的旅程在第一屏內').toBeLessThan(vp.h);

    // 「這週要做的」與上方「下一步」卡片同一個來源
    await expect(page.getByRole('heading', { name: /課前評測/ }).first()).toBeVisible();

    await page.getByRole('button', { name: /我的旅程/ }).click();
    const items = page.getByTestId('journey-stage');
    await expect(items).toHaveCount(4);
    await expect(items.nth(0)).toContainText('已完成'); // 名單與報到：已加入
    await expect(items.nth(1)).toContainText('快到期');
    await expect(items.nth(1)).toContainText('目前在這');
    await expect(items.nth(2)).not.toContainText('已完成'); // 上課：只有日期
    await expect(page.getByTestId('journey-privacy')).toContainText('教練看不到：你有沒有設定發展目標');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/journey-${vp.w}.png` });
    await noOverflow(page, `${vp.w}px 學員首頁`);
    await context.close();
  });
}
