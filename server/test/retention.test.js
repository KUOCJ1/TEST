import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from '../src/db.js';
import { sweepStaleRecords, runInactiveAccounts, lastActivityAt } from '../src/lib/retention.js';
import { passwordProblem, validateRegistration } from '../src/auth.js';

const DAY = 86400000;
const NOW = Date.parse('2026-12-10T04:00:00Z');
const iso = (t) => new Date(t).toISOString();
const mk = (db, id, extra = {}) => { const u = { id, name: id, email: `${id}@example.com`, role: 'user', createdAt: iso(NOW - 800 * DAY), ...extra }; db.data.users.push(u); return u; };
const mail = () => { const sent = []; const fn = async (m) => { sent.push(m); return { ok: true }; }; fn.sent = sent; return fn; };

describe('過期紀錄清理', () => {
  test('只清已失效且超過保存天數的紀錄；有效的、較新的、保存期限內的留著', () => {
    const db = createDb(':memory:');
    db.data.memberInvites = [
      { id: 'm1', status: 'joined', createdAt: iso(NOW - 200 * DAY), expiresAt: iso(NOW - 186 * DAY) },
      { id: 'm2', status: 'invited', createdAt: iso(NOW - 2 * DAY), expiresAt: iso(NOW + 12 * DAY) },
      { id: 'm3', status: 'invited', createdAt: iso(NOW - 120 * DAY), expiresAt: iso(NOW - 106 * DAY) },
      { id: 'm4', status: 'revoked', createdAt: iso(NOW - 20 * DAY), expiresAt: iso(NOW - 6 * DAY) },
    ];
    db.data.raterInvites = [{ id: 'r1', status: 'revoked', revokedAt: iso(NOW - 100 * DAY) }, { id: 'r2', status: 'active', createdAt: iso(NOW - 300 * DAY) }];
    db.data.auditLog = [{ id: 'a1', ts: iso(NOW - 400 * DAY) }, { id: 'a2', ts: iso(NOW - 10 * DAY) }];
    db.data.learningResourceClicks = [{ id: 'c1', createdAt: iso(NOW - 400 * DAY) }, { id: 'c2', createdAt: iso(NOW - 5 * DAY) }];
    const u = mk(db, 'u', { emailVerifyTokenHash: 'x', emailVerifyExpires: NOW - 1, resetTokenHash: 'y', resetTokenExpires: NOW + 1000 });
    const removed = sweepStaleRecords(db, { now: NOW });
    assert.deepEqual(db.data.memberInvites.map((i) => i.id).sort(), ['m2', 'm4']);
    assert.deepEqual(db.data.raterInvites.map((i) => i.id), ['r2']);
    assert.deepEqual(db.data.auditLog.map((e) => e.id), ['a2']);
    assert.deepEqual(db.data.learningResourceClicks.map((c) => c.id), ['c2']);
    assert.equal(u.emailVerifyTokenHash, undefined); assert.equal(u.resetTokenHash, 'y');
    assert.equal(removed.expiredTokens, 1);
  });

  test('稽核保存天數設為 0＝永久保存', () => {
    const db = createDb(':memory:');
    db.data.auditLog = [{ id: 'a1', ts: iso(NOW - 4000 * DAY) }];
    sweepStaleRecords(db, { now: NOW, auditRetentionDays: 0 });
    assert.equal(db.data.auditLog.length, 1);
  });
});

describe('閒置帳號生命週期（預設關閉）', () => {
  const run = (db, opts) => runInactiveAccounts(db, { now: NOW, months: 24, configured: true, ...opts });

  test('沒設定月數＝完全不動', async () => {
    const db = createDb(':memory:'); mk(db, 'a'); const send = mail();
    const r = await runInactiveAccounts(db, { now: NOW, months: 0, configured: true, send });
    assert.deepEqual(r, { noticed: 0, scheduled: 0, cleared: 0 }); assert.equal(send.sent.length, 0);
  });

  test('閒置滿期 → 先寄通知；30 天後仍沒登入 → 進入 7 天刪除等待期；登入過就保留', async () => {
    const db = createDb(':memory:');
    const idle = mk(db, 'idle'); const back = mk(db, 'back'); const fresh = mk(db, 'fresh', { activeDays: [iso(NOW - 3 * DAY).slice(0, 10)] });
    const send = mail();
    const r1 = await run(db, { send });
    assert.equal(r1.noticed, 2); assert.deepEqual(send.sent.map((m) => m.to).sort(), ['back@example.com', 'idle@example.com']);
    assert.ok(idle.inactiveNoticeAt && !fresh.inactiveNoticeAt);
    // 20 天後 back 登入了
    back.activeDays = [iso(NOW + 20 * DAY).slice(0, 10)];
    const r2 = await runInactiveAccounts(db, { now: NOW + 31 * DAY, months: 24, configured: true, send });
    assert.equal(r2.scheduled, 1); assert.equal(r2.cleared, 1);
    assert.ok(idle.deletionScheduledFor); assert.equal(back.deletionScheduledFor, undefined); assert.equal(back.inactiveNoticeAt, undefined);
  });

  test('不會刪：教練／管理員、班級還沒結束的成員、沒有可寄信的占位 Email、寄信失敗', async () => {
    const db = createDb(':memory:');
    mk(db, 'coach', { role: 'coach' }); const inClass = mk(db, 'inclass'); mk(db, 'ph', { email: 'x@placeholder.invalid' }); const failing = mk(db, 'fail');
    db.data.groups.push({ id: 'g', name: '班', memberIds: ['inclass'], endDate: iso(NOW + 30 * DAY) });
    const send = async (m) => (m.to === 'fail@example.com' ? { ok: false } : { ok: true });
    const r = await run(db, { send });
    assert.equal(r.noticed, 0);
    assert.equal(inClass.inactiveNoticeAt, undefined); assert.equal(failing.inactiveNoticeAt, undefined);
  });

  test('沒設定寄信管道時不動（沒通知過就不能刪）', async () => {
    const db = createDb(':memory:'); mk(db, 'a');
    const r = await runInactiveAccounts(db, { now: NOW, months: 24, configured: false, send: mail() });
    assert.equal(r.noticed, 0);
  });

  test('最後活動取登入日、作答、註冊時間中最晚的', () => {
    const db = createDb(':memory:'); const u = mk(db, 'a', { activeDays: ['2026-01-01'] });
    db.data.submissions.push({ id: 's', userId: 'a', createdAt: iso(NOW - 5 * DAY) });
    assert.equal(lastActivityAt(db, u), NOW - 5 * DAY);
  });
});

describe('密碼強度', () => {
  test('擋常見弱密碼、單一字元、等於 Email 帳號部分；正常密碼通過', () => {
    assert.ok(passwordProblem('password123'));
    assert.ok(passwordProblem('aaaaaaaa'));
    assert.ok(passwordProblem('chenwei2024', 'chenwei2024@example.com'));
    assert.equal(passwordProblem('abcdef12', 'u@b.co'), null);
    assert.throws(() => validateRegistration({ name: 'a', email: 'a@b.co', password: '12345678' }), /常見/);
  });
});
