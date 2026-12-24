import { test, expect } from '@playwright/test';
import { seedClass, submitSelf, openAs, noOverflow, shot, ok, SIZES } from './seed.js';

// 一班多份問卷：教練附加 → 學員看到提示 → 總覽切換只看那一份。
for (const size of SIZES) {
  test(`一班多份問卷 ${size.w}px`, async ({ browser }) => {
    test.setTimeout(120000);
    const { coach, group, learners } = await seedClass(`extra${size.w}`, ['林學員', '陳學員']);
    const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    await ok(await coach.ctx.put(`/api/coach/groups/${group.id}`, { data: { startDate: day } }), 'start');

    const page = await openAs(browser, coach, size);
    await page.goto('/coach/assessment');
    const card = page.getByRole('region', { name: '附加問卷' });
    await expect(card).toBeVisible({ timeout: 20000 });
    await card.getByRole('checkbox', { name: /DISC/ }).click();
    await expect(card.getByRole('checkbox', { name: /DISC/ })).toBeChecked();
    await card.scrollIntoViewIfNeeded();
    await noOverflow(page, '附加問卷設定'); await shot(page, `extra-settings-${size.w}`);

    const lp = await openAs(browser, learners[0], size);
    await lp.goto('/home');
    const notice = lp.getByText(/請你做這份問卷，教練看得到這次的結果/);
    await expect(notice).toBeVisible({ timeout: 20000 });
    await notice.scrollIntoViewIfNeeded();
    await noOverflow(lp, '學員首頁'); await shot(lp, `extra-home-${size.w}`);
    await lp.goto('/survey/disc');
    await expect(lp.getByText(/送出後教練看得到這次的結果/)).toBeVisible();
    await shot(lp, `extra-survey-${size.w}`);

    await submitSelf(learners[0], 'disc');
    await page.goto('/coach');
    const pick = page.getByRole('group', { name: '看哪一份問卷' });
    await expect(pick).toBeVisible({ timeout: 20000 });
    await pick.getByRole('button', { name: /DISC/ }).click();
    const view = page.getByRole('region', { name: /DISC/ });
    await expect(view.getByText(/已完成\s*1／2 人/)).toBeVisible();
    await expect(view.getByText('尚未作答')).toHaveCount(1);
    await noOverflow(page, '附加問卷總覽'); await shot(page, `extra-view-${size.w}`);
    await view.getByRole('button', { name: '查看 林學員 的報告' }).click();
    await expect(page.getByRole('button', { name: /關閉|返回/ }).first()).toBeVisible();
  });
}
