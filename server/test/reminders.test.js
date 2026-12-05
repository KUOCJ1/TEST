import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { createReminderSender, senderFactory, groupReminderSummary, REMINDER_CAP_MS } from '../src/lib/reminders.js';
import { sendGroupDeadlineReminders, sendNoGoalNudges, sendRaterNudges, groupMoments } from '../src/lib/autoReminders.js';
import { sendFollowUpNudges } from '../src/lib/courseFollowUp.js';
import { verifyLineSignature } from '../src/lib/line.js';

const DAY = 86400000;
const NOW = Date.parse('2026-12-10T04:00:00Z');
const iso = (t) => new Date(t).toISOString();

function setup() {
  const db = createDb(':memory:');
  const mk = (id, extra = {}) => { const u = { id, name: id, email: `${id}@example.com`, role: 'user', ...extra }; db.data.users.push(u); return u; };
  return { db, mk };
}
const fakeMail = () => { const sent = []; const fn = async (m) => { sent.push(m); return { ok: true }; }; fn.sent = sent; return fn; };

describe('提醒中樞：每人每週最多 1 則', () => {
  test('同一人 7 天內第二則延後；7 天後可再寄；紀錄只有類型與時間', async () => {
    const { db, mk } = setup(); mk('a');
    const mail = fakeMail();
    const send = createReminderSender(db, { kind: 'x', now: NOW, send: mail, mailConfigured: true, lineConfigured: false });
    assert.equal((await send({ to: 'a@example.com', subject: 's', text: 't' })).ok, true);
    const second = await send({ to: 'a@example.com', subject: 's2', text: 't' });
    assert.equal(second.ok, false); assert.equal(second.deferred, true);
    assert.equal(mail.sent.length, 1);
    const later = createReminderSender(db, { kind: 'x', now: NOW + REMINDER_CAP_MS + 1, send: mail, mailConfigured: true, lineConfigured: false });
    assert.equal((await later({ to: 'a@example.com', subject: 's3', text: 't' })).ok, true);
    assert.deepEqual(Object.keys(db.data.reminderLog[0]).sort(), ['at', 'channel', 'id', 'kind', 'ref', 'userId']);
  });

  test('已綁定 LINE 且已設定 → 走 LINE，不寄信；對方封鎖（UNREACHABLE）→ 解除綁定並改寄 Email', async () => {
    const { db, mk } = setup(); const u = mk('a', { line: { userId: 'Uline1' } });
    const mail = fakeMail(); const pushed = [];
    const ok = createReminderSender(db, { kind: 'x', now: NOW, send: mail, pushImpl: async (to, text) => { pushed.push({ to, text }); return { ok: true }; }, mailConfigured: true, lineConfigured: true });
    assert.equal((await ok({ to: 'a@example.com', subject: '標題', text: '內文\n（不想再收到這類提醒？…）' })).channel, 'line');
    assert.equal(mail.sent.length, 0); assert.equal(pushed[0].to, 'Uline1'); assert.ok(!pushed[0].text.includes('不想再收到'));
    db.data.reminderLog = [];
    const blocked = createReminderSender(db, { kind: 'x', now: NOW, send: mail, pushImpl: async () => ({ ok: false, code: 'UNREACHABLE' }), mailConfigured: true, lineConfigured: true });
    assert.equal((await blocked({ to: 'a@example.com', subject: 's', text: 't' })).ok, true);
    assert.equal(mail.sent.length, 1); assert.equal(u.line, undefined);
  });

  test('申請刪除帳號的等待期間不寄', async () => {
    const { db, mk } = setup(); mk('a', { deletionScheduledFor: iso(NOW + DAY) });
    const res = await createReminderSender(db, { kind: 'x', now: NOW, send: fakeMail(), mailConfigured: true })({ to: 'a@example.com', subject: 's', text: 't' });
    assert.equal(res.ok, false); assert.equal(db.data.reminderLog?.length ?? 0, 0);
  });
});

