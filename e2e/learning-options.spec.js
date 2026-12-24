import { test, expect } from '@playwright/test';
import { SIZES, noOverflow, ok, openAs, seedClass, shot, submitSelf } from './seed.js';

// S1：教練在班級設定勾選學習發展方式、放自備教材 → 學員結果頁跟著變；沒勾延伸閱讀就不查第二大腦。
for (const size of SIZES) {
  test(`學習發展方式（${size.w}px）`, async ({ browser }) => {
    const { coach, group, learners } = await seedClass(`學習${size.w}`);
    await submitSelf(learners[0], 'ai-competency', (di) => (di === 1 ? 2 : 4));

    const cp = await openAs(browser, coach, size);
    await cp.goto('/coach');
    await cp.getByRole('button', { name: '成員與設定', exact: true }).click({ timeout: 20000 });
    await cp.getByRole('button', { name: '評量設定', exact: true }).or(cp.getByRole('tab', { name: '評量設定', exact: true })).first().click();
    const card = cp.getByRole('region', { name: '學習發展方式' });
    for (const n of [/延伸閱讀/, /四週微練習/, /發展目標/]) { await card.getByRole('checkbox', { name: n }).click(); await expect(card.getByRole('checkbox', { name: n })).not.toBeChecked(); await expect(card.getByRole('checkbox', { name: n })).toBeEnabled(); }
    await card.getByRole('checkbox', { name: /教練自備教材/ }).click();
    await card.getByRole('button', { name: '新增教材' }).click();
    await card.getByLabel('第 1 筆標題').fill('提示詞練習講義');
    await card.getByLabel('第 1 筆連結').fill('https://example.com/handout');
    await card.getByLabel('第 1 筆說明').fill('先看第一章，再做最後一頁的練習');
    await card.getByRole('button', { name: '儲存教材' }).click();
    await expect(card.getByRole('button', { name: '儲存教材' })).toBeDisabled({ timeout: 10000 });
    await noOverflow(cp, '教練設定');
    await shot(card, `s1-coach-${size.w}`);

    const lp = await openAs(browser, learners[0], size);
    const calls = [];
    lp.on('request', (r) => { if (r.url().includes('/learning-resources?')) calls.push(r.url()); });
    await lp.goto('/analysis/ai-competency');
    await expect(lp.getByRole('link', { name: /提示詞練習講義/ })).toBeVisible({ timeout: 20000 });
    await expect(lp.getByRole('region', { name: '選一件事' })).toHaveCount(0);
    await expect(lp.getByRole('region', { name: '四週微練習' })).toHaveCount(0);
    expect(calls).toEqual([]);
    await noOverflow(lp, '學員結果頁');
    await shot(lp.getByRole('region', { name: '教練準備的教材' }), `s1-learner-${size.w}`);

    // 重新開放：選一件事回來
    await ok(await coach.ctx.put(`/api/coach/groups/${group.id}`, { data: { learningOptions: { goals: true, reading: true } } }), 'reopen');
    await lp.reload();
    await expect(lp.getByRole('region', { name: '選一件事' })).toBeVisible({ timeout: 20000 });
    await expect.poll(() => calls.length).toBeGreaterThan(0);
  });
}
