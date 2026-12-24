/* global process */
import { test, expect } from '@playwright/test';
import { seedClass, submitSelf, openAs, noOverflow, shot, ok, SIZES, API } from './seed.js';

const pw = 'abcdef12';
for (const size of SIZES) {
  test(`主管角色 ${size.w}px：指派、註冊、保密聲明、分享與撤回`, async ({ browser }) => {
    test.setTimeout(150000);
    const { sfx, coach, group, learners: [amy] } = await seedClass(`mgr${size.w}`, ['林學員']);
    await submitSelf(amy, 'ai-competency', (d) => 2 + (d % 4)); await submitSelf(amy, 'disc', (d) => 2 + d);
    const email = `e2e-${sfx}-boss@example.com`;

    // 教練：貼名單、檢查、匯入
    const cp = await openAs(browser, coach, size);
    await cp.goto('/coach');
    const settings = cp.getByRole('tab', { name: /成員與設定|設定/ }).or(cp.getByRole('button', { name: /成員與設定/ })).first();
    await settings.click();
    const panel = cp.getByRole('region', { name: '直屬主管' });
    await panel.getByLabel('匯入名單').fill(`林學員, ${amy.email}, 王主管, ${email}\n不存在, no@example.com, 王主管, ${email}`);
    await panel.getByRole('button', { name: '檢查名單' }).click();
    await expect(panel.getByText(/還沒加入這個班級/)).toBeVisible();
    await panel.getByRole('button', { name: '匯入 1 筆' }).click();
    await expect(panel.getByText(/等主管接受邀請/)).toBeVisible();
    await noOverflow(cp, '教練設定'); await shot(panel, `s3-coach-${size.w}`);
    const { invites } = await ok(await coach.ctx.get(`/api/coach/groups/${group.id}/managers`));

    // 主管：用連結註冊 → 聲明 → 我的團隊
    const context = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.mobile, hasTouch: size.mobile });
    const page = await context.newPage();
    await page.goto(new URL(invites[0].link).search);
    await expect(page.getByText('邀請您以主管身分加入')).toBeVisible(); await shot(page, `s3-login-${size.w}`);
    const r = await context.request.post(`${API}/api/auth/register`, { data: { name: '王主管', email: 'x@example.com', password: pw, acceptPolicy: true, company: '測試', title: '經理', managerInvite: new URL(invites[0].link).searchParams.get('manager') } });
    expect((await ok(r)).user.email).toBe(email);
    await page.reload();
    const go = page.getByRole('button', { name: '同意並開始' }); await expect(go).toBeDisabled(); await shot(page, `s3-pledge-${size.w}`);
    await page.getByRole('checkbox').check(); await go.click();
    await expect(page.getByRole('heading', { name: '我的團隊' })).toBeVisible(); await noOverflow(page, '我的團隊'); await shot(page, `s3-team-${size.w}`);
    if (!size.mobile) await expect(page.getByRole('navigation', { name: '側邊導覽' }).getByRole('button', { name: /我的團隊/ })).toBeVisible();
    await page.getByRole('link', { name: /林學員/ }).click();
    await expect(page.getByText(/沒有分享的評測/)).toBeVisible();

    // 學員：勾選分享
    const lp = await openAs(browser, amy, size);
    await lp.goto('/profile');
    const card = lp.getByRole('region', { name: '主管可以看到什麼' });
    for (const n of [/DISC/, /AI/]) { const c = card.getByRole('checkbox', { name: n }).first(); await expect(c).not.toBeChecked(); await c.click(); await expect(c).toBeChecked(); }
    await noOverflow(lp, '個人設定'); await shot(card, `s3-share-${size.w}`);
    await page.reload();
    await expect(page.getByText('相對較高')).toBeVisible(); await expect(page.getByText(/不作為人事決定/)).toBeVisible();
    await noOverflow(page, '成員頁'); if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/s3-member-${size.w}.png`, fullPage: true });

    // 撤回立即消失
    const ai = card.getByRole('checkbox', { name: /AI/ }).first(); await ai.click(); await expect(ai).not.toBeChecked();
    await page.reload(); await expect(page.getByText(/沒有分享的評測/)).toBeVisible(); await expect(page.getByText('相對較高')).toHaveCount(0);
  });
}
