/* global process */
import { test, expect, request as pwRequest } from '@playwright/test';
import { buildResult } from '../src/survey/utils/scoring.js';
import { getAssessment } from '../src/survey/data/assessments/index.js';
import '../src/test/fixtures/sample-banks.js'; // 註冊假題庫（下架題庫的題目不在 repo）
import { acceptConsentIfAsked } from './helpers.js';

// 360° 開放題（Sprint 46）：他評最後一段有兩題選填回饋；送出後依匿名門檻回給受評者。

const API = 'http://localhost:3001';
const l9d = getAssessment('leadership-9d');
const result = buildResult(Object.fromEntries(l9d.ALL_QUESTIONS.map((q) => [q.id, q.reversed ? 2 : 4])), l9d);
const ok = async (res, label) => { expect(res.ok(), `${label}: ${res.status()} ${await res.text()}`).toBeTruthy(); return res.json(); };

test('他評作答最後一段有開放題；3 位同儕的回饋標「同儕」，受評者看得到、看不到是誰寫的', async ({ browser }) => {
  const sfx = Date.now();
  const admin = await pwRequest.newContext({ baseURL: API });
  await ok(await admin.post('/api/auth/login', { data: { email: 'admin@e2e.test', password: 'E2eTest1234' } }), 'admin');
  const { group } = await ok(await admin.post('/api/coach/groups', { data: { name: `開放題班 ${sfx}`, assessmentId: 'leadership-9d' } }), 'group');
  const { group: g } = await ok(await admin.post(`/api/coach/groups/${group.id}/join-code`), 'join');
  const join = async (name) => {
    const ctx = await pwRequest.newContext({ baseURL: API });
    const r = await ok(await ctx.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name, email: `e2e-open-${name}-${sfx}@example.com`, password: 'abcdef12', joinCode: g.joinCode } }), `register ${name}`);
    return { ctx, id: r.user.id };
  };
  const ratee = await join('受評者');
  const peers = [await join('同儕甲'), await join('同儕乙'), await join('同儕丙')];

  // 畫面：同儕甲從「評測他人」進入，最後一段看到開放題
  const ctx = await browser.newContext({ storageState: await peers[0].ctx.storageState(), viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto('/rater-setup/leadership-9d');
  await acceptConsentIfAsked(page);
  await page.getByRole('button', { name: /受評者/ }).click({ timeout: 20000 });
  await page.getByRole('button', { name: /同儕評/ }).click();
  await page.getByRole('button', { name: '開始評測' }).click();
  // M02：開始評分前就寫明誰看得到；三種寬度都不溢出
  await expect(page.getByRole('note').filter({ hasText: '本班教練與平台管理員看得到你的姓名與你給的分數' })).toBeVisible();
  for (const [w, h] of [[375, 812], [768, 1024], [1280, 900]]) {
    await page.setViewportSize({ width: w, height: h });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${w}px 橫向溢出`).toBeLessThanOrEqual(1);
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/m02-${w}.png` });
  }
  for (let i = 0; i < l9d.DIMENSIONS.length - 1; i += 1) await page.getByRole('button', { name: /^下一段/ }).click();
  await expect(page.getByText('具體回饋（選填）')).toBeVisible();
  await expect(page.getByLabel(/「受評者」做得好、希望繼續的一件事/)).toBeVisible();
  // 評分者看不到自己的落點：按鈕與頁尾文字不能是自評版
  await expect(page.getByRole('button', { name: '送出評測', exact: true })).toBeVisible();
  await expect(page.getByText('立即查看落點分析')).toHaveCount(0);
  await expect(page.getByText('將以「同儕」身份送出')).toBeVisible();
  await expect(page.getByText('僅供自我檢視')).toHaveCount(0);
  await ctx.close();

  // 三位同儕送出（含開放題）
  for (const [i, p] of peers.entries()) {
    await ok(await p.ctx.post('/api/submissions', { data: { assessmentId: 'leadership-9d', rateeId: ratee.id, raterType: 'peer', result, answers: {}, openComments: { keep: `具體回饋${i}`, change: '' } } }), 'peer');
  }
  const res = await ok(await ratee.ctx.get(`/api/submissions/ratee/${ratee.id}/comments?assessmentId=leadership-9d`), 'comments');
  expect(res.comments.map((c) => c.text).sort()).toEqual(['具體回饋0', '具體回饋1', '具體回饋2']);
  expect(res.comments.every((c) => c.type === 'peer')).toBeTruthy();
  expect(JSON.stringify(res)).not.toMatch(/同儕[甲乙丙]/);
  for (const c of [admin, ratee.ctx, ...peers.map((p) => p.ctx)]) await c.dispose();
});
