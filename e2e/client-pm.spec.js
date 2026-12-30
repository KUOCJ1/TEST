/* global process */
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, expect, request as pwRequest } from '@playwright/test';
import { startBackend } from './backend.js';
import { acceptConsentIfAsked } from './helpers.js';
import { noOverflow, ok, shot, SIZES } from './seed.js';

// 客戶窗口（docs/CLIENT_PM_ROLE.md）：教練邀請並開放 → 學員收到告知信與站內告知 → 窗口從信裡的連結註冊、同意聲明
// → 3 天緩衝內看不到 → 滿 3 天看得到名單、預覽、寄提醒 → 解除後立即看不到。
// 用第二個後端（有收信伺服器）；3 天緩衝用「停機、改資料庫裡的日期、重開」模擬。
const Database = createRequire(new URL('../server/package.json', import.meta.url))('better-sqlite3');
const pw = 'abcdef12';

for (const size of SIZES) {
  test(`客戶窗口 ${size.w}px：邀請、告知、聲明、進度、催辦、解除`, async ({ browser }) => {
    test.setTimeout(150000);
    const dir = mkdtempSync(path.join(tmpdir(), 'cpm-')); const DB_PATH = path.join(dir, 'db.json');
    let backend = await startBackend({ DB_PATH, CLIENT_PM_ENABLED: 'true' });
    try {
      const account = async (name, email, extra = {}) => { const ctx = await pwRequest.newContext({ baseURL: backend.url }); const r = await ok(await ctx.post('/api/auth/register', { data: { acceptPolicy: true, company: '測試公司', title: '學員', name, email, password: pw, ...extra } }), name); return { id: r.user.id, email }; };
      const login = async (email, password = pw) => { const ctx = await pwRequest.newContext({ baseURL: backend.url }); await ok(await ctx.post('/api/auth/login', { data: { email, password } }), email); return ctx; };
      const open = async (email) => {
        const context = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.mobile, hasTouch: size.mobile });
        await backend.use(context);
        if (email) await context.addCookies((await (await login(email)).storageState()).cookies);
        return context.newPage();
      };
      const admin = await login('admin@e2e.test', 'E2eTest1234');
      const coachUser = await account('示範教練', 'coach@example.com'); await ok(await admin.patch(`/api/admin/users/${coachUser.id}/role`, { data: { role: 'coach' } }));
      const coach = await login('coach@example.com');
      const { group } = await ok(await coach.post('/api/coach/groups', { data: { name: '主管數位應用能力培訓第一梯次', assessmentId: 'disc' } }));
      await ok(await coach.put(`/api/coach/groups/${group.id}`, { data: { startDate: '2026-01-01' } }));
      const { group: g } = await ok(await coach.post(`/api/coach/groups/${group.id}/join-code`));
      const names = ['林學員', '陳學員', '一位名字特別特別長的學員'];
      for (const [i, n] of names.entries()) await account(n, `learner${i}.with.a.long.address@example.com`, { joinCode: g.joinCode });
      const { project } = await ok(await coach.post('/api/coach/projects', { data: { name: '客戶甲人才發展專案', clientName: '客戶甲' } }));
      await ok(await coach.put(`/api/coach/projects/${project.id}/groups/${group.id}`));

      const cp = await open('coach@example.com'); await cp.goto('/coach/projects');
      const panel = cp.getByRole('region', { name: '客戶窗口' });
      await panel.getByRole('button', { name: '邀請客戶窗口' }).click();
      await panel.getByLabel('窗口姓名').fill('王窗口'); await panel.getByLabel('窗口 Email').fill('pm@example.com');
      await panel.getByRole('checkbox', { name: group.name }).check(); await panel.getByRole('checkbox', { name: /全班都屬於/ }).check();
      await noOverflow(cp, '邀請窗口'); await shot(panel, `cpm-coach-form-${size.w}`);
      await panel.getByRole('button', { name: '告知學員並開放' }).click();
      await expect(panel.getByText(/已告知學員/)).toBeVisible(); await noOverflow(cp, '窗口清單'); await shot(panel, `cpm-coach-list-${size.w}`);
      expect(backend.mails.filter((m) => m.text.includes('看得到你是否完成'))).toHaveLength(3);

      const lp = await open('learner0.with.a.long.address@example.com'); await lp.goto('/home');
      await expect(lp.getByRole('note', { name: '公司窗口看得到什麼' })).toContainText('王窗口'); await noOverflow(lp, '我的評量'); await shot(lp, `cpm-learner-home-${size.w}`);
      await lp.goto('/profile'); const card = lp.getByRole('region', { name: '公司窗口可以看到什麼' }); await expect(card).toBeVisible(); await noOverflow(lp, '個人設定'); await shot(card, `cpm-learner-card-${size.w}`);

      const link = backend.mails.find((m) => m.to === 'pm@example.com').text.match(/\?client=[A-Z0-9]+/)[0];
      const wp = await open(); await wp.goto(`/${link}`);
      await expect(wp.getByText('邀請您擔任客戶窗口')).toBeVisible(); await noOverflow(wp, '窗口註冊'); await shot(wp, `cpm-register-${size.w}`);
      await wp.context().request.post(`${backend.url}/api/auth/register`, { data: { name: '王窗口', email: 'x@example.com', password: pw, acceptPolicy: true, company: '客戶甲', title: '人資', clientInvite: link.split('=')[1] } });
      await wp.reload();
      const go = wp.getByRole('button', { name: '同意並開始' }); await expect(go).toBeDisabled(); await noOverflow(wp, '聲明'); await shot(wp, `cpm-pledge-${size.w}`);
      await wp.getByRole('checkbox').check(); await go.click();
      await expect(wp.getByRole('heading', { name: '專案進度' })).toBeVisible(); await expect(wp.getByText(/已經告知學員/)).toBeVisible();
      await expect(wp.getByText('林學員')).toHaveCount(0);

      // 過了 3 天
      await new Promise((r) => { setTimeout(r, 300); }); backend.stop();
      const sql = new Database(`${DB_PATH}.sqlite3`);
      for (const r of sql.prepare("SELECT rowid, json FROM records WHERE collection = 'clientPmGroups'").all()) sql.prepare('UPDATE records SET json = ? WHERE rowid = ?').run(JSON.stringify({ ...JSON.parse(r.json), visibleFrom: '2026-01-01T00:00:00.000Z' }), r.rowid);
      sql.close(); backend = await startBackend({ DB_PATH, CLIENT_PM_ENABLED: 'true' });

      const w2 = await open('pm@example.com'); await w2.goto('/home');
      if (size.mobile && size.w < 640) await w2.getByRole('navigation').getByRole('button', { name: /進度/ }).last().click(); else await w2.getByRole('navigation', { name: '側邊導覽' }).getByRole('button', { name: /進度/ }).click();
      await expect(w2.getByRole('heading', { name: '專案進度' })).toBeVisible();
      await w2.getByRole('button', { name: `查看 ${group.name} 的名單` }).click();
      await expect(w2.getByText('林學員', { exact: true })).toBeVisible(); await noOverflow(w2, '名單');
      if (process.env.SHOTS_DIR) await w2.screenshot({ path: `${process.env.SHOTS_DIR}/cpm-progress-${size.w}.png`, fullPage: true });
      await w2.getByRole('button', { name: '提醒 林學員' }).click();
      const pv = w2.getByRole('region', { name: '提醒信預覽' }); await expect(pv).toContainText('收件人 1 位'); await noOverflow(w2, '預覽'); await shot(pv, `cpm-preview-${size.w}`);
      expect(backend.mails).toHaveLength(0); await pv.getByRole('button', { name: '寄出 1 封' }).click();
      await expect(w2.getByText(/7 天內已提醒過/)).toBeVisible(); expect(backend.mails).toHaveLength(1); expect(backend.mails[0].to).toContain('learner0');
      await w2.emulateMedia({ colorScheme: 'dark' }); await w2.evaluate(() => document.documentElement.classList.add('dark'));
      if (process.env.SHOTS_DIR) await w2.screenshot({ path: `${process.env.SHOTS_DIR}/cpm-dark-${size.w}.png`, fullPage: true });

      const ap = await open(); await ap.context().addCookies((await (await login('admin@e2e.test', 'E2eTest1234')).storageState()).cookies); await ap.goto('/admin?tab=groups'); await acceptConsentIfAsked(ap); await ap.goto('/admin?tab=groups');
      const usage = ap.getByRole('region', { name: '客戶窗口使用情況' }); await expect(usage).toContainText('催辦 1 次'); await noOverflow(ap, '管理後台'); await shot(usage, `cpm-usage-${size.w}`);

      const cp2 = await open('coach@example.com'); await cp2.goto('/coach/projects');
      await cp2.getByRole('button', { name: '解除窗口 王窗口' }).click(); await cp2.getByRole('button', { name: '解除', exact: true }).last().click();
      await expect(cp2.getByRole('button', { name: '解除窗口 王窗口' })).toHaveCount(0);
      await w2.reload(); await expect(w2.getByText(/目前沒有開放給您的專案/)).toBeVisible();
    } finally { backend.stop(); rmSync(dir, { recursive: true, force: true }); }
  });
}
