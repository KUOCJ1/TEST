import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { sendMail } from '../src/lib/mailer.js';
import { recordMailFailure, scrubError, mailFailureSummary } from '../src/lib/mailLog.js';
import { readBackupStatus } from '../src/lib/backupStatus.js';
import { sweepStaleRecords } from '../src/lib/retention.js';

// D1：管理員工作台「今天要處理什麼」。只有管理員；測試資料不計入；備份與寄信狀態不含敏感內容。
const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();
const envBackup = { ...process.env };
afterEach(() => { for (const k of ['BACKUP_STATUS_FILE', 'DB_PATH', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'SMTP_PORT']) { if (envBackup[k] === undefined) delete process.env[k]; else process.env[k] = envBackup[k]; } });

async function setup() {
  delete process.env.RETIRED_ASSESSMENT_IDS;
  const db = createDb(':memory:');
  const pw = await hashPassword('abcdef12');
  const mk = (name, role, extra = {}) => ({ id: randomUUID(), name, email: `${name}@b.co`, role, passwordHash: pw, createdAt: iso(Date.now()), profile: { company: 'X', title: 'Y' }, ...extra });
  const admin = mk('admin', 'admin', { totp: { secret: 'x' } }); const admin2 = mk('admin2', 'admin'); const coach = mk('coach', 'coach'); const stu = mk('stu', 'user');
  db.data.users.push(admin, admin2, coach, stu);
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const login = async (u) => { const a = request.agent(app); await a.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }); return a; };
  return { db, app, admin, coach, stu, login };
}

