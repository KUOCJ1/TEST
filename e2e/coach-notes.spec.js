/* global process */
import { test, expect, request as pwRequest } from '@playwright/test';
import { acceptConsentIfAsked } from './helpers.js';

// C3-2 教練筆記與下次焦點：教練寫筆記 → 重新整理還在 → 建立下一場一對一時自動帶入「下次焦點」→ 學員的頁面與 API 都看不到。
const API = 'http://localhost:3001';
const SHOTS = process.env.SHOTS_DIR;
const SECRET = '機密筆記：他在會議上很緊張';
const ok = async (res, label) => { expect(res.ok(), `${label}: ${res.status()} ${await res.text()}`).toBeTruthy(); return res.json(); };

for (const [label, size] of [['桌機', { width: 1280, height: 900 }], ['手機', { width: 375, height: 800 }]]) {
  test(`${label}：教練筆記與下次焦點`, async ({ browser }) => {
    const sfx = `${Date.now()}-${label === '桌機' ? 'd' : 'm'}`;
    const admin = await pwRequest.newContext({ baseURL: API });
    await ok(await admin.post('/api/auth/login', { data: { email: 'admin@e2e.test', password: 'E2eTest1234' } }), 'admin');
    const coach = await pwRequest.newContext({ baseURL: API });
    const reg = await ok(await coach.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name: '筆記教練', email: `e2e-notes-coach-${sfx}@example.com`, password: 'abcdef12' } }), 'coach');
    await ok(await admin.patch(`/api/admin/users/${reg.user.id}/role`, { data: { role: 'coach' } }), 'promote');
    await ok(await coach.post('/api/auth/login', { data: { email: `e2e-notes-coach-${sfx}@example.com`, password: 'abcdef12' } }), 'login');
    const groupName = `筆記班 ${sfx}`;
    const { group } = await ok(await coach.post('/api/coach/groups', { data: { name: groupName, assessmentId: 'ai-competency' } }), 'group');
    const { group: g } = await ok(await coach.post(`/api/coach/groups/${group.id}/join-code`), 'code');
    const mkLearner = async (n) => {
      const s = await pwRequest.newContext({ baseURL: API });
      const r = await ok(await s.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name: `筆記學員${n}`, email: `e2e-notes-${n}-${sfx}@example.com`, password: 'abcdef12', joinCode: g.joinCode } }), `learner ${n}`);
      return { ctx: s, id: r.user.id };
    };
    const A = await mkLearner('甲');
    const B = await mkLearner('乙');
    const { session } = await ok(await coach.post(`/api/coach/groups/${group.id}/sessions`, { data: { type: 'one-on-one', title: '第一次一對一', sessionDate: '2027-03-01T04:00:00.000Z', participantIds: [A.id] } }), 'session');

    const ctx = await browser.newContext({ storageState: await coach.storageState(), viewport: size });
    const page = await ctx.newPage();
    await page.goto('/coach');
    await expect(page.getByRole('heading', { name: groupName })).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: '會談', exact: true }).click();
    await expect(page.getByRole('heading', { name: '第一次一對一' })).toBeVisible({ timeout: 15000 });

    // 寫筆記與下次焦點
    await page.getByText('教練筆記與下次焦點').first().click();
    await page.getByLabel('教練筆記').fill(SECRET);
    await page.getByLabel('下次焦點').fill('練習在會議上先聽完再回應');
    await expect(page.getByText('有尚未儲存的變更')).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/c3-notes-${label}.png` });
    await page.getByRole('button', { name: '儲存筆記' }).click();
    await expect(page.getByText('有尚未儲存的變更')).toHaveCount(0, { timeout: 10000 });

    // 重新整理後還在
    await page.reload();
    await page.getByRole('button', { name: '會談', exact: true }).click();
    await expect(page.getByLabel('教練筆記')).toHaveValue(SECRET, { timeout: 15000 });
    await expect(page.getByLabel('下次焦點')).toHaveValue('練習在會議上先聽完再回應');

    // 建立下一場一對一（甲）：自動帶入上次的下次焦點；改選乙就沒有
    await page.getByRole('button', { name: '建立會談' }).click();
    const form = page.getByRole('region', { name: '建立會談' });
    await form.getByRole('radio', { name: '一對一教練' }).check();
    await form.getByRole('radio', { name: '筆記學員甲' }).check();
    await expect(form.getByLabel(/本次焦點/)).toHaveValue('練習在會議上先聽完再回應');
    await expect(form.getByRole('note')).toContainText('學員填反思時看得到');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/c3-carry-${label}.png` });
    await form.getByRole('radio', { name: '筆記學員乙' }).check();
    await expect(form.getByLabel(/本次焦點/)).toHaveValue('');
    await form.getByRole('radio', { name: '筆記學員甲' }).check();
    await form.getByLabel('主題').fill('第二次一對一');
    await form.getByRole('button', { name: '建立會談' }).click();
    await expect(page.getByRole('heading', { name: '第二次一對一' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('焦點：練習在會議上先聽完再回應')).toBeVisible();

    // 學員甲：API 與畫面都沒有筆記
    const mine = await ok(await A.ctx.get('/api/reflections'), 'learner reflections');
    expect(JSON.stringify(mine)).not.toContain(SECRET);
    expect(JSON.stringify(mine)).not.toMatch(/coachNotes|nextFocus/);
    expect(JSON.stringify(mine)).toContain('第一次一對一');
    const lctx = await browser.newContext({ storageState: await A.ctx.storageState(), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const lp = await lctx.newPage();
    await lp.goto('/learning');
    await acceptConsentIfAsked(lp);
    await expect(lp.getByText('第一次一對一').first()).toBeVisible({ timeout: 20000 });
    expect(await lp.locator('body').innerText()).not.toContain(SECRET);
    await lctx.close();

    // 另一位學員乙也一樣；學員直接改別人的會談筆記被擋
    const forB = await ok(await B.ctx.get('/api/reflections'), 'B reflections');
    expect(JSON.stringify(forB)).not.toContain(SECRET);
    expect((await A.ctx.patch(`/api/coach/sessions/${session.id}`, { data: { coachNotes: '學員偷改' } })).status()).toBe(403);

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '不橫向捲動').toBeTruthy();
    await ctx.close();
  });
}
