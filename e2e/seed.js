/* global process */
// 用 API 種一個班：管理員、教練、學員（正式學員，直接在班上），給新功能的走查共用。
import { expect, request as pwRequest } from '@playwright/test';
import { getAssessment } from '../src/survey/data/assessments/index.js';
import '../src/test/fixtures/sample-banks.js'; // 註冊假題庫（下架題庫的題目不在 repo）
import { buildResult } from '../src/survey/utils/scoring.js';

export const API = 'http://localhost:3001';
export const SHOTS = process.env.SHOTS_DIR || '';
export const SIZES = [{ w: 375, h: 812, mobile: true }, { w: 768, h: 1024, mobile: true }, { w: 1280, h: 900, mobile: false }];
export const ok = async (res, label = '') => { expect(res.ok(), `${label}: ${res.status()} ${await res.text()}`).toBeTruthy(); return res.status() === 204 ? null : res.json(); };

export async function account(name, email, extra = {}) {
  const ctx = await pwRequest.newContext({ baseURL: API });
  const r = await ok(await ctx.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name, email, password: 'abcdef12', ...extra } }), name);
  return { ctx, id: r.user.id, name, email };
}
export async function adminCtx() {
  const ctx = await pwRequest.newContext({ baseURL: API });
  await ok(await ctx.post('/api/auth/login', { data: { email: 'admin@e2e.test', password: 'E2eTest1234' } }), 'admin');
  return ctx;
}
export async function seedClass(tag, names = ['甲同學'], assessmentId = 'ai-competency') {
  const sfx = `${tag}-${Date.now()}-${Math.floor(Math.random() * 1e4)}`;
  const admin = await adminCtx();
  const coach = await account(`${tag}教練`, `e2e-${sfx}-coach@example.com`);
  await ok(await admin.patch(`/api/admin/users/${coach.id}/role`, { data: { role: 'coach' } }), 'promote');
  await ok(await coach.ctx.post('/api/auth/login', { data: { email: coach.email, password: 'abcdef12' } }), 'coach login');
  const { group } = await ok(await coach.ctx.post('/api/coach/groups', { data: { name: `${tag}班 ${sfx}`, assessmentId } }), 'group');
  const { group: g } = await ok(await coach.ctx.post(`/api/coach/groups/${group.id}/join-code`), 'code');
  const learners = [];
  for (const [i, n] of names.entries()) learners.push(await account(n, `e2e-${sfx}-${i}@example.com`, { joinCode: g.joinCode }));
  return { sfx, admin, coach, group, learners };
}
/** 以 API 送出一份自評；score 可以是數字或依題號決定的函式。 */
export async function submitSelf(learner, assessmentId = 'ai-competency', score = 3) {
  const config = getAssessment(assessmentId);
  const answers = Object.fromEntries(config.DIMENSIONS.flatMap((d, di) => d.questions.map((q) => [q.id, typeof score === 'function' ? score(di, q) : score])));
  return ok(await learner.ctx.post('/api/submissions', { data: { answers, result: buildResult(answers, config), assessmentId, raterType: 'self', phase: 'pre' } }), 'submit');
}
export async function openAs(browser, who, { w, h, mobile }) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, storageState: await who.ctx.storageState() });
  return context.newPage();
}
export async function noOverflow(page, label) {
  const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: document.documentElement.clientWidth }));
  expect(m.doc, `${label}：整頁水平溢出（${m.doc} > ${m.vw}）`).toBeLessThanOrEqual(m.vw);
}
export const shot = async (target, name) => { if (SHOTS) await target.screenshot({ path: `${SHOTS}/${name}.png` }); };
