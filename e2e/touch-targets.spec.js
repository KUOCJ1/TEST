import { test, expect } from '@playwright/test';
import { seedClass, submitSelf, openAs, noOverflow, shot, ok, SIZES } from './seed.js';

// 手機觸控目標至少 44px；欄位字級至少 16px（iOS 會在聚焦時放大整頁）。全站量測用 npm run audit:mobile。
const small = (page) => page.evaluate(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4 && getComputedStyle(el).visibility !== 'hidden' && !(el.closest('details:not([open])') && !el.closest('summary')); };
  const name = (el) => (el.getAttribute('aria-label') || el.closest('label')?.innerText || el.innerText || el.tagName).trim().slice(0, 24);
  const boxes = [...document.querySelectorAll('button:not(.min-h-0), select, [role=tab], input[type=checkbox], input[type=radio]')].filter(vis).filter((el) => {
    const r = (el.matches('input') ? el.closest('label') ?? el : el).getBoundingClientRect();
    return Math.min(r.width, r.height) < 43.5;
  }).map((el) => `小於 44px：${name(el)}`);
  const fields = [...document.querySelectorAll('select, textarea, input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file])')].filter(vis)
    .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16).map((el) => `字級小於 16px：${name(el)}`);
  return [...boxes, ...fields];
});

test('手機：課後問卷、教練成員篩選與階段設定的可點範圍與欄位字級', async ({ browser }) => {
  const { coach, group, learners } = await seedClass('touch', ['甲同學', '乙同學', '丙同學']);
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  await ok(await coach.ctx.put(`/api/coach/groups/${group.id}`, { data: { startDate: day(-5), endDate: day(30), extraAssessmentIds: ['ai-course-post'] } }), 'group');
  await submitSelf(learners[0]);

  const lp = await openAs(browser, learners[0], SIZES[0]);
  await lp.goto('/survey/ai-course-post');
  await expect(lp.getByText('最可能阻礙我的是（可複選，可不選）')).toBeVisible({ timeout: 20000 });
  expect(await small(lp)).toEqual([]);
  await noOverflow(lp, '課後問卷'); await shot(lp, 'touch-post-survey');

  const cp = await openAs(browser, coach, SIZES[0]);
  await cp.goto('/coach');
  await expect(cp.getByRole('button', { name: '需要關注' })).toBeVisible({ timeout: 20000 });
  expect(await small(cp)).toEqual([]);
  await noOverflow(cp, '教練總覽'); await shot(cp, 'touch-coach');
});
