import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import nodemailer from 'nodemailer';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { sendGroupDeadlineReminders, stageMoments } from '../src/lib/autoReminders.js';
import { senderFactory, groupReminderSummary, stageReminderCounts } from '../src/lib/reminders.js';

// T5：自動提醒綁在每個階段的截止日（前 3 天、前 1 天、逾期第 2 天各一次）；手動提醒在班級截止後仍可寄給還開放的階段。
const DAY = 86400000;
const NOW = Date.parse('2027-06-20T04:00:00Z'); // 台灣 6/20 12:00
const ymd = (d) => new Date(NOW + d * DAY + 8 * 3600000).toISOString().slice(0, 10);
const stage = (id, type, a, b, extra = {}) => ({ id, name: id, type, order: 0, startDate: ymd(a), endDate: ymd(b), optional: false, ...extra });
const fakeMail = () => { const sent = []; const fn = async (m) => { sent.push(m); return { ok: true }; }; fn.sent = sent; return fn; };

function setup(n = 3, stages = [], extra = {}) {
  const db = createDb(':memory:');
  const users = Array.from({ length: n }, (_, i) => ({ id: `u${i}`, name: `學員${i}`, email: `u${i}@example.com`, role: 'user', preferences: {} }));
  db.data.users.push(...users);
  const group = { id: 'g1', name: '階段班', assessmentId: 'ai-competency', coachId: 'c', memberIds: users.map((u) => u.id), excludedUserIds: [], autoRemind: true, stages: stages.map((s, i) => ({ ...s, order: i })), ...extra };
  db.data.groups.push(group);
  const sub = (uid, phase) => ({ id: randomUUID(), userId: uid, rateeId: uid, raterType: 'self', assessmentId: 'ai-competency', groupId: 'g1', phase, createdAt: new Date(NOW).toISOString(), result: {} });
  const run = async (at, mail = fakeMail()) => {
    const r = await sendGroupDeadlineReminders(db, { now: at, createSender: senderFactory(db, { now: at, send: mail, mailConfigured: true, lineConfigured: false }), configured: true });
    return { r, mail };
  };
  return { db, group, users, sub, run };
}

describe('階段提醒節點', () => {
  test('截止前 3 天、前 1 天、逾期第 2 天；太短的階段沒有前面兩個', () => {
    assert.deepEqual(stageMoments(stage('a', 'pre', -10, 10)).map((m) => m.key), ['end-3', 'end-1', 'end+2']);
    assert.deepEqual(stageMoments(stage('a', 'pre', 0, 1)).map((m) => m.key), ['end+2']);
  });
});

describe('sendGroupDeadlineReminders（有階段的班）', () => {
  test('截止前 3 天：只提醒這個階段還沒完成的人；同節點不重複；信裡寫階段名稱', async () => {
    const w = setup(3, [stage('課前評測', 'pre', -10, 3)]);
    w.db.data.submissions.push(w.sub('u0', 'pre'));
    const at = NOW; // 截止日 +3 天：end-3 ＝ 今天 23:59 之前已到
    const a = await w.run(at + DAY); // 離截止 2 天：end-3 已到、end-1 還沒到
    assert.deepEqual(a.mail.sent.map((m) => m.to).sort(), ['u1@example.com', 'u2@example.com']);
    assert.match(a.mail.sent[0].text, /課前評測/);
    assert.match(a.mail.sent[0].subject, /還差「課前評測」/);
    const again = await w.run(at + DAY + 3600000);
    assert.equal(again.mail.sent.length, 0);
  });

  test('已完成的人、關閉通知、被排除的人、管理員教練都不寄', async () => {
    const w = setup(4, [stage('課前評測', 'pre', -10, 3)]);
    w.users[1].preferences = { notifyAssessment: false };
    w.group.excludedUserIds = ['u2'];
    w.db.data.users.push({ id: 'adm', name: '管理員', email: 'adm@example.com', role: 'admin', preferences: {} });
    w.group.memberIds.push('adm');
    w.db.data.submissions.push(w.sub('u3', 'pre'));
    const { mail } = await w.run(NOW + DAY);
    assert.deepEqual(mail.sent.map((m) => m.to), ['u0@example.com']);
  });

  test('逾期第 2 天會寄「已過截止日」；超過 5 天不補寄；選填階段與目標階段不走這裡', async () => {
    const w = setup(2, [stage('課前評測', 'pre', -20, -3), stage('選填', 'post', -20, -3, { optional: true }), stage('目標', 'goal', -20, -3)]);
    const on = await w.run(NOW);
    assert.equal(on.mail.sent.length, 2); // 截止後第 3 天（-3 → 逾期第 2 天已到）
    assert.match(on.mail.sent[0].text, /已經過了截止日/);
    assert.match(on.mail.sent[0].subject, /已過截止日/);
    const late = setup(2, [stage('課前評測', 'pre', -30, -10)]);
    assert.equal((await late.run(NOW)).mail.sent.length, 0, '截止後 10 天：逾期那封的有效期已過，不補寄');
  });

  test('本週上限仍有效：同一個人每 7 天最多 1 則（兩個階段同時到期只寄一則，另一則延後）', async () => {
    const w = setup(1, [stage('課前評測', 'pre', -20, 3), stage('課後複測', 'post', -20, 3)]);
    const { r, mail } = await w.run(NOW + DAY);
    assert.equal(mail.sent.length, 1);
    assert.equal(r.deferred, 1);
  });

  test('沒有階段的舊班維持原本的節點（開班第 2 天、截止前 3 天、前 1 天）', async () => {
    const w = setup(2, [], { startDate: new Date(NOW - 3 * DAY).toISOString(), endDate: new Date(NOW + 10 * DAY).toISOString() });
    const { mail } = await w.run(NOW);
    assert.equal(mail.sent.length, 2);
    assert.match(mail.sent[0].subject, /還差你的作答/);
  });

  test('封存班不寄；教練只看到次數（每個階段已提醒幾次，沒有名單）', async () => {
    const w = setup(3, [stage('課前評測', 'pre', -10, 3), stage('課後複測', 'post', 5, 15)]);
    await w.run(NOW + DAY);
    assert.deepEqual(stageReminderCounts(w.db, w.group), { 課前評測: 3 });
    assert.equal(groupReminderSummary(w.db, w.group).sent, 3);
    const arch = setup(2, [stage('課前評測', 'pre', -10, 3)], { archivedAt: new Date(NOW).toISOString() });
    assert.equal((await arch.run(NOW + DAY)).mail.sent.length, 0);
  });
});

