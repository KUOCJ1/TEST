import { test, expect } from '@playwright/test';
import { seedClass, submitSelf, openAs, ok, SIZES } from './seed.js';

// 「還有 N 位同事等你評分」與 360° 徽章：只看學員所屬班級的評量（含附加評量）支不支援 360°。
// 平台上另有啟用中的 DISC（支援 360°），不能因此叫不支援的班去評同學。
const NAMES = ['甲同學', '乙同學', '丙同學', '丁同學', '戊同學'];
const phone = SIZES[0];

async function openHome(browser, tag, assessmentId, extraAssessmentIds) {
  const { coach, group, learners } = await seedClass(tag, NAMES, assessmentId);
  const startDate = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  await ok(await coach.ctx.put(`/api/coach/groups/${group.id}`, { data: { startDate, ...(extraAssessmentIds && { extraAssessmentIds }) } }), 'group');
  await submitSelf(learners[0], assessmentId);
  const { assessments } = await ok(await learners[0].ctx.get('/api/assessments'), 'assessments');
  expect(assessments.map((a) => a.id)).toContain('disc');
  const page = await openAs(browser, learners[0], phone);
  // 徽章的資料全部回來才檢查，否則「沒有徽章」可能只是還沒算完。
  const loaded = page.waitForResponse((r) => r.url().endsWith('/api/pulse360/to-rate'), { timeout: 20000 });
  await page.goto('/home');
  await loaded;
  await expect(page.getByRole('heading', { name: '選擇評量' })).toBeVisible({ timeout: 20000 });
  await page.waitForLoadState('networkidle');
  return page;
}
const nav = (page) => page.getByRole('navigation', { name: '主要導覽' });

test('班級評量不支援 360°：首頁與徽章都不叫人評同事', async ({ browser }) => {
  const page = await openHome(browser, 'no360', 'ai-competency');
  await expect(page.getByText(/位同事等你評分/)).toHaveCount(0);
  await expect(nav(page).getByRole('button', { name: /360.*項待辦/ })).toHaveCount(0);
});

test('班級評量支援 360°：首頁與徽章都是 4 位', async ({ browser }) => {
  const page = await openHome(browser, 'has360', 'disc');
  await expect(page.getByRole('heading', { name: '還有 4 位同事等你評分' })).toBeVisible();
  await expect(nav(page).getByRole('button', { name: /360.*，4 項待辦/ })).toBeVisible();
});

test('主要評量不支援、附加評量支援 360°：照樣計入', async ({ browser }) => {
  const page = await openHome(browser, 'extra360', 'ai-competency', ['disc']);
  await expect(page.getByRole('heading', { name: '還有 4 位同事等你評分' })).toBeVisible();
  await expect(nav(page).getByRole('button', { name: /360.*，4 項待辦/ })).toBeVisible();
});