describe('班級作答期限提醒', () => {
  const group = (extra = {}) => ({ id: 'g1', name: '示範班', assessmentId: 'ai-competency', memberIds: ['a', 'b', 'c', 'd'], startDate: iso(NOW - 3 * DAY), endDate: iso(NOW + 10 * DAY), autoRemind: true, ...extra });

  test('只提醒還沒作答的成員；已作答、關閉通知偏好、被排除的不寄；同節點不重複', async () => {
    const { db, mk } = setup();
    mk('a'); mk('b'); mk('c', { preferences: { notifyAssessment: false } }); mk('d');
    db.data.groups.push(group({ excludedUserIds: ['d'] }));
    db.data.submissions.push({ id: 's1', userId: 'b', groupId: 'g1', assessmentId: 'ai-competency', raterType: 'self', createdAt: iso(NOW - DAY) });
    const mail = fakeMail();
    const factory = senderFactory(db, { now: NOW, send: mail, mailConfigured: true, lineConfigured: false });
    const r1 = await sendGroupDeadlineReminders(db, { now: NOW, createSender: factory, configured: true });
    assert.equal(r1.sent, 1); assert.deepEqual(mail.sent.map((m) => m.to), ['a@example.com']);
    const r2 = await sendGroupDeadlineReminders(db, { now: NOW + 5 * DAY, createSender: senderFactory(db, { now: NOW + 5 * DAY, send: mail, mailConfigured: true }), configured: true });
    assert.equal(r2.sent, 0, '下一個節點（截止前 3 天）還沒到，且 a 已在本節點提醒過');
  });

  test('沒有 autoRemind（既有班級）或已過截止日就不寄', async () => {
    const { db, mk } = setup(); mk('a');
    db.data.groups.push(group({ autoRemind: undefined }), group({ id: 'g2', endDate: iso(NOW - DAY), autoRemind: true }));
    const mail = fakeMail();
    const r = await sendGroupDeadlineReminders(db, { now: NOW, createSender: senderFactory(db, { now: NOW, send: mail, mailConfigured: true }), configured: true });
    assert.equal(r.sent, 0); assert.equal(mail.sent.length, 0);
  });

  test('節點：開班第 2 天、截止前 3 天、截止前 1 天；教練只看到次數', async () => {
    const g = group();
    assert.deepEqual(groupMoments(g).map((m) => m.key), ['start+2', 'end-3', 'end-1']);
    const { db, mk } = setup(); mk('a'); db.data.groups.push(g);
    await sendGroupDeadlineReminders(db, { now: NOW, createSender: senderFactory(db, { now: NOW, send: fakeMail(), mailConfigured: true }), configured: true });
    const sum = groupReminderSummary(db, g);
    assert.deepEqual(sum, { enabled: true, sent: 1, lastAt: iso(NOW) });
  });
});

describe('做完沒設目標、360° 評分者、追蹤再提醒', () => {
  test('做完滿 3 天沒目標 → 提醒一次；有目標、試用帳號、太新的不寄', async () => {
    const { db, mk } = setup(); mk('a'); mk('b'); mk('t', { trial: true }); mk('n');
    for (const id of ['a', 'b', 't']) db.data.submissions.push({ id: `s-${id}`, userId: id, assessmentId: 'ai-competency', raterType: 'self', createdAt: iso(NOW - 4 * DAY) });
    db.data.submissions.push({ id: 's-n', userId: 'n', assessmentId: 'ai-competency', raterType: 'self', createdAt: iso(NOW - DAY) });
    db.data.goals.push({ id: 'g', userId: 'b', assessmentId: 'ai-competency', text: 'x', createdAt: iso(NOW) });
    const mail = fakeMail();
    const r = await sendNoGoalNudges(db, { now: NOW, createSender: senderFactory(db, { now: NOW, send: mail, mailConfigured: true }), configured: true });
    assert.equal(r.sent, 1); assert.equal(mail.sent[0].to, 'a@example.com');
  });

  test('360° 評分者：第 3 天提醒還沒評的人；已評、已撤回不寄；受評者不會收到任何提醒', async () => {
    const { db, mk } = setup(); mk('ratee'); mk('r1'); mk('r2'); mk('r3');
    db.data.groups.push({ id: 'g1', name: '班', memberIds: ['ratee', 'r1', 'r2', 'r3'], endDate: iso(NOW + 5 * DAY) });
    const inv = (id, raterUserId, extra = {}) => ({ id, groupId: 'g1', rateeId: 'ratee', raterUserId, raterType: 'peer', createdAt: iso(NOW - 4 * DAY), status: 'active', usedPhases: [], ...extra });
    db.data.raterInvites = [inv('i1', 'r1'), inv('i2', 'r2', { usedPhases: ['pre'] }), inv('i3', 'r3', { status: 'revoked' })];
    const mail = fakeMail();
    const r = await sendRaterNudges(db, { now: NOW, createSender: senderFactory(db, { now: NOW, send: mail, mailConfigured: true }), configured: true });
    assert.equal(r.sent, 1); assert.deepEqual(mail.sent.map((m) => m.to), ['r1@example.com']);
    assert.ok(!mail.sent.some((m) => m.to === 'ratee@example.com'));
  });

  test('課後追蹤信寄出滿 7 天還沒填 → 再提醒一次；已填、已撤回同意不寄', async () => {
    const { db, mk } = setup(); mk('a'); mk('b'); mk('c');
    const sub = (id, consent) => ({ id: `cs-${id}`, userId: id, createdAt: iso(NOW - 40 * DAY), result: { course: { followUpConsent: consent } } });
    db.data.submissions.push(sub('a', true), sub('b', true), sub('c', false));
    const rec = (id, extra = {}) => ({ id: `r-${id}`, userId: id, courseSubmissionId: `cs-${id}`, stage: 30, sentAt: iso(NOW - 8 * DAY), completedAt: null, ...extra });
    db.data.courseFollowUps = [rec('a'), rec('b', { completedAt: iso(NOW - DAY) }), rec('c')];
    const mail = fakeMail();
    const r = await sendFollowUpNudges(db, { now: NOW, send: createReminderSender(db, { kind: 'f', now: NOW, send: mail, mailConfigured: true }), configured: true });
    assert.equal(r.sent, 1); assert.equal(mail.sent[0].to, 'a@example.com');
    const again = await sendFollowUpNudges(db, { now: NOW + 2 * DAY, send: createReminderSender(db, { kind: 'f', now: NOW + 2 * DAY, send: mail, mailConfigured: true }), configured: true });
    assert.equal(again.sent, 0, '只提醒一次');
  });
});

