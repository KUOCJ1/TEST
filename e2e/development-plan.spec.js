/* global process */
import { test, expect } from '@playwright/test';
import { acceptConsentIfAsked } from './helpers.js';
import { adminCtx, seedClass, submitSelf, account, openAs, noOverflow, ok, SIZES } from './seed.js';

const full = async (page, name) => { if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true }); };
for (const size of SIZES) {
  test(`個人發展計畫 ${size.w}px：草擬、送出、退回、確認、執行、列印`, async ({ browser }) => {
    test.setTimeout(150000);
    const { sfx, coach, group, learners: [amy] } = await seedClass(`idp${size.w}`, ['林學員']);
    await submitSelf(amy, 'ai-competency', (d) => 2 + (d % 4));
    await ok(await amy.ctx.post('/api/goals', { data: { assessmentId: 'ai-competency', text: '每週用 AI 整理一次會議紀錄', actions: [{ text: '選一場例會試做' }] } }), 'goal');
    const boss = await account('王主管', `e2e-${sfx}-boss@example.com`);
    const r = await ok(await coach.ctx.post(`/api/coach/groups/${group.id}/managers`, { data: { rows: [{ learnerEmail: amy.email, managerName: '王主管', managerEmail: boss.email }] } }));
    await ok(await boss.ctx.post(`/api/team/invite/${new URL(r.invites[0].link).searchParams.get('manager')}/accept`, { data: { acceptPledge: true } }));

    const lp = await openAs(browser, amy, size);
    await lp.goto('/analysis'); const addLink = lp.getByRole('link', { name: /加入發展計畫/ }).first(); await expect(addLink).toBeVisible(); await noOverflow(lp, '結果頁'); await addLink.click(); await expect(lp.getByText('有尚未儲存的變更')).toBeVisible(); await noOverflow(lp, '帶入構面'); await full(lp, `s4-add-${size.w}`);
    await lp.goto('/learning'); await lp.getByRole('region', { name: '個人發展計畫' }).getByRole('link', { name: '開始擬計畫' }).click();
    await lp.getByRole('button', { name: '開始擬計畫' }).click();
    const editor = lp.getByRole('region', { name: '編輯發展計畫' });
    await editor.getByLabel('從我的發展目標帶入').selectOption({ index: 1 });
    await expect(editor.getByRole('textbox', { name: /^目標/ })).toHaveValue('每週用 AI 整理一次會議紀錄');
    await editor.getByRole('button', { name: '送出' }).click(); await expect(editor.getByRole('alert')).toContainText('成功指標');
    await editor.getByLabel('成功指標').fill('連續 8 週都有完成');
    await editor.getByLabel('完成日').fill(await editor.getByLabel('結束日').inputValue());
    await editor.getByLabel('需要的支持（選填）').fill('每週留 30 分鐘');
    await noOverflow(lp, '編輯計畫'); await full(lp, `s4-edit-${size.w}`);
    await editor.getByRole('button', { name: '送出' }).click();
    await expect(lp.getByRole('heading', { name: /等主管確認/ })).toBeVisible();

    const mp = await openAs(browser, boss, size);
    await mp.goto('/team'); await expect(mp.getByText('發展計畫等您確認')).toBeVisible();
    await mp.getByRole('link', { name: /林學員/ }).click(); await mp.getByRole('tab', { name: '發展計畫' }).click();
    await noOverflow(mp, '主管看計畫'); await full(mp, `s4-manager-${size.w}`);
    await mp.getByRole('button', { name: '退回並附上意見' }).click(); await mp.getByLabel(/您的意見/).fill('指標可以加上品質'); await mp.getByRole('button', { name: '退回給成員修改' }).click();
    await expect(mp.getByRole('heading', { name: /已退回/ })).toBeVisible();

    await lp.reload(); await expect(lp.getByText(/指標可以加上品質/)).toBeVisible();
    await lp.getByRole('button', { name: '修改計畫' }).click(); await editor.getByLabel('成功指標').fill('連續 8 週，主管評為可直接使用'); await editor.getByRole('button', { name: '送出' }).click();
    await expect(lp.getByRole('heading', { name: /等主管確認/ })).toBeVisible();
    // 主管畫面還是舊版：要求重新整理
    await mp.reload(); await mp.getByRole('tab', { name: '發展計畫' }).click(); await mp.getByRole('button', { name: '確認計畫' }).click(); await expect(mp.getByRole('heading', { name: /執行中/ })).toBeVisible();
    await mp.getByRole('tab', { name: '追蹤紀錄' }).click(); await expect(mp.getByText('換主管後，新主管看得到這些紀錄。')).toBeVisible(); await mp.getByLabel('寫一則追蹤紀錄').fill('第一週看到成果了'); await mp.getByRole('button', { name: '新增紀錄' }).click(); await expect(mp.getByText('第一週看到成果了')).toBeVisible();

    // 單一目標的評語：主管寫、學員回覆、主管看得到
    await mp.getByRole('tab', { name: '發展計畫' }).click(); await mp.getByRole('button', { name: '第 1 項寫評語' }).click(); await noOverflow(mp, '主管寫評語'); await full(mp, `goal-comment-write-${size.w}`);
    await mp.getByLabel('給這個目標的評語').fill('先挑一場例會試，做完我們一起看'); await mp.getByRole('button', { name: '送出', exact: true }).click();
    await expect(mp.getByRole('region', { name: '第 1 項的評語' })).toContainText('先挑一場例會試');
    await lp.reload(); const thread = lp.getByRole('region', { name: '第 1 項的評語' }); await expect(thread).toContainText('先挑一場例會試');
    await thread.getByRole('button', { name: '第 1 項回覆' }).click(); await thread.getByLabel('回覆主管').fill('好，下週二試'); await thread.getByRole('button', { name: '送出', exact: true }).click(); await expect(thread).toContainText('好，下週二試');
    await noOverflow(lp, '學員看評語'); await full(lp, `goal-comment-reply-${size.w}`);
    await mp.reload(); await mp.getByRole('tab', { name: '發展計畫' }).click(); await expect(mp.getByRole('region', { name: '第 1 項的評語' })).toContainText('好，下週二試');

    await mp.getByRole('button', { name: '提醒 林學員' }).click(); await mp.getByLabel(/想說的話/).fill('辛苦了'); await mp.getByRole('button', { name: '預覽' }).click();
    await expect(mp.getByLabel('提醒預覽')).toContainText('辛苦了'); await noOverflow(mp, '主管提醒'); await full(mp, `s5-remind-${size.w}`);

    // 教練：彙總與唯讀計畫；管理員：全部關係
    const cp = await openAs(browser, coach, size);
    await cp.goto('/coach'); await cp.getByRole('button', { name: '報到與名單', exact: true }).click();
    const panel = cp.getByRole('region', { name: '直屬主管' }); await expect(panel).toContainText('發展計畫已確認 1 位', { timeout: 15000 });
    await panel.getByRole('button', { name: '查看 林學員 的發展計畫' }).click(); await expect(panel).toContainText('連續 8 週'); await expect(panel).not.toContainText('第一週看到成果了'); await expect(panel).not.toContainText('先挑一場例會試');
    await noOverflow(cp, '教練主管面板'); if (process.env.SHOTS_DIR) await panel.screenshot({ path: `${process.env.SHOTS_DIR}/s5-coach-${size.w}.png` });
    const ap = await openAs(browser, { ctx: await adminCtx() }, size);
    await ap.goto('/admin?tab=groups'); await acceptConsentIfAsked(ap); await ap.goto('/admin?tab=groups'); const rel = ap.getByRole('region', { name: '主管關係' }); await rel.getByLabel('搜尋主管關係').fill(boss.email); await expect(rel.getByRole('listitem')).toHaveCount(1);
    await noOverflow(ap, '管理主管關係'); if (process.env.SHOTS_DIR) await rel.screenshot({ path: `${process.env.SHOTS_DIR}/s5-admin-${size.w}.png` });

    await lp.reload(); await expect(lp.getByText('第一週看到成果了')).toBeVisible();
    await lp.getByRole('checkbox', { name: '選一場例會試做' }).click(); await expect(lp.getByRole('checkbox', { name: '選一場例會試做' })).toBeChecked();
    await mp.goto('/team'); await expect(mp.getByRole('listitem').filter({ hasText: '林學員' })).toContainText('完成 1／1 個行動（100%）'); await noOverflow(mp, '團隊頁'); await full(mp, `s5-team-${size.w}`);
    await noOverflow(lp, '執行中'); await full(lp, `s4-run-${size.w}`);
    await lp.getByRole('button', { name: '列印' }).click(); await expect(lp.locator('#report-portal')).toContainText('成功指標'); await expect(lp.locator('#report-portal')).toContainText('先挑一場例會試'); if (process.env.SHOTS_DIR) await lp.screenshot({ path: `${process.env.SHOTS_DIR}/s4-print-${size.w}.png` });
    if (process.env.SHOTS_DIR && size.w === 1280) { const pdf = await lp.pdf({ preferCSSPageSize: true }); (await import('node:fs')).writeFileSync(`${process.env.SHOTS_DIR}/s4-plan.pdf`, pdf); }
    await lp.getByRole('button', { name: '關閉' }).click();
    await lp.getByRole('button', { name: /第 1 項標記完成/ }).click(); await lp.getByRole('button', { name: '整份計畫完成' }).click();
    await expect(lp.getByRole('region', { name: '過去的計畫' })).toBeVisible();
  });
}
