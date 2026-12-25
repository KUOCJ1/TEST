/* global process */
import { test, expect } from '@playwright/test';
import { adminCtx, noOverflow, ok, openAs, seedClass, SIZES } from './seed.js';
import { acceptConsentIfAsked } from './helpers.js';
import { getAssessment } from '../src/survey/data/assessments/index.js';
import { buildResult } from '../src/survey/utils/scoring.js';
import { itemsOf } from '../server/src/lib/companyMaturity.js';

const ID = 'ai-individual'; const cfg = getAssessment(ID); const CM = '/api/admin/company-maturity';
const full = async (page, name) => { if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true }); };
const submit = async (learner, i) => {
  const answers = { ...Object.fromEntries(cfg.ALL_QUESTIONS.map((q) => [q.id, q.reversed ? 4 : 2 + (i % 2)])), P1: '業務', P2: '每週 1–2 天', N1: ['行政文書與報告', '業務報價與開發'] };
  await ok(await learner.ctx.post('/api/submissions', { data: { answers, result: buildResult(answers, cfg), assessmentId: ID, raterType: 'self', phase: 'pre' } }), 'submit');
};

test.describe('個人 AI 應用力自評', () => {
  test.describe.configure({ mode: 'serial' });
  test.afterAll(async () => { const admin = await adminCtx(); await ok(await admin.patch(`/api/admin/assessments/${ID}`, { data: { enabled: false } })); });
  for (const size of SIZES) {
    test(`${size.w}px：作答、結果、班級報告門檻、公司與員工對照`, async ({ browser }) => {
      test.setTimeout(150000);
      const admin = await adminCtx(); await ok(await admin.patch(`/api/admin/assessments/${ID}`, { data: { enabled: true } }));
      const c = await seedClass(`全員施測${size.w}`, ['甲員工', '乙員工', '丙員工', '丁員工', '戊員工'], ID); const [me, ...rest] = c.learners;
      const p = await openAs(browser, me, size); await p.goto(`/survey/${ID}`); await acceptConsentIfAsked(p); await p.goto(`/survey/${ID}`);
      const groups = p.getByRole('radiogroup'); await expect(groups).toHaveCount(26); await noOverflow(p, '作答');
      for (let i = 0; i < 24; i += 1) await groups.nth(i).locator('label, [role="radio"]').nth(i % 5).click();
      await p.getByRole('button', { name: /送出/ }).last().click(); await expect(p.getByText(/還有 3 題尚未作答/)).toBeVisible();
      const bg = p.getByRole('region', { name: '基本資料與需求' }); await bg.getByText('業務', { exact: true }).click(); await bg.getByText('幾乎每天').click(); await bg.getByText('行銷內容').click(); await noOverflow(p, '基本資料'); await full(p, `ai-form-${size.w}`);
      await p.getByRole('button', { name: /送出/ }).last().click();
      await expect(p.getByRole('region', { name: '最需要補的兩個構面' })).toBeVisible(); await expect(p.getByText(/公司看不到您個人的答案/)).toBeVisible(); await noOverflow(p, '結果'); await full(p, `ai-result-${size.w}`);

      for (const [i, l] of rest.slice(0, 3).entries()) await submit(l, i);
      const project = (await ok(await admin.post('/api/coach/projects', { data: { name: `示範專案${size.w}` } }))).project; await ok(await admin.put(`/api/coach/projects/${project.id}/groups/${c.group.id}`));
      const cp = await openAs(browser, c.coach, size); await cp.goto('/coach'); await acceptConsentIfAsked(cp);
      const open = async () => { await cp.goto('/coach'); await expect(cp.getByRole('heading', { name: c.group.name })).toBeVisible(); await cp.getByRole('button', { name: /產出班級專業分析報告|班級報告/ }).first().click(); };
      await open(); const portal = cp.locator('#report-portal'); await expect(portal).toContainText('完成人數少於 5 位'); await expect(portal).not.toContainText('甲員工');

      const ap = await openAs(browser, { ctx: admin }, size); const compare = async () => { await ap.goto('/admin?tab=companyMaturity'); await acceptConsentIfAsked(ap); await ap.goto('/admin?tab=companyMaturity'); await ap.getByLabel(/測試資料/).check(); await ap.getByRole('tab', { name: '公司與員工對照' }).click(); await ap.getByLabel('客戶專案').selectOption(project.id); };
      await compare(); const art = ap.getByRole('article', { name: '公司與員工對照報告' }); await expect(art).toContainText('員工完成人數少於 5 位');

      await submit(rest[3], 3); await open(); await expect(portal).toContainText('方向與共識'); await expect(portal).toContainText('資料安全'); await expect(portal).not.toContainText('甲員工'); await noOverflow(cp, '班級報告');
      if (process.env.SHOTS_DIR) await cp.screenshot({ path: `${process.env.SHOTS_DIR}/ai-group-${size.w}.png` });

      // 高層完整版作答：由示範學員送出，再由管理員指派到專案
      const items = itemsOf('full'); const boss = c.learners[1].ctx;
      const draft = { version: 'full', g1: '部分部門或流程有在用', p1: '11–30', p2: '製造', answers: Object.fromEntries(items.map((q) => [q.id, q.reverse ? 2 : 4])), n: { n1: ['財務會計與報表', '業務報價與開發'], n2: ['省時間少加班'], n3: ['資安與機密外洩'], n4a: '3 個月', n4b: '未編列', n5: '示範', n6: true }, sx: null };
      await ok(await boss.put('/api/company-maturity/draft', { data: draft })); await ok(await boss.post('/api/company-maturity/submit', { data: { version: 'full' } }), 'company');
      const { responses } = await ok(await admin.get(`${CM}/responses?includeTest=1`)); await ok(await admin.put(`${CM}/responses/${responses[0].id}/project`, { data: { projectId: project.id } }));
      await compare(); await expect(art).toContainText('兩份題目不同，對照是方向參考'); await expect(art).toContainText('高層看法明顯較樂觀'); await noOverflow(ap, '對照'); await full(ap, `ai-compare-${size.w}`);
      await ap.getByRole('button', { name: '列印預覽' }).click(); const pv = ap.locator('#report-portal'); await expect(pv).toContainText('高層看法與員工實況'); await full(ap, `ai-preview-${size.w}`); await pv.getByRole('button', { name: '關閉' }).click(); await ap.getByRole('tab', { name: '全部作答' }).click();
    });
  }
});
