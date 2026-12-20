import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import nodemailer from 'nodemailer';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { cellState, rowLight, stageMatrixForGroup } from '../src/lib/stageMatrix.js';

// T3：學員×階段矩陣。個人格由完成條件算出；目標／追蹤／羅盤他評只給人數，後端不回個人狀態。
const SMTP_KEYS = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'APP_URL'];
let saved;
beforeEach(() => {
  saved = Object.fromEntries(SMTP_KEYS.map((k) => [k, process.env[k]]));
  Object.assign(process.env, { SMTP_HOST: 'smtp.example.com', SMTP_USER: 'bot@example.com', SMTP_PASS: 'secret', APP_URL: 'https://assess.test' });
});
afterEach(() => { for (const k of SMTP_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

const DAY = 86400000;
const ymd = (d) => new Date(Date.now() + d * DAY + 8 * 3600000).toISOString().slice(0, 10);
const stage = (id, type, a, b, extra = {}) => ({ id, name: id, type, order: 0, startDate: ymd(a), endDate: ymd(b), optional: false, ...extra });

async function world(n = 4, groupExtra = {}) {
  const db = createDb(':memory:');
  const pw = await hashPassword('abcdef12');
  const mk = (name, email, role = 'user') => ({ id: randomUUID(), name, email, role, passwordHash: pw, createdAt: new Date().toISOString(), preferences: {} });
  const coach = mk('王教練', 'coach@b.co', 'coach');
  const members = Array.from({ length: n }, (_, i) => mk(`學員${i}`, `m${i}@b.co`));
  db.data.users.push(coach, ...members);
  const group = { id: randomUUID(), name: 'T3 班', assessmentId: 'ai-competency', coachId: coach.id, coachName: coach.name, memberIds: members.map((m) => m.id), excludedUserIds: [], stages: [], ...groupExtra };
  db.data.groups.push(group);
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const login = async (email) => { const a = request.agent(app); await a.post('/api/auth/login').send({ email, password: 'abcdef12' }); return a; };
  const sub = (m, phase) => ({ id: randomUUID(), userId: m.id, rateeId: m.id, raterType: 'self', assessmentId: group.assessmentId, groupId: group.id, phase, createdAt: new Date().toISOString(), result: {} });
  return { db, group, members, coach, sub, coachAgent: await login('coach@b.co'), login };
}
const mockSmtp = (t) => {
  const sent = [];
  t.mock.method(console, 'log', () => {});
  t.mock.method(nodemailer, 'createTransport', () => ({ sendMail: async (m) => { sent.push(m); } }));
  return sent;
};

describe('cellState／rowLight', () => {
  const NOW = new Date();
  test('完成＞逾期＞即將到期＞進行中＞未開始；選填逾期不算；上課一律未記錄', () => {
    assert.equal(cellState(stage('a', 'pre', -9, -5), true, NOW), 'done');
    assert.equal(cellState(stage('a', 'pre', -9, -5), false, NOW), 'overdue');
    assert.equal(cellState(stage('a', 'pre', -9, 2), false, NOW), 'soon');
    assert.equal(cellState(stage('a', 'pre', -9, 20), false, NOW), 'current');
    assert.equal(cellState(stage('a', 'pre', 5, 9), false, NOW), 'upcoming');
    assert.equal(cellState(stage('a', 'pre', -9, -5, { optional: true }), false, NOW), 'none');
    assert.equal(cellState(stage('a', 'practice', -9, -5), null, NOW), 'none');
    assert.equal(cellState(stage('s', 'session', -9, -5), false, NOW), 'unrecorded');
  });
  test('個人燈號：2 項以上逾期紅、1 項逾期或快到期黃、其他綠', () => {
    assert.equal(rowLight({ a: 'overdue', b: 'overdue' }), 'red');
    assert.equal(rowLight({ a: 'overdue', b: 'done' }), 'yellow');
    assert.equal(rowLight({ a: 'soon', b: 'done' }), 'yellow');
    assert.equal(rowLight({ a: 'done', b: 'current', c: 'upcoming' }), 'green');
  });
});

describe('stageMatrixForGroup', () => {
  test('每人每階段一格；欄頭完成／逾期人數與逾期天數；排序紅黃綠', async () => {
    const { db, group, members, sub } = await world(4);
    group.stages = [stage('課前', 'pre', -12, -6), stage('課後', 'post', -5, -2), stage('下次', 'post', 3, 9)];
    db.data.submissions.push(sub(members[0], 'pre'), sub(members[0], 'post'), sub(members[1], 'pre'));
    const m = stageMatrixForGroup(db, group);
    const byName = Object.fromEntries(m.rows.map((r) => [r.name, r]));
    assert.equal(byName['學員0'].cells[group.stages[0].id], 'done');
    assert.equal(byName['學員1'].cells[group.stages[1].id], 'overdue');
    assert.equal(byName['學員2'].light, 'red'); // 課前、課後都逾期
    assert.equal(byName['學員1'].light, 'yellow');
    assert.equal(byName['學員0'].light, 'green');
    assert.deepEqual(m.rows.map((r) => r.light), ['red', 'red', 'yellow', 'green']);
    const col = m.columns[0];
    assert.deepEqual([col.done, col.total, col.overduePeople], [2, 4, 2]);
    assert.ok(col.daysOverdue >= 6);
  });

  test('隱私：目標、追蹤的個人格一律 class-only，欄頭只有人數；受測者不到 3 位連人數都不給', async () => {
    const big = await world(4);
    big.group.stages = [stage('目標', 'goal', -10, -4), stage('追蹤', 'followup', -10, -4)];
    big.db.data.goals.push({ id: 'g', userId: big.members[0].id, assessmentId: 'ai-competency', text: 't', checkins: [] });
    const m = stageMatrixForGroup(big.db, big.group);
    assert.ok(m.rows.every((r) => Object.values(r.cells).every((c) => c === 'class-only')));
    assert.equal(m.rows[0].light, 'green'); // 看不到的格子不影響個人燈號
    assert.deepEqual([m.columns[0].done, m.columns[0].total, m.columns[0].hidden], [1, 4, false]);
    assert.equal(m.columns[0].overduePeople, null); // 只給人數，不給「幾人逾期」
    const small = await world(2);
    small.group.stages = [stage('目標', 'goal', -10, -4)];
    small.db.data.goals.push({ id: 'g', userId: small.members[0].id, assessmentId: 'ai-competency', text: 't', checkins: [] });
    const s = stageMatrixForGroup(small.db, small.group);
    assert.deepEqual([s.columns[0].hidden, s.columns[0].done, s.columns[0].total], [true, null, null]);
    assert.ok(s.rows.every((r) => r.cells[small.group.stages[0].id] === 'class-only'));
  });

  test('羅盤的他評是 class-only；一般題庫的他評不是', async () => {
    const compass = await world(4, { assessmentId: 'leadership-compass' });
    compass.group.stages = [stage('他評', 'rater360', -5, 5)];
    assert.ok(stageMatrixForGroup(compass.db, compass.group).rows.every((r) => Object.values(r.cells)[0] === 'class-only'));
    const normal = await world(4);
    normal.group.stages = [stage('他評', 'rater360', -5, 5)];
    assert.ok(stageMatrixForGroup(normal.db, normal.group).rows.every((r) => Object.values(r.cells)[0] !== 'class-only'));
  });

  test('管理員、教練不在矩陣裡（X2）；沒有出席資料，上課那格是 unrecorded', async () => {
    const { db, group, coach } = await world(3);
    group.memberIds.push(coach.id);
    group.stages = [stage('上課', 'session', -3, -3)];
    const m = stageMatrixForGroup(db, group);
    assert.equal(m.rows.length, 3);
    assert.ok(m.rows.every((r) => Object.values(r.cells)[0] === 'unrecorded'));
  });
});

describe('API', () => {
  test('GET stage-matrix：該班教練可看；別班教練 403；學員 403；封存班 409', async () => {
    const w = await world(3);
    w.group.stages = [stage('課前', 'pre', -9, -5)];
    const ok = await w.coachAgent.get(`/api/coach/groups/${w.group.id}/stage-matrix`);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.rows.length, 3);
    const pw = await hashPassword('abcdef12');
    w.db.data.users.push({ id: randomUUID(), name: '別人', email: 'o@b.co', role: 'coach', passwordHash: pw, preferences: {} });
    assert.equal((await (await w.login('o@b.co')).get(`/api/coach/groups/${w.group.id}/stage-matrix`)).status, 403);
    assert.equal((await (await w.login('m0@b.co')).get(`/api/coach/groups/${w.group.id}/stage-matrix`)).status, 403);
    w.group.archivedAt = new Date().toISOString();
    assert.equal((await w.coachAgent.get(`/api/coach/groups/${w.group.id}/stage-matrix`)).status, 409);
  });

  test('教練打 API 拿不到目標設定、追蹤的個人狀態（整份回應裡沒有個人完成與否）', async () => {
    const w = await world(4);
    w.group.stages = [stage('目標', 'goal', -9, -5)];
    w.db.data.goals.push({ id: 'g', userId: w.members[0].id, assessmentId: 'ai-competency', text: 't', checkins: [] });
    const res = await w.coachAgent.get(`/api/coach/groups/${w.group.id}/stage-matrix`);
    const cells = res.body.rows.map((r) => Object.values(r.cells)[0]);
    assert.deepEqual([...new Set(cells)], ['class-only']);
  });

  test('個人提醒：只寫這個人逾期的項目；不逾期 409；1 小時冷卻 429；回應不含信箱', async (t) => {
    const w = await world(3);
    w.group.stages = [stage('課前', 'pre', -12, -6), stage('課後', 'post', -5, -2), stage('目標', 'goal', -12, -6)];
    w.db.data.submissions.push(w.sub(w.members[0], 'pre'), w.sub(w.members[0], 'post'), w.sub(w.members[1], 'pre'));
    const sent = mockSmtp(t);
    const url = (id) => `/api/coach/groups/${w.group.id}/members/${id}/remind`;
    assert.equal((await w.coachAgent.post(url(w.members[0].id))).status, 409); // 都做完了
    const res = await w.coachAgent.post(url(w.members[1].id));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { sent: 1, stages: ['課後'] }); // 只有課後逾期；目標是只給人數的，不寫進信
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'm1@b.co');
    assert.match(sent[0].text, /課後/);
    assert.doesNotMatch(sent[0].text, /課前|目標/);
    assert.doesNotMatch(JSON.stringify(res.body), /@b\.co/);
    assert.equal((await w.coachAgent.post(url(w.members[1].id))).status, 429);
    // 兩項都逾期的人：兩項都列
    const both = await w.coachAgent.post(url(w.members[2].id));
    assert.deepEqual(both.body.stages, ['課前', '課後']);
  });

  test('個人提醒：關閉評測提醒的人不寄；未設定 SMTP 503；不是這個班的人 404；別班教練 403', async (t) => {
    const w = await world(3);
    w.group.stages = [stage('課前', 'pre', -12, -6)];
    const sent = mockSmtp(t);
    w.members[0].preferences = { notifyAssessment: false };
    const off = await w.coachAgent.post(`/api/coach/groups/${w.group.id}/members/${w.members[0].id}/remind`);
    assert.equal(off.body.sent, 0);
    assert.equal(sent.length, 0);
    assert.equal((await w.coachAgent.post(`/api/coach/groups/${w.group.id}/members/${randomUUID()}/remind`)).status, 404);
    const pw = await hashPassword('abcdef12');
    w.db.data.users.push({ id: randomUUID(), name: '別人', email: 'o@b.co', role: 'coach', passwordHash: pw, preferences: {} });
    assert.equal((await (await w.login('o@b.co')).post(`/api/coach/groups/${w.group.id}/members/${w.members[1].id}/remind`)).status, 403);
    delete process.env.SMTP_HOST;
    assert.equal((await w.coachAgent.post(`/api/coach/groups/${w.group.id}/members/${w.members[1].id}/remind`)).status, 503);
  });
});
