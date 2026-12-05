import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { pulseEligibility, sendPulseRaterReminders, sendPulseNudges, sendPulseInvitations, PULSE_OPEN_DAYS } from '../src/lib/pulse360.js';
import { senderFactory } from '../src/lib/reminders.js';
import { requestDeletion, cancelDeletion, exportUserData, purgeUser } from '../src/lib/accountDeletion.js';

// 追蹤 360°（Sprint 51）：30 天一次、學員挑評分者、匿名門檻與 360° 報告相同、教練看得到彙總。

const JWT_SECRET = 'test-secret-please-change';
const DAY = 864e5;
const result = (avg) => ({
  total: 100, maxScore: 155, percent: 64, level: { id: 'x', badge: 'x', color: '#000' },
  dimensions: [{ id: 'communication', subtitle: 'C', name: '溝通力', color: '#000', score: 20, max: 25, average: avg, percent: 80, rating: { label: '熟練', tone: 'good' } }],
  strongest: { subtitle: 'C' }, weakest: { subtitle: 'C' },
});
const ITEMS = [{ id: 'q1' }, { id: 'q2' }, { id: 'q3', reversed: true }];

async function setup({ peers = 3, managers = 1, daysAgo = 31 } = {}) {
  const db = createDb(':memory:');
  const pw = await hashPassword('abcdef12');
  const mk = (name, role = 'user') => ({ id: randomUUID(), name, email: `${randomUUID().slice(0, 8)}@b.co`, role, passwordHash: pw, createdAt: new Date().toISOString() });
  const ratee = mk('受評者');
  const coach = mk('教練', 'coach');
  const otherCoach = mk('別班教練', 'coach');
  const raters = [
    ...Array.from({ length: managers }, (_, i) => ({ u: mk(`主管${i}`), type: 'manager' })),
    ...Array.from({ length: peers }, (_, i) => ({ u: mk(`同儕${i}`), type: 'peer' })),
  ];
  const outsider = mk('外人');
  const classmate = mk('同學');
  db.data.users.push(ratee, coach, otherCoach, outsider, classmate, ...raters.map((r) => r.u));
  db.data.groups.push({ id: 'g1', name: '班', assessmentId: 'leadership-9d', coachId: coach.id, memberIds: [ratee.id, classmate.id, ...raters.map((r) => r.u.id)], startDate: new Date(Date.now() - 90 * DAY).toISOString(), endDate: null });
  const at = new Date(Date.now() - daysAgo * DAY).toISOString();
  db.data.submissions.push({ id: randomUUID(), userId: ratee.id, rateeId: ratee.id, raterType: 'self', assessmentId: 'leadership-9d', groupId: 'g1', createdAt: at, result: result(4.5) });
  for (const r of raters) db.data.submissions.push({ id: randomUUID(), userId: r.u.id, rateeId: ratee.id, raterType: r.type, assessmentId: 'leadership-9d', groupId: 'g1', createdAt: at, result: result(3) });
  const app = createApp({ db, jwtSecret: JWT_SECRET });
  const login = async (u) => { const a = request.agent(app); await a.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }); return a; };
  const start = async (body = {}) => (await login(ratee)).post('/api/pulse360').send({
    assessmentId: 'leadership-9d', dimensionId: 'communication', dimensionName: '溝通力', items: ITEMS,
    raters: raters.map((r) => ({ userId: r.u.id, raterType: r.type })), ...body,
  });
  const answer = async (r, pulseId, v = 4, change = 'better') => (await login(r.u)).post(`/api/pulse360/${pulseId}/responses`).send({ answers: { q1: v, q2: v, q3: 6 - v }, change });
  return { db, app, ratee, coach, otherCoach, outsider, classmate, raters, login, start, answer };
}

