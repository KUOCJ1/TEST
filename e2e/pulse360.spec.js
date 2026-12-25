import { test, expect, request as pwRequest } from '@playwright/test';
import { buildResult } from '../src/survey/utils/scoring.js';
import { getAssessment } from '../src/survey/data/assessments/index.js';
import '../src/test/fixtures/sample-banks.js'; // 註冊假題庫（下架題庫的題目不在 repo）
import { acceptConsentIfAsked } from './helpers.js';

// 追蹤 360°（Sprint 51）：學員發起（預設帶入上一輪評分者）→ 評分者從信件連結填答 → 全部回覆後學員與教練看到彙總。
// E2E 的後端把 PULSE_INTERVAL_DAYS 設成 0（見 playwright.config.js），不必等 30 天。

const API = 'http://localhost:3001';
const l9d = getAssessment('leadership-9d');
const resultOf = (v) => buildResult(Object.fromEntries(l9d.ALL_QUESTIONS.map((q) => [q.id, q.reversed ? 6 - v : v])), l9d);
const ok = async (res, label) => { expect(res.ok(), `${label}: ${res.status()} ${await res.text()}`).toBeTruthy(); return res.json(); };

test('追蹤 360°：發起 → 評分者填答 → 學員與教練看到結果', async ({ browser }) => {
  const sfx = Date.now();
  const admin = await pwRequest.newContext({ baseURL: API });
  await ok(await admin.post('/api/auth/login', { data: { email: 'admin@e2e.test', password: 'E2eTest1234' } }), 'admin');
  const coach = await pwRequest.newContext({ baseURL: API });
  const creg = await ok(await coach.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name: '追蹤教練', email: `e2e-pulse-coach-${sfx}@example.com`, password: 'abcdef12' } }), 'coach');
  await ok(await admin.patch(`/api/admin/users/${creg.user.id}/role`, { data: { role: 'coach' } }), 'promote');
  await ok(await coach.post('/api/auth/login', { data: { email: `e2e-pulse-coach-${sfx}@example.com`, password: 'abcdef12' } }), 'coach login');
  const { group } = await ok(await coach.post('/api/coach/groups', { data: { name: `追蹤班 ${sfx}`, assessmentId: 'leadership-9d' } }), 'group');
  const { group: g } = await ok(await coach.post(`/api/coach/groups/${group.id}/join-code`), 'code');

  const join = async (name, key) => {
    const ctx = await pwRequest.newContext({ baseURL: API });
    const r = await ok(await ctx.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name, email: `e2e-pulse-${key}-${sfx}@example.com`, password: 'abcdef12', joinCode: g.joinCode } }), name);
    return { ctx, id: r.user.id, name };
  };
  const learner = await join('追蹤學員', 'l');
  const raters = [await join('評分甲', 'a'), await join('評分乙', 'b'), await join('評分丙', 'c')];
  await ok(await learner.ctx.post('/api/submissions', { data: { assessmentId: 'leadership-9d', phase: 'pre', result: resultOf(4), answers: {} } }), 'self');
  for (const r of raters) {
    await ok(await r.ctx.post('/api/submissions', { data: { assessmentId: 'leadership-9d', rateeId: learner.id, raterType: 'peer', result: resultOf(3), answers: {} } }), `rate ${r.name}`);
  }

  // 學員：360° 頁發起追蹤（預設勾選上一輪的 3 位）
  const lctx = await browser.newContext({ storageState: await learner.ctx.storageState(), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const lp = await lctx.newPage();
  await lp.goto('/360');
  await acceptConsentIfAsked(lp);
  const section = lp.getByRole('region', { name: '追蹤 360°' });
  await section.getByRole('button', { name: '發起追蹤 360°' }).click();
  await section.getByRole('button', { name: '寄出邀請（3 位）' }).click();
  await expect(section).toContainText('已回覆 0／3 位');
  const overflow = await lp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const { pulses } = await ok(await learner.ctx.get('/api/pulse360/me?assessmentId=leadership-9d'), 'me');
  const pulse = pulses[0];

  // 評分者甲：從信件連結進來，表單自動打開
  const rctx = await browser.newContext({ storageState: await raters[0].ctx.storageState(), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const rp = await rctx.newPage();
  await rp.goto(`/?pulse=${pulse.id}`);
  await acceptConsentIfAsked(rp);
  const todo = rp.getByRole('region', { name: '等你回覆的追蹤評分' });
  await expect(todo).toContainText('追蹤學員', { timeout: 20000 });
  for (const fs of await todo.getByRole('group').all()) {
    const four = fs.locator('label', { hasText: /^4 / });
    if (await four.count()) await four.click();
  }
  await todo.getByText('有些進步').click();
  await todo.getByRole('button', { name: '送出追蹤評分' }).click();
  await expect(rp.getByRole('status')).toContainText('已送出對「追蹤學員」的追蹤評分');

  // 另外兩位用 API 回覆
  const answers = Object.fromEntries(l9d.DIMENSIONS.find((d) => d.id === pulse.dimensionId).questions.map((q) => [q.id, q.reversed ? 2 : 4]));
  for (const r of raters.slice(1)) await ok(await r.ctx.post(`/api/pulse360/${pulse.id}/responses`, { data: { answers, change: 'better' } }), `answer ${r.name}`);

  // 學員：全部回覆後看到結果
  await lp.reload();
  const card = lp.getByRole('region', { name: `追蹤 360：${pulse.dimensionName}` });
  await expect(card).toContainText('這次他評平均');
  // 甲在網頁上每題都選 4（含 2 題反向題 → 2 分）＝3.6；乙、丙依題意作答＝4 → 平均 3.87，上一輪 3.00
  await expect(card).toContainText('3.87');
  await expect(card).toContainText('↑ +0.87');

  // 教練：成員詳情看到同一份彙總
  const cctx = await browser.newContext({ storageState: await coach.storageState(), viewport: { width: 1280, height: 900 } });
  const cp = await cctx.newPage();
  await cp.goto('/');
  await acceptConsentIfAsked(cp);
  await cp.getByRole('button', { name: '教練後台', exact: true }).click();
  await expect(cp.getByRole('heading', { name: `追蹤班 ${sfx}` })).toBeVisible({ timeout: 20000 });
  await cp.getByRole('button', { name: '查看 追蹤學員 的報告' }).first().click();
  await expect(cp.getByRole('region', { name: '追蹤 360° 結果' })).toContainText('3.87');
});
