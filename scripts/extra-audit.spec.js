import { test, expect, request as pwRequest } from '@playwright/test';
import fs from 'node:fs';
import * as compass from '../src/survey/data/assessments/leadership-compass.js';
import { acceptConsentIfAsked } from '../e2e/helpers.js';

// 預設停用的評測走查（羅盤、接班準備度）：作答畫面與結果畫面，手機 390 寬。
// 執行：npx playwright test -c playwright.mobile-audit.config.js scripts/extra-audit.spec.js
const API = 'http://localhost:3001';
const OUT = process.env.AUDIT_OUT || 'mobile-audit-out';
const ok = async (res, label) => { expect(res.ok(), `${label}: ${res.status()} ${await res.text()}`).toBeTruthy(); return res.json(); };

test('羅盤與接班評測走查', async ({ browser }) => {
  fs.mkdirSync(`${OUT}/shots`, { recursive: true });
  const sfx = Date.now();
  const admin = await pwRequest.newContext({ baseURL: API });
  await ok(await admin.post('/api/auth/login', { data: { email: 'admin@e2e.test', password: 'E2eTest1234' } }), 'admin');
  for (const id of ['leadership-compass', 'succession-intent']) await ok(await admin.patch(`/api/admin/assessments/${id}`, { data: { enabled: true } }), `enable ${id}`);
  const user = await pwRequest.newContext({ baseURL: API });
  const reg = await ok(await user.post('/api/auth/register', { data: { acceptPolicy: true, company: '示範公司', title: '專員', name: '羅盤學員', email: `extra-${sfx}@example.com`, password: 'abcdef12' } }), 'register');
  await ok(await admin.patch(`/api/admin/users/${reg.user.id}/trial`, { data: { trial: false } }), 'untrial');
  const view = compass.selectForm('short');
  const answers = Object.fromEntries(view.ALL_QUESTIONS.map((q) => [q.id, 4]));
  await ok(await user.post('/api/submissions', { data: { assessmentId: 'leadership-compass', phase: 'pre', answers, result: compass.SCORING.buildResult(answers, view, { rater: 'self' }) } }), 'submit compass');

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: await user.storageState() });
  const page = await ctx.newPage();
  const shot = async (n) => { await page.waitForTimeout(700); await page.screenshot({ path: `${OUT}/shots/${n}.jpg`, type: 'jpeg', quality: 70, fullPage: true }); };
  await page.goto('/home'); await acceptConsentIfAsked(page); await page.waitForLoadState('networkidle'); await shot('80-home-with-compass');
  await page.goto('/survey/succession-intent'); await page.waitForLoadState('networkidle'); await shot('81-succession-intro');
  await page.goto('/survey/leadership-compass'); await page.waitForLoadState('networkidle'); await shot('82-compass-intro');
  await page.goto('/analysis/leadership-compass'); await page.waitForLoadState('networkidle'); await shot('83-compass-analysis');
  await ctx.close();
});