describe('追蹤 360°', () => {
  test('未滿 30 天不能發起；滿了之後預設帶入上一輪的評分者', async () => {
    const early = await setup({ daysAgo: 10 });
    const e = await early.start();
    assert.equal(e.status, 409);
    assert.equal(e.body.code, 'TOO_SOON');
    const { db, ratee, raters, classmate } = await setup();
    const elig = pulseEligibility(db, ratee, 'leadership-9d');
    assert.equal(elig.eligible, true);
    assert.deepEqual(elig.suggestedRaters.map((r) => r.userId).sort(), raters.map((r) => r.u.id).sort());
    assert.ok(elig.candidates.some((c) => c.userId === classmate.id));
  });

  test('評分者至少 3 位、必須同班；發起後同一時間只能有一份，30 天內不能再發起', async () => {
    const { start, raters, outsider, db, ratee } = await setup();
    assert.equal((await start({ raters: raters.slice(0, 2).map((r) => ({ userId: r.u.id, raterType: r.type })) })).body.code, 'RATER_COUNT');
    assert.equal((await start({ raters: [...raters.map((r) => ({ userId: r.u.id, raterType: r.type })), { userId: outsider.id, raterType: 'peer' }] })).body.code, 'INVALID_RATER');
    const ok = await start();
    assert.equal(ok.status, 201);
    assert.equal(ok.body.pulse.raterCount, 4);
    assert.equal(ok.body.pulse.baseline.average, 3);
    assert.equal((await start()).body.code, 'OPEN');
    // 截止後：距上次發起未滿 30 天
    db.data.pulseChecks[0].closesAt = new Date(Date.now() - 1000).toISOString();
    assert.equal(pulseEligibility(db, ratee, 'leadership-9d').reason, 'TOO_SOON');
  });

  test('評分者看到待回覆、回覆一次；結果要全部回覆後才顯示，且只有彙總', async () => {
    const { start, raters, answer, login, ratee, outsider } = await setup();
    const { id } = (await start()).body.pulse;
    const todo = (await (await login(raters[1].u)).get('/api/pulse360/to-rate')).body.items;
    assert.equal(todo.length, 1);
    assert.equal(todo[0].rateeName, '受評者');
    assert.deepEqual(todo[0].itemIds, ['q1', 'q2', 'q3']);
    assert.equal((await (await login(outsider)).post(`/api/pulse360/${id}/responses`).send({ answers: { q1: 4, q2: 4, q3: 2 } })).status, 404);
    assert.equal((await (await login(raters[1].u)).post(`/api/pulse360/${id}/responses`).send({ answers: { q1: 4 } })).status, 400);
    for (const r of raters.slice(0, 3)) assert.equal((await answer(r, id)).status, 201);
    assert.equal((await answer(raters[0], id)).status, 409);
    const me = await login(ratee);
    let p = (await me.get('/api/pulse360/me?assessmentId=leadership-9d')).body.pulses[0];
    assert.equal(p.status, 'open');
    assert.equal(p.respondedCount, 3);
    assert.equal(p.result, null); // 還有 1 位沒回覆：不顯示
    await answer(raters[3], id, 5, 'slightly');
    p = (await me.get('/api/pulse360/me?assessmentId=leadership-9d')).body.pulses[0];
    assert.equal(p.status, 'done');
    assert.equal(p.result.average, 4.25);
    assert.equal(p.result.delta, 1.25);
    assert.deepEqual(p.result.change, { better: 3, slightly: 1, same: 0, worse: 0 });
    // 同儕 3 位、主管 1 位：主管不足 3 位，依規則全部只呈現合計
    assert.deepEqual(p.result.byType, []);
    const body = JSON.stringify(p);
    assert.equal(body.includes(raters[0].u.id), false);
    assert.equal(body.includes('"answers"'), false);
  });

  test('回覆不足 3 位：截止後也不顯示分數', async () => {
    const { start, raters, answer, login, ratee, db } = await setup();
    const { id } = (await start()).body.pulse;
    await answer(raters[0], id);
    await answer(raters[1], id);
    db.data.pulseChecks[0].closesAt = new Date(Date.now() - 1000).toISOString();
    const p = (await (await login(ratee)).get('/api/pulse360/me?assessmentId=leadership-9d')).body.pulses[0];
    assert.equal(p.status, 'done');
    assert.equal(p.suppressed, true);
    assert.equal(p.result, null);
  });

  test('教練看得到本班學員的彙總；別班教練與其他學員看不到', async () => {
    const { start, coach, otherCoach, classmate, login, ratee } = await setup();
    await start();
    const url = `/api/pulse360/ratee/${ratee.id}?assessmentId=leadership-9d`;
    const ok = await (await login(coach)).get(url);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.pulses.length, 1);
    assert.equal((await (await login(otherCoach)).get(url)).status, 403);
    assert.equal((await (await login(classmate)).get(url)).status, 403);
  });

  test('學員撤回：回覆一併刪除，評分者的待辦消失', async () => {
    const { start, raters, answer, login, db } = await setup();
    const { id } = (await start()).body.pulse;
    await answer(raters[0], id);
    assert.equal((await (await login(db.data.users[0])).delete(`/api/pulse360/${id}`)).status, 200);
    assert.equal(db.data.pulseResponses.length, 0);
    assert.equal((await (await login(raters[1].u)).get('/api/pulse360/to-rate')).body.items.length, 0);
  });

  test('寄信：發起時寄給評分者；第 7 天提醒沒回覆的人一次；學員滿 30 天提醒一次（走提醒中樞的每週上限）', async () => {
    const { start, raters, answer, db, ratee } = await setup();
    const sent = [];
    const send = async (m) => { sent.push(m); return { ok: true }; };
    const factory = (now) => senderFactory(db, { send, now, mailConfigured: true, lineConfigured: false });
    // 學員提醒（還沒發起）
    await sendPulseNudges(db, { createSender: factory(Date.now()), configured: true });
    assert.equal(sent.filter((m) => m.to === ratee.email).length, 1);
    await sendPulseNudges(db, { createSender: factory(Date.now() + 8 * DAY), configured: true });
    assert.equal(sent.filter((m) => m.to === ratee.email).length, 1);
    const { id } = (await start()).body.pulse;
    sent.length = 0;
    await sendPulseInvitations(db, db.data.pulseChecks[0], { send, configured: true });
    assert.equal(sent.length, 4);
    assert.match(sent[0].text, new RegExp(`\\?pulse=${id}`));
    await answer(raters[0], id);
    sent.length = 0;
    const later = Date.now() + 8 * DAY;
    await sendPulseRaterReminders(db, { createSender: factory(later), configured: true, now: later });
    assert.equal(sent.length, 3);
    await sendPulseRaterReminders(db, { createSender: factory(later + DAY), configured: true, now: later + DAY });
    assert.equal(sent.length, 3);
    assert.ok(PULSE_OPEN_DAYS > 9);
    // 關掉「360° 評分」細項開關的人不提醒
    db.data.pulseChecks[0].raters.forEach((r) => { delete r.remindedAt; });
    db.data.reminderLog = [];
    for (const r of raters) db.data.users.find((u) => u.id === r.u.id).preferences = { remindRater: false };
    sent.length = 0;
    await sendPulseRaterReminders(db, { createSender: factory(later), configured: true, now: later });
    assert.equal(sent.length, 0);
  });

  test('刪除帳號：學員的追蹤搬走、取消時搬回；評分者的回覆到期去識別化；匯出含兩邊', async () => {
    const { start, raters, answer, db, ratee } = await setup();
    const { id } = (await start()).body.pulse;
    await answer(raters[0], id);
    const r0 = db.data.users.find((u) => u.id === raters[0].u.id);
    const ex = exportUserData(db, r0);
    assert.equal(ex.pulseRatingsGivenToOthers.length, 1);
    assert.equal(exportUserData(db, ratee).pulseChecks.length, 1);
    requestDeletion(db, ratee);
    assert.equal(db.data.pulseChecks.length, 0);
    assert.equal(db.data.pulseResponses.length, 0);
    cancelDeletion(db, ratee);
    assert.equal(db.data.pulseChecks.length, 1);
    assert.equal(db.data.pulseResponses.length, 1);
    purgeUser(db, r0);
    assert.match(db.data.pulseResponses[0].raterUserId, /^deleted-/);
    assert.equal(db.data.pulseResponses[0].answers, undefined);
    assert.equal(db.data.pulseChecks[0].raters.some((r) => r.userId === r0.id), false);
  });

  test('需要登入；不支援的評量回空', async () => {
    const { app, login, ratee } = await setup();
    assert.equal((await request(app).get('/api/pulse360/to-rate')).status, 401);
    assert.deepEqual((await (await login(ratee)).get('/api/pulse360/me?assessmentId=disc')).body, { eligibility: null, pulses: [] });
  });
});
