/* global process */
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, expect, request as pwRequest } from '@playwright/test';
import { startBackend } from './backend.js';
import { noOverflow, ok, shot, SIZES, submitSelf } from './seed.js';

// 客戶窗口 M2、M3（docs/CLIENT_PM_ROLE.md 第 8、9 節）：教練授權管理名單 → 窗口新增、移出、恢復、指派主管
// → 截止後教練預覽並發布彙總報告 → 窗口看到、可列印，沒有任何姓名 → 撤回後看不到。
const Database = createRequire(new URL('../server/package.json', import.meta.url))('better-sqlite3');
const pw = 'abcdef12';
const env = { CLIENT_PM_ENABLED: 'true', CLIENT_PM_MANAGE_ENABLED: 'true', MANAGER_ROLE_ENABLED: 'true' };

for (const size of SIZES) {
  test(`客戶窗口名單與報告 ${size.w}px`, async ({ browser }) => {
    test.setTimeout(150000);
    const dir = mkdtempSync(path.join(tmpdir(), 'cpm2-')); const DB_PATH = path.join(dir, 'db.json');
    let backend = await startBackend({ DB_PATH, ...env });
    try {
      const ctxOf = () => pwRequest.newContext({ baseURL: backend.url });
      const login = async (email, password = pw) => { const ctx = await ctxOf(); await ok(await ctx.post('/api/auth/login', { data: { email, password } }), email); return ctx; };
      const account = async (name, email, extra = {}) => { const ctx = await ctxOf(); const r = await ok(await ctx.post('/api/auth/register', { data: { acceptPolicy: true, company: '測試公司', title: '學員', name, email, password: pw, ...extra } }), name); return { ctx, id: r.user.id }; };
      const open = async (email) => {
        const context = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.mobile, hasTouch: size.mobile });
        await backend.use(context); await context.addCookies((await (await login(email)).storageState()).cookies); return context.newPage();
      };
      /** 停機改資料庫再重開（日期用）。 */
      const patch = async (collection, change) => {
        await new Promise((r) => { setTimeout(r, 300); }); backend.stop();
        const sql = new Database(`${DB_PATH}.sqlite3`);
        for (const r of sql.prepare('SELECT rowid, json FROM records WHERE collection = ?').all(collection)) sql.prepare('UPDATE records SET json = ? WHERE rowid = ?').run(JSON.stringify({ ...JSON.parse(r.json), ...change }), r.rowid);
        sql.close(); backend = await startBackend({ DB_PATH, ...env });
      };
      const admin = await login('admin@e2e.test', 'E2eTest1234'); const coachUser = await account('示範教練', 'coach@example.com');
      await ok(await admin.patch(`/api/admin/users/${coachUser.id}/role`, { data: { role: 'coach' } }));
      let coach = await login('coach@example.com');
      const { group } = await ok(await coach.post('/api/coach/groups', { data: { name: '主管數位應用能力培訓第一梯次', assessmentId: 'ai-competency' } }));
      await ok(await coach.put(`/api/coach/groups/${group.id}`, { data: { startDate: '2026-01-01', groupComment: '全班投入度很高，建議把練習帶回日常會議。' } }));
      const { group: g } = await ok(await coach.post(`/api/coach/groups/${group.id}/join-code`));
      const names = ['林學員', '陳學員', '黃學員', '一位名字特別特別長的學員'];
      for (const [i, n] of names.entries()) { const a = await account(n, `learner${i}.with.a.long.address@example.com`, { joinCode: g.joinCode }); if (i < 3) await submitSelf(a, 'ai-competency', (d) => 2 + ((d + i) % 3)); }
      const { project } = await ok(await coach.post('/api/coach/projects', { data: { name: '客戶甲人才發展專案', clientName: '客戶甲' } })); await ok(await coach.put(`/api/coach/projects/${project.id}/groups/${group.id}`));

      const cp = await open('coach@example.com'); await cp.goto('/coach/projects'); const panel = cp.getByRole('region', { name: '客戶窗口' });
      await panel.getByRole('button', { name: '邀請客戶窗口' }).click(); await panel.getByLabel('窗口姓名').fill('王窗口'); await panel.getByLabel('窗口 Email').fill('pm@example.com');
      await panel.getByRole('checkbox', { name: group.name, exact: true }).check(); await panel.getByRole('checkbox', { name: /讓窗口管理/ }).check(); await panel.getByRole('checkbox', { name: /全班都屬於/ }).check();
      await noOverflow(cp, '授權表單'); await shot(panel, `cpm2-coach-form-${size.w}`); await panel.getByRole('button', { name: '告知學員並開放' }).click();
      await expect(panel.getByText(/可管理名單/)).toBeVisible(); await expect(panel.getByText(/施測還沒結束/)).toBeVisible();
      const code = backend.mails.find((m) => m.to === 'pm@example.com').text.match(/\?client=([A-Z0-9]+)/)[1];
      const pm = await account('王窗口', 'pm@example.com', { clientInvite: code, title: '人資' }); await ok(await pm.ctx.post(`/api/client-pm/invite/${code}/accept`, { data: { acceptPledge: true } }));
      await patch('clientPmGroups', { visibleFrom: '2026-01-01T00:00:00.000Z' });

      const w = await open('pm@example.com'); await w.goto('/client-progress'); await w.getByRole('button', { name: `查看 ${group.name} 的名單` }).click();
      await w.getByRole('button', { name: '新增學員' }).click(); await w.getByRole('textbox', { name: /貼上名單/ }).fill('新同仁,new.colleague@example.com\n寫錯的,abc'); await w.getByRole('button', { name: '預覽' }).click();
      await expect(w.getByRole('list', { name: '名單預覽' })).toContainText('Email 格式不正確'); await noOverflow(w, '新增學員'); await shot(w.getByRole('region', { name: '新增學員' }), `cpm2-add-${size.w}`);
      await w.getByRole('button', { name: '寄出 1 封邀請' }).click(); await expect(w.getByRole('list', { name: '學員名單' }).getByText('新同仁', { exact: true })).toBeVisible(); expect(backend.mails.at(-1).text).toContain('王窗口');
      await w.getByRole('button', { name: /設定 一位名字特別特別長的學員 的直屬主管/ }).click(); await w.getByLabel('主管姓名').fill('張主管'); await w.getByLabel('主管 Email').fill('boss.with.a.very.long.address@example.com');
      await noOverflow(w, '指派主管'); if (process.env.SHOTS_DIR) await w.screenshot({ path: `${process.env.SHOTS_DIR}/cpm2-roster-${size.w}.png`, fullPage: true });
      await w.getByRole('button', { name: '儲存' }).click(); await expect(w.getByText(/直屬主管：張主管（等主管接受邀請）/)).toBeVisible();
      await w.getByRole('button', { name: '移出 新同仁' }).click(); await w.getByRole('alertdialog').getByRole('button', { name: '移出' }).click(); await expect(w.getByText('新同仁', { exact: true })).toHaveCount(0);
      await w.getByRole('button', { name: /移出 一位/ }).click(); await w.getByRole('alertdialog').getByRole('button', { name: '移出' }).click();
      await expect(w.getByRole('button', { name: /恢復 一位/ })).toBeVisible(); await noOverflow(w, '已移出'); await w.getByRole('button', { name: /恢復 一位/ }).click(); await expect(w.getByRole('button', { name: /恢復 一位/ })).toHaveCount(0);

      // 截止後發布報告
      await patch('groups', { endDate: '2026-02-01' }); coach = await login('coach@example.com');
      const cp2 = await open('coach@example.com'); await cp2.goto('/coach/projects'); const rel = cp2.getByRole('region', { name: '給窗口的班級報告' });
      await rel.getByRole('button', { name: /^預覽/ }).click(); await expect(cp2.locator('#report-portal')).toContainText('預覽，尚未發布'); await cp2.getByRole('button', { name: '關閉報告' }).click();
      await rel.getByRole('button', { name: /^發布/ }).click(); await cp2.getByRole('alertdialog').getByRole('button', { name: '發布' }).click(); await expect(rel.getByText(/已發布/)).toBeVisible(); await noOverflow(cp2, '發布'); await shot(rel, `cpm2-release-${size.w}`);
      const w2 = await open('pm@example.com'); await w2.goto('/client-progress'); await noOverflow(w2, '有報告的進度頁'); await w2.getByRole('button', { name: `查看 ${group.name} 的彙總報告` }).click();
      const portal = w2.locator('#report-portal'); await expect(portal).toContainText('給管理者的一頁摘要'); await expect(portal).toContainText('3 / 4 人'); for (const n of names) await expect(portal).not.toContainText(n);
      await noOverflow(w2, '報告'); if (process.env.SHOTS_DIR) await w2.screenshot({ path: `${process.env.SHOTS_DIR}/cpm2-report-${size.w}.png` });
      if (!size.mobile && process.env.SHOTS_DIR) await w2.pdf({ path: `${process.env.SHOTS_DIR}/cpm2-report.pdf`, format: 'A4', printBackground: true });
      await rel.getByRole('button', { name: /^撤回/ }).click(); await cp2.getByRole('alertdialog').getByRole('button', { name: '撤回' }).click(); await expect(rel.getByText('尚未發布')).toBeVisible();
      await w2.reload(); await expect(w2.getByRole('button', { name: `查看 ${group.name} 的名單` })).toBeVisible(); await expect(w2.getByRole('button', { name: /彙總報告/ })).toHaveCount(0);
    } finally { backend.stop(); rmSync(dir, { recursive: true, force: true }); }
  });
}