describe('LINE 綁定', () => {
  const SECRET = 'line-secret'; 
  const sign = (body) => crypto.createHmac('sha256', SECRET).update(body).digest('base64');

  async function boot() {
    process.env.LINE_CHANNEL_ACCESS_TOKEN = 'tok'; process.env.LINE_CHANNEL_SECRET = SECRET;
    const db = createDb(':memory:');
    db.data.users.push({ id: 'u1', name: '學員', email: 'u@b.co', role: 'user', passwordHash: await hashPassword('abcdef12') });
    const agent = request.agent(createApp({ db, jwtSecret: 'test-secret-please-change' }));
    await agent.post('/api/auth/login').send({ email: 'u@b.co', password: 'abcdef12' });
    return { db, agent };
  }
  const cleanup = () => { delete process.env.LINE_CHANNEL_ACCESS_TOKEN; delete process.env.LINE_CHANNEL_SECRET; };

  test('簽章驗證：正確通過、錯誤或缺少都拒絕', () => {
    const body = Buffer.from('{"events":[]}');
    assert.equal(verifyLineSignature(body, sign(body), SECRET), true);
    assert.equal(verifyLineSignature(body, sign(Buffer.from('x')), SECRET), false);
    assert.equal(verifyLineSignature(body, '', SECRET), false);
    assert.equal(verifyLineSignature(null, 'x', SECRET), false);
  });

  test('未設定 LINE：狀態為停用、不能產生綁定碼、webhook 404', async () => {
    cleanup();
    const db = createDb(':memory:');
    db.data.users.push({ id: 'u1', name: '學員', email: 'u@b.co', role: 'user', passwordHash: await hashPassword('abcdef12') });
    const agent = request.agent(createApp({ db, jwtSecret: 'test-secret-please-change' }));
    await agent.post('/api/auth/login').send({ email: 'u@b.co', password: 'abcdef12' });
    assert.equal((await agent.get('/api/me/line')).body.enabled, false);
    assert.equal((await agent.post('/api/me/line/code')).status, 503);
    assert.equal((await request(createApp({ db, jwtSecret: 'x' })).post('/api/line/webhook').send({ events: [] })).status, 404);
  });

  test('產生綁定碼 → 傳給官方帳號（驗簽）→ 綁定；碼只能用一次；解除會刪除 userId', async () => {
    const { db, agent } = await boot();
    try {
      const { code } = (await agent.post('/api/me/line/code')).body;
      assert.match(code, /^[A-Z2-9]{8}$/);
      const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
      const body = JSON.stringify({ events: [{ type: 'message', replyToken: 'rt', source: { userId: 'Uabc' }, message: { type: 'text', text: ` ${code.toLowerCase()} ` } }] });
      const bad = await request(app).post('/api/line/webhook').set('Content-Type', 'application/json').set('x-line-signature', 'nope').send(body);
      assert.equal(bad.status, 401);
      assert.equal(db.data.users[0].line, undefined);
      const good = await request(app).post('/api/line/webhook').set('Content-Type', 'application/json').set('x-line-signature', sign(body)).send(body);
      assert.equal(good.status, 200);
      assert.equal(db.data.users[0].line.userId, 'Uabc');
      assert.equal(db.data.lineLinkCodes.length, 0, '一次性');
      assert.equal((await agent.get('/api/me/line')).body.linked, true);
      assert.equal((await agent.delete('/api/me/line')).status, 200);
      assert.equal(db.data.users[0].line, undefined);
    } finally { cleanup(); }
  });

  test('對方封鎖官方帳號（unfollow）→ 自動解除綁定', async () => {
    const { db } = await boot();
    try {
      db.data.users[0].line = { userId: 'Ugone' };
      const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
      const body = JSON.stringify({ events: [{ type: 'unfollow', source: { userId: 'Ugone' } }] });
      await request(app).post('/api/line/webhook').set('Content-Type', 'application/json').set('x-line-signature', sign(body)).send(body);
      assert.equal(db.data.users[0].line, undefined);
    } finally { cleanup(); }
  });
});
