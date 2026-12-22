/* global process */
import { test, expect, request as pwRequest } from '@playwright/test';

// Sprint T2：班級總覽第一屏——四張狀態卡＋階段時間軸（今天的線）。
// 設了 STAGE_SHOTS 就存截圖供人工逐屏檢查。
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
  const email = `e2e-tl-coach-${suffix}@example.com`;
  const reg = await ok(await coach.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name: '時間軸教練', email, password: 'abcdef12' } }), 'coach');
  await ok(await admin.patch(`/api/admin/users/${reg.user.id}/role`, { data: { role: 'coach' } }), 'promote');
  await ok(await coach.post('/api/auth/login', { data: { email, password: 'abcdef12' } }), 'coach login');
  // 班級：目標 3 人但沒人加入 → 「名單與報到」已過期且沒做完＝落後；課前進行中；課後未到
  const group = await ok(await coach.post('/api/coach/groups', { data: { name: `時間軸班 ${suffix}`, assessmentId: 'ai-competency', targetHeadcount: 3 } }), 'group');
  const stages = [
    { name: '名單與報到', type: 'roster', startDate: ymd(-12), endDate: ymd(-6) },
    { name: '課前評測', type: 'pre', startDate: ymd(-5), endDate: ymd(4) },
    { name: '上課', type: 'session', startDate: ymd(6), endDate: ymd(6) },
    { name: '課後複測', type: 'post', startDate: ymd(20), endDate: ymd(30) },
  ];
  await ok(await coach.put(`/api/coach/groups/${group.id ?? group.group?.id}`, { data: { stages } }), 'stages');
  return { coach, name: `時間軸班 ${suffix}` };
}

for (const vp of [{ w: 375, h: 812, mobile: true }, { w: 768, h: 1024, mobile: true }, { w: 1280, h: 900, mobile: false },
  // 網路慢（教練端 API 晚 1.2 秒）：上方工作台與甘特圖晚到會把版面往下推，捲動仍要停在班級區（DEF-012）。
  { w: 768, h: 1024, mobile: true, slow: 1200 }, { w: 1280, h: 900, mobile: false, slow: 1200 }]) {
  test(`班級總覽時間軸（${vp.w}px${vp.slow ? '、慢速網路' : ''}）：燈號、目前第幾站、下一個截止、今天線、點色塊看該站`, async ({ browser }) => {
    const suffix = `${Date.now()}-${vp.w}-${vp.slow ?? 0}`;
    const { coach, name } = await setup(suffix);
    const context = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, isMobile: vp.mobile, hasTouch: vp.mobile, storageState: await coach.storageState() });
    const page = await context.newPage();
    if (vp.slow) await page.route('**/api/coach/**', async (route) => { await new Promise((r) => setTimeout(r, vp.slow)); await route.continue(); });
    await page.goto('/coach');

    // 從教練首頁的甘特圖點班名進入該班：頁面會捲到班級區，總覽第一屏就是燈號、第幾站、下一個截止與時間軸
    await expect(async () => {
      const closeSheet = page.getByRole('button', { name: '關閉', exact: true });
      if (await closeSheet.isVisible().catch(() => false)) await closeSheet.click({ timeout: 2000 });
      if (vp.w < 640 && !(await page.getByTestId('gantt-row').first().isVisible().catch(() => false))) await page.getByTestId('gantt-summary').click({ timeout: 3000 });
      await page.getByTestId('gantt-row').filter({ hasText: name }).locator('button').first().click({ timeout: 3000 });
      await expect(page.getByTestId('class-timeline')).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 45000 });

    // 手機的「切換班級」面板若還開著就關掉（選班那一步點到的可能是面板後面的標題）
    const closeSheet = page.getByRole('button', { name: '關閉', exact: true });
    if (await closeSheet.isVisible().catch(() => false)) await closeSheet.click();

    // 名單與報到：目標 3 人、0 人加入、已過 → 落後（紅），原因寫出是哪一站
    await expect(page.getByTestId('class-light')).toHaveAttribute('data-light', 'red');
    await expect(page.getByTestId('class-light')).toContainText('落後');
    await expect(page.getByTestId('class-timeline').getByText(/名單與報到 已逾期未完成/)).toBeVisible();
    await expect(page.getByTestId('class-timeline').getByText('第 2／4 站')).toBeVisible();
    await expect(page.getByTestId('class-timeline').getByText('下一個截止')).toBeVisible();
    await expect(page.getByTestId('today-line')).toBeVisible();
    await expect(page.getByTestId('stage-block-0')).toHaveAttribute('data-state', 'past');
    await expect(page.getByTestId('stage-block-1')).toHaveAttribute('data-state', 'current');
    await expect(page.getByTestId('stage-block-3')).toHaveAttribute('data-state', 'upcoming');

    // 桌機與平板：不捲動就看得到四張卡與時間軸。手機上方有頁首、班級選單與分頁（約 700px），
    // 所以手機要求的是：它是總覽分頁裡的第一個區塊，而且整塊夠矮（不吃掉整個螢幕）。
    const boxOf = async () => page.getByTestId('class-timeline').boundingBox();
    if (vp.w >= 768) await expect.poll(async () => { const b = await boxOf(); return b.y + b.height; }, { message: '時間軸在第一屏內', timeout: 8000 }).toBeLessThan(vp.h);
    else expect((await boxOf()).height, '手機上這一塊要夠矮').toBeLessThan(vp.h * 0.6);

    // 點色塊 → 顯示該站名稱與日期；再點一次取消
    await page.getByTestId('stage-block-2').click();
    await expect(page.getByTestId('stage-detail')).toContainText('第 3 站 上課');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/timeline-${vp.w}.png` });
    await page.getByTestId('stage-block-2').click();
    await expect(page.getByTestId('stage-detail')).toHaveCount(0);

    await noOverflow(page, `${vp.w}px 班級總覽時間軸`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/timeline-full-${vp.w}.png`, fullPage: false });
    await context.close();
  });
}
