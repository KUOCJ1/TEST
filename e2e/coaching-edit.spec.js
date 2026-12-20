/* global process */
import { test, expect, request as pwRequest } from '@playwright/test';

// C3-1 編輯會談：教練改主題與日期、換參與者；有學員繳了反思後，日期與參與者鎖定（畫面停用、伺服器也擋）。
// 資料用 API 種，畫面驗證才用瀏覽器。設了 SHOTS_DIR 就存截圖供人工檢查。

const API = 'http://localhost:3001';
const SHOTS = process.env.SHOTS_DIR;
const ok = async (res, label) => { expect(res.ok(), `${label}: ${res.status()} ${await res.text()}`).toBeTruthy(); return res.json(); };

for (const [label, size] of [['桌機', { width: 1280, height: 900 }], ['手機', { width: 375, height: 800 }]]) {
  test(`${label}：編輯會談 → 改主題與日期、換參與者；有人繳反思後鎖定`, async ({ browser }) => {
    const sfx = `${Date.now()}-${label === '桌機' ? 'd' : 'm'}`;
    const admin = await pwRequest.newContext({ baseURL: API });
    await ok(await admin.post('/api/auth/login', { data: { email: 'admin@e2e.test', password: 'E2eTest1234' } }), 'admin');
    const coach = await pwRequest.newContext({ baseURL: API });
    const reg = await ok(await coach.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name: '編輯會談教練', email: `e2e-edit-coach-${sfx}@example.com`, password: 'abcdef12' } }), 'coach');
    await ok(await admin.patch(`/api/admin/users/${reg.user.id}/role`, { data: { role: 'coach' } }), 'promote');
    await ok(await coach.post('/api/auth/login', { data: { email: `e2e-edit-coach-${sfx}@example.com`, password: 'abcdef12' } }), 'login');
    const groupName = `編輯會談班 ${sfx}`;
    const { group } = await ok(await coach.post('/api/coach/groups', { data: { name: groupName, assessmentId: 'ai-competency' } }), 'group');
    const { group: g } = await ok(await coach.post(`/api/coach/groups/${group.id}/join-code`), 'code');
    const learners = [];
    for (const n of ['甲', '乙', '丙']) {
      const s = await pwRequest.newContext({ baseURL: API });
      const r = await ok(await s.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name: `編輯學員${n}`, email: `e2e-edit-${n}-${sfx}@example.com`, password: 'abcdef12', joinCode: g.joinCode } }), `learner ${n}`);
      learners.push({ ctx: s, id: r.user.id, name: `編輯學員${n}` });
    }
    const { session } = await ok(await coach.post(`/api/coach/groups/${group.id}/sessions`, { data: { type: 'team', title: '原本的主題', sessionDate: '2027-03-01T04:00:00.000Z', participantIds: [learners[0].id, learners[1].id] } }), 'session');

    const ctx = await browser.newContext({ storageState: await coach.storageState(), viewport: size });
    const page = await ctx.newPage();
    await page.goto('/coach');
    await expect(page.getByRole('heading', { name: groupName })).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: '會談', exact: true }).click();
    await expect(page.getByRole('heading', { name: '原本的主題' })).toBeVisible({ timeout: 15000 });

    // 改主題與日期、把乙換成丙
    await page.getByRole('button', { name: '編輯會談「原本的主題」' }).click();
    const form = page.getByRole('region', { name: /編輯會談/ });
    await form.getByLabel('主題').fill('改過的主題');
    await form.getByLabel('會談日期').fill('2027-03-10');
    await form.getByRole('checkbox', { name: learners[1].name }).uncheck();
    await form.getByRole('checkbox', { name: learners[2].name }).check();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/c3-edit-${label}.png` });
    await form.getByRole('button', { name: '儲存變更' }).click();
    await expect(page.getByRole('heading', { name: '改過的主題' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('2027/03/10', { exact: false }).first()).toBeVisible();
    await expect(page.getByText(learners[2].name).first()).toBeVisible();
    await expect(page.getByText(learners[1].name)).toHaveCount(0);
    // 預設期限跟著日期走（3/10 + 3 天 = 3/13）
    await expect(page.getByText('期限 2027/03/13').first()).toBeVisible();

    // 學員甲繳反思 → 鎖定
    await ok(await learners[0].ctx.put(`/api/reflections/${session.id}`, { data: { insight: '有收穫', action: '去做一件事', support: '', rating: 5 } }), 'reflect');
    await page.reload();
    await page.getByRole('button', { name: '會談', exact: true }).click();
    await page.getByRole('button', { name: '編輯會談「改過的主題」' }).click({ timeout: 15000 });
    const locked = page.getByRole('region', { name: /編輯會談/ });
    await expect(locked.getByRole('note')).toContainText('會談日期與參與者已鎖定');
    await expect(locked.getByLabel('會談日期')).toBeDisabled();
    await expect(locked.getByRole('checkbox', { name: learners[0].name })).toBeDisabled();
    await locked.getByLabel('主題').fill('鎖定後仍可改主題');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/c3-edit-locked-${label}.png` });
    await locked.getByRole('button', { name: '儲存變更' }).click();
    await expect(page.getByRole('heading', { name: '鎖定後仍可改主題' })).toBeVisible({ timeout: 15000 });

    // 伺服器端也擋（直接打 API）
    const r = await coach.patch(`/api/coach/sessions/${session.id}`, { data: { sessionDate: '2027-04-01T04:00:00.000Z' } });
    expect(r.status()).toBe(409);
    expect((await r.json()).code).toBe('SESSION_LOCKED');

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '不橫向捲動').toBeTruthy();
    await ctx.close();
  });
}
