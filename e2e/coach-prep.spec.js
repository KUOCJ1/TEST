import { test, expect } from '@playwright/test';
import { SIZES, noOverflow, openAs, seedClass, shot, submitSelf } from './seed.js';

// S2：教練備課助手。AI 回應用假資料（E2E 不打外部網路）；驗畫面、存成教練筆記、學員端看不到。
const DRAFT = {
  focus: [{ dimension: '提示溝通', advice: '每週挑一份例行文件，用同一個提示詞架構寫兩次，比較差異。' }, { dimension: '流程整合', advice: '先畫出一條每週重複的流程，找出一步交給 AI。' }],
  grow: [['G', '目標', 3], ['R', '現況', 4], ['O', '選項', 5], ['W', '行動', 3]].map(([step, name, minutes]) => ({ step, name, minutes, guide: `先請對方說明${name}，再一起確認一個具體例子。` })),
  questions: ['這週哪一件事最想做得更順？', '目前卡住的是哪一步？'], avoid: ['不要說「這很簡單」；改說「我們先試一小步」。'],
};
for (const size of SIZES) {
  test(`教練備課助手（${size.w}px）`, async ({ browser }) => {
    const { coach, group, learners } = await seedClass(`備課${size.w}`);
    await submitSelf(learners[0]);
    const page = await openAs(browser, coach, size);
    await page.route('**/api/coach/groups/*/prep', (r) => r.fulfill({ json: { draft: DRAFT } }));
    await page.goto('/coach');
    await page.getByRole('button', { name: /查看/ }).first().click({ timeout: 20000 });
    await page.getByRole('button', { name: /AI 備課助手/ }).click();
    await page.getByLabel(/本次主題/).fill('把 AI 用進每週報告');
    await page.getByRole('button', { name: '產生備課草稿' }).click();
    await expect(page.getByText('AI 草稿，請依現場判斷', { exact: true })).toBeVisible();
    await noOverflow(page, '備課助手');
    await page.getByLabel(/備課內容/).scrollIntoViewIfNeeded();
    await shot(page, `s2-prep-${size.w}`);
    await page.getByRole('button', { name: '安排新的一對一會談並帶入' }).click();
    await expect(page.getByText(/備課內容會一起存成/)).toBeVisible();
    await page.getByRole('button', { name: '建立會談', exact: true }).last().click();
    await expect.poll(async () => (await (await coach.ctx.get(`/api/coach/groups/${group.id}/sessions`)).json()).sessions[0]?.coachNotes ?? '').toContain('提示溝通');
    const mine = await (await learners[0].ctx.get('/api/reflections')).text();
    expect(mine).not.toContain('提示溝通');
  });
}