describe('GET /api/admin/workbench', () => {
  test('只有管理員：教練與學員 403、未登入 401', async () => {
    const { coach, stu, app, login } = await setup();
    assert.equal((await (await login(coach)).get('/api/admin/workbench')).status, 403);
    assert.equal((await (await login(stu)).get('/api/admin/workbench')).status, 403);
    assert.equal((await request(app).get('/api/admin/workbench')).status, 401);
  });

  test('名單數字：新名單與今天到期；測試資料不計入', async () => {
    const { db, admin, login } = await setup();
    const lead = (id, company, email, over = {}) => ({ id, createdAt: iso(Date.now() - DAY), status: 'new', contact: { company, name: id, title: 't', size: 's', email, phone: '0912', industry: '' }, result: { score: 1, level: { name: 'x' }, dimensions: [] }, consent: { privacy: true, marketing: false }, ...over });
    db.data.campaignLeads = [lead('a', '甲科技', 'a@jia-tech.com'), lead('b', '乙科技', 'b@yi-tech.com'), lead('t', '測試公司', 'e2e@example.com', { isTest: true })];
    const ag = await login(admin);
    const keys = (await ag.get('/api/admin/funnel')).body.accounts.find((a) => a.company === '乙科技').keys;
    await ag.patch('/api/admin/funnel/accounts').send({ keys, nextContactAt: '2000-01-01' }).expect(200);
    const w = (await ag.get('/api/admin/workbench').expect(200)).body;
    assert.equal(w.funnel.total, 2, '測試資料不計入');
    assert.equal(w.funnel.newAccounts, 2);
    assert.equal(w.funnel.dueToday, 1);
    assert.deepEqual(w.funnel.due.map((d) => d.company), ['乙科技']);
  });

  test('可結案的班：截止日過 30 天且沒有待辦；管理員看得到全部教練的', async () => {
    const { db, coach, admin, login } = await setup();
    db.data.groups.push({ id: 'g1', name: '舊班', companyName: 'X 公司', assessmentId: 'ai-competency', coachId: coach.id, memberIds: [], startDate: iso(Date.now() - 90 * DAY), endDate: iso(Date.now() - 45 * DAY), createdAt: iso(Date.now() - 100 * DAY) });
    db.data.groups.push({ id: 'g2', name: '進行中', assessmentId: 'ai-competency', coachId: coach.id, memberIds: [], startDate: iso(Date.now() - 5 * DAY), endDate: iso(Date.now() + 30 * DAY), createdAt: iso(Date.now() - 10 * DAY) });
    const w = (await (await login(admin)).get('/api/admin/workbench').expect(200)).body;
    assert.equal(w.closableGroups.count, 1);
    assert.equal(w.closableGroups.groups[0].name, '舊班');
  });

  test('管理員帳號的兩步驟驗證狀態、停用的管理員不列；題庫啟用摘要；AI 狀態', async () => {
    const { db, admin, login } = await setup();
    db.data.users.push({ id: randomUUID(), name: 'oldadmin', email: 'old@b.co', role: 'admin', disabled: true });
    db.data.assessments = [{ id: 'a', enabled: true }, { id: 'b', enabled: false }, { id: 'c', enabled: false, retired: true }];
    const w = (await (await login(admin)).get('/api/admin/workbench').expect(200)).body;
    assert.deepEqual(w.admins.map((a) => [a.name, a.twoFactor]).sort(), [['admin', true], ['admin2', false]]);
    assert.ok(!JSON.stringify(w.admins).includes('secret') && !JSON.stringify(w.admins).includes('x"'), '不外洩驗證密鑰');
    assert.deepEqual(w.assessments, { total: 3, enabled: 1, retired: 1 });
    assert.ok('configured' in w.ai && 'lastFailure' in w.ai);
  });

  test('整份回應不含密鑰、密碼雜湊或 Email 內容', async () => {
    const { admin, login } = await setup();
    const text = JSON.stringify((await (await login(admin)).get('/api/admin/workbench').expect(200)).body);
    assert.ok(!/passwordHash|totp"|secret|@b\.co/.test(text));
  });
});

describe('寄信失敗紀錄', () => {
  test('scrubError：拿掉錯誤訊息裡的 Email、截短', () => {
    assert.equal(scrubError('550 rejected: someone@example.com mailbox full'), '550 rejected: （Email） mailbox full');
    assert.equal(scrubError('字'.repeat(500)).length, 200);
  });

  test('只記 SMTP 真的送出失敗；沒設定寄信、成功都不記；7 天內才算；不記收件人', async () => {
    const { db } = await setup();
    assert.equal(recordMailFailure(db, { ok: true }), false);
    assert.equal(recordMailFailure(db, { ok: false, code: 'CONFIG_ERROR' }), false);
    assert.equal(recordMailFailure(db, { ok: false, code: 'SEND_ERROR', error: 'boom to secret@x.com' }), true);
    const old = Date.now() - 10 * DAY;
    db.data.mailFailures.push({ at: iso(old), error: '很久以前' });
    const s = mailFailureSummary(db);
    assert.equal(s.last7d, 1);
    assert.equal(s.lastError, 'boom to （Email）');
    assert.ok(!JSON.stringify(db.data.mailFailures).includes('secret@x.com'));
  });

  test('真的寄信失敗（SMTP 連不上）：sendMail 的結果會被記到工作台；沒設定寄信時不記', async () => {
    const { db, admin, login } = await setup();
    assert.deepEqual(await sendMail({ to: 'a@b.co', subject: 's', text: 't' }), { ok: false, code: 'CONFIG_ERROR' });
    assert.equal((db.data.mailFailures ?? []).length, 0);
    process.env.SMTP_HOST = '127.0.0.1'; process.env.SMTP_PORT = '1'; process.env.SMTP_USER = 'u'; process.env.SMTP_PASS = 'p';
    const r = await sendMail({ to: 'victim@example.com', subject: '主旨', text: '內容' });
    assert.equal(r.code, 'SEND_ERROR');
    assert.equal(db.data.mailFailures.length, 1);
    assert.ok(!JSON.stringify(db.data.mailFailures).includes('victim@example.com'), '不記收件人');
    const w = (await (await login(admin)).get('/api/admin/workbench').expect(200)).body;
    assert.equal(w.mail.last7d, 1);
    assert.equal(w.mail.configured, true);
  });

  test('30 天前的失敗紀錄由定期清理刪除', async () => {
    const { db } = await setup();
    db.data.mailFailures = [{ at: iso(Date.now() - 40 * DAY), error: 'old' }, { at: iso(Date.now() - DAY), error: 'new' }];
    assert.equal(sweepStaleRecords(db).mailFailures, 1);
    assert.deepEqual(db.data.mailFailures.map((f) => f.error), ['new']);
  });
});

describe('備份狀態（備份腳本寫的 JSON）', () => {
  const tmpFile = (obj) => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bk-')), 'backup-status.json'); if (obj !== undefined) fs.writeFileSync(f, typeof obj === 'string' ? obj : JSON.stringify(obj)); return f; };
  test('正常：最近備份時間、距今小時、異地狀態；超過 26 小時算過期', () => {
    process.env.BACKUP_STATUS_FILE = tmpFile({ lastBackupAt: iso(Date.now() - 3 * 3600000), lastBackupFile: '/secret/path/db-1.sqlite3', localCount: 14, offsite: 'ok', offsiteAt: iso(Date.now() - 3 * 3600000) });
    const s = readBackupStatus();
    assert.equal(s.known, true); assert.equal(s.ageHours, 3); assert.equal(s.stale, false); assert.equal(s.offsite, 'ok'); assert.equal(s.localCount, 14);
    assert.equal(s.lastBackupFile, 'db-1.sqlite3', '只留檔名，不洩漏路徑');
    process.env.BACKUP_STATUS_FILE = tmpFile({ lastBackupAt: iso(Date.now() - 30 * 3600000), offsite: 'failed' });
    const old = readBackupStatus();
    assert.equal(old.stale, true); assert.equal(old.offsite, 'failed');
  });
  test('沒有檔案（新版剛部署、還沒跑過備份）或檔案壞掉：回 known=false，不誤報失敗', () => {
    process.env.BACKUP_STATUS_FILE = path.join(os.tmpdir(), 'no-such-dir', 'x.json');
    assert.deepEqual(readBackupStatus(), { known: false, reason: 'no_file' });
    process.env.BACKUP_STATUS_FILE = tmpFile('not json');
    assert.equal(readBackupStatus().known, false);
    process.env.BACKUP_STATUS_FILE = tmpFile({ lastBackupAt: 'nope' });
    assert.equal(readBackupStatus().reason, 'bad_file');
    delete process.env.BACKUP_STATUS_FILE; delete process.env.DB_PATH;
    assert.equal(readBackupStatus().known, false);
  });
  test('預設放在資料庫同一個資料夾（DB_PATH 旁邊的 backup-status.json）', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbdir-'));
    fs.writeFileSync(path.join(dir, 'backup-status.json'), JSON.stringify({ lastBackupAt: iso(Date.now()), offsite: 'not_configured' }));
    process.env.DB_PATH = path.join(dir, 'db.json');
    assert.equal(readBackupStatus().offsite, 'not_configured');
  });
  test('工作台端點帶出備份狀態', async () => {
    const { admin, login } = await setup();
    process.env.BACKUP_STATUS_FILE = tmpFile({ lastBackupAt: iso(Date.now() - 2 * 3600000), localCount: 5, offsite: 'ok' });
    const w = (await (await login(admin)).get('/api/admin/workbench').expect(200)).body;
    assert.equal(w.backup.known, true);
    assert.equal(w.backup.localCount, 5);
  });
});