describe('手動「寄送提醒信」：班級截止後仍可對還開放的階段寄', () => {
  const SMTP = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'APP_URL'];
  let saved;
  beforeEach(() => { saved = Object.fromEntries(SMTP.map((k) => [k, process.env[k]])); Object.assign(process.env, { SMTP_HOST: 'smtp.example.com', SMTP_USER: 'b@example.com', SMTP_PASS: 'x', APP_URL: 'https://assess.test' }); });
  afterEach(() => { for (const k of SMTP) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

  async function world(stages) {
    const db = createDb(':memory:');
    const pw = await hashPassword('abcdef12');
    const mk = (name, email, role = 'user') => ({ id: randomUUID(), name, email, role, passwordHash: pw, createdAt: new Date().toISOString(), preferences: {} });
    const coach = mk('教練', 'coach@b.co', 'coach');
    const ms = [0, 1, 2].map((i) => mk(`學員${i}`, `m${i}@b.co`));
    db.data.users.push(coach, ...ms);
    const group = { id: randomUUID(), name: '手動班', assessmentId: 'ai-competency', coachId: coach.id, coachName: coach.name, memberIds: ms.map((m) => m.id), excludedUserIds: [], stages: stages.map((s, i) => ({ ...s, order: i })) };
    // 班級日期照階段同步（課前 pre 已截止；課後 post 是選填、還開著）
    group.startDate = new Date(Date.now() - 30 * DAY).toISOString();
    group.endDate = new Date(Date.now() - 5 * DAY).toISOString();
    db.data.groups.push(group);
    const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
    const a = request.agent(app); await a.post('/api/auth/login').send({ email: 'coach@b.co', password: 'abcdef12' });
    return { db, group, ms, a };
  }
  const real = (d) => new Date(Date.now() + d * DAY + 8 * 3600000).toISOString().slice(0, 10);
  const rs = (id, type, a, b, extra = {}) => ({ id, name: id, type, startDate: real(a), endDate: real(b), optional: false, ...extra });
  const mockSmtp = (t) => { const sent = []; t.mock.method(console, 'log', () => {}); t.mock.method(nodemailer, 'createTransport', () => ({ sendMail: async (m) => { sent.push(m); } })); return sent; };

  test('班級截止後、選填的課後複測還開著：只提醒做完課前、還沒做課後的人', async (t) => {
    const w = await world([rs('課前', 'pre', -30, -5), rs('課後', 'post', -10, 20, { optional: true })]);
    const sent = mockSmtp(t);
    const sub = (m, phase) => ({ id: randomUUID(), userId: m.id, rateeId: m.id, raterType: 'self', assessmentId: 'ai-competency', groupId: w.group.id, phase, createdAt: new Date().toISOString(), result: {} });
    w.db.data.submissions.push(sub(w.ms[0], 'pre'), sub(w.ms[1], 'pre'), sub(w.ms[1], 'post')); // 學員2 連課前都沒做（課前已截止，不催）
    const res = await w.a.post(`/api/coach/groups/${w.group.id}/remind`);
    assert.equal(res.status, 200);
    assert.equal(res.body.phase, 'post');
    assert.deepEqual(sent.map((m) => m.to), ['m0@b.co']);
  });

  test('班級截止後、沒有任何作答型階段開著：仍然 409', async (t) => {
    const w = await world([rs('課前', 'pre', -30, -5), rs('課後', 'post', -4, -2)]);
    mockSmtp(t);
    const res = await w.a.post(`/api/coach/groups/${w.group.id}/remind`);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'NOT_IN_PROGRESS');
  });
});
