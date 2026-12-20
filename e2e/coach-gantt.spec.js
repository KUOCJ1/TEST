/* global process */
import { test, expect, request as pwRequest } from '@playwright/test';

// Sprint T4：教練首頁甘特圖。一班一列、依風險排序（落後→正常→尚未開始）、今天紅線；手機改成卡片。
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
  const email = `e2e-gantt-coach-${suffix}@example.com`;
  const reg = await ok(await coach.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name: '甘特教練', email, password: 'abcdef12' } }), 'coach');
  await ok(await admin.patch(`/api/admin/users/${reg.user.id}/role`, { data: { role: 'coach' } }), 'promote');
  await ok(await coach.post('/api/auth/login', { data: { email, password: 'abcdef12' } }), 'coach login');
  const make = async (name, stages, targetHeadcount) => {
    const g = await ok(await coach.post('/api/coach/groups', { data: { name, assessmentId: 'ai-competency', targetHeadcount } }), name);
    await ok(await coach.put(`/api/coach/groups/${g.id ?? g.group?.id}`, { data: { stages } }), `${name} stages`);
  };
  // 落後：名單階段已過、目標 3 人但沒人加入
  await make(`落後班 ${suffix}`, [
    { name: '名單與報到', type: 'roster', startDate: ymd(-12), endDate: ymd(-6) },
    { name: '課前評測', type: 'pre', startDate: ymd(-5), endDate: ymd(6) },
    { name: '課後複測', type: 'post', startDate: ymd(20), endDate: ymd(30) },
  ], 3);
  // 正常：階段都還沒到截止、沒有人數目標
  await make(`正常班 ${suffix}`, [
    { name: '課前評測', type: 'pre', startDate: ymd(-3), endDate: ymd(25) },
    { name: '課後複測', type: 'post', startDate: ymd(40), endDate: ymd(50) },
  ]);
  // 尚未開始
  await make(`未開始班 ${suffix}`, [
    { name: '課前評測', type: 'pre', startDate: ymd(10), endDate: ymd(20) },
    { name: '課後複測', type: 'post', startDate: ymd(40), endDate: ymd(50) },
  ]);
  return { coach };
}

for (const vp of [{ w: 375, h: 812, mobile: true }, { w: 768, h: 1024, mobile: true }, { w: 1280, h: 900, mobile: false }]) {
  test(`教練首頁甘特圖（${vp.w}px）：依風險排序、今天紅線、點班名進班`, async ({ browser }) => {
    const suffix = `${Date.now()}-${vp.w}`;
    const { coach } = await setup(suffix);
    const context = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, isMobile: vp.mobile, hasTouch: vp.mobile, storageState: await coach.storageState() });
    const page = await context.newPage();
    await page.goto('/coach');
    await expect(page.getByTestId('coach-gantt')).toBeVisible({ timeout: 30000 });
    // 手機：預設收合成一行摘要（第一屏留給班級名稱與完成率）；點開才看到卡片
    if (vp.w < 640) {
      await expect(page.getByTestId('gantt-summary')).toHaveText('1 個落後、1 個正常、1 個尚未開始');
      await page.getByTestId('gantt-summary').click();
    }

    const names = await page.getByTestId('gantt-row').evaluateAll((els) => els.map((e) => e.querySelector('button')?.textContent?.trim()));
    expect(names).toEqual([`落後班 ${suffix}`, `正常班 ${suffix}`, `未開始班 ${suffix}`]);
    const lights = await page.getByTestId('gantt-light').evaluateAll((els) => els.map((e) => e.textContent.trim()));
    expect(lights).toEqual(['落後', '正常', '尚未開始']);
    await expect(page.getByTestId('gantt-row').first()).toContainText('名單與報到 已逾期未完成');

    if (vp.w >= 640) {
      await expect(page.getByTestId('gantt-desktop')).toBeVisible();
      await expect(page.getByTestId('gantt-today').first()).toBeVisible();
      expect(await page.getByTestId('gantt-block').count()).toBeGreaterThanOrEqual(7);
    } else {
      await expect(page.getByTestId('gantt-cards')).toBeVisible();
      await expect(page.getByTestId('gantt-block')).toHaveCount(0);
    }
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/gantt-${vp.w}.png` });
    await noOverflow(page, `${vp.w}px 教練首頁`);

    // 點班名 → 進入該班（出現班級時間軸）
    await page.getByTestId('gantt-row').first().locator('button').first().click();
    await expect(page.getByTestId('class-timeline')).toBeVisible({ timeout: 15000 });
    await context.close();
  });
}
