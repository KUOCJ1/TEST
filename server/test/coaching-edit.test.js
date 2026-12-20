import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { defaultDueAt } from '../src/lib/coaching.js';

// C3-1：編輯會談。主題／焦點／期限隨時可改；日期與參與者在「還沒有任何人繳反思」之前可改，之後鎖定（409）。
const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();

async function setup() {
  delete process.env.RETIRED_ASSESSMENT_IDS;
  const db = createDb(':memory:');
  const pw = await hashPassword('abcdef12');
  const mk = (name, role) => ({ id: randomUUID(), name, email: `${name}@b.co`, role, passwordHash: pw, createdAt: iso(Date.now()), profile: { company: 'X', title: 'Y' } });
  const admin = mk('admin', 'admin'); const coach = mk('coach', 'coach'); const other = mk('othercoach', 'coach');
  const a = mk('a', 'user'); const b = mk('b', 'user'); const c = mk('c', 'user'); const outsider = mk('outsider', 'user');
  db.data.users.push(admin, coach, other, a, b, c, outsider);
  const now = Date.now();
  db.data.groups.push({ id: 'g1', name: '班', assessmentId: 'ai-competency', coachId: coach.id, coachName: 'coach', memberIds: [a.id, b.id, c.id], startDate: iso(now - 10 * DAY), endDate: iso(now + 30 * DAY), createdAt: iso(now - 20 * DAY) });
  const date = iso(now + 2 * DAY);
  db.data.coachingSessions = [
    { id: 'team1', groupId: 'g1', coachId: coach.id, createdBy: coach.id, type: 'team', title: '團隊會談', focus: '', sessionDate: date, dueAt: defaultDueAt(date), participantIds: [a.id, b.id], remindedIds: [a.id], createdAt: iso(now) },
    { id: 'one1', groupId: 'g1', coachId: coach.id, createdBy: coach.id, type: 'one-on-one', title: '一對一', focus: '', sessionDate: date, dueAt: iso(now + 9 * DAY), participantIds: [a.id], remindedIds: [], createdAt: iso(now) },
  ];
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const login = async (u) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }); return ag; };
  const reflect = (sid, uid) => db.data.sessionReflections.push({ id: randomUUID(), sessionId: sid, userId: uid, insight: 'x', action: 'y', submittedAt: iso(now) });
  db.data.sessionReflections = [];
  return { db, coach, other, admin, a, b, c, outsider, login, reflect, now, date };
}

describe('編輯會談：還沒有人繳反思', () => {
  test('主題、焦點、日期、期限、參與者都能改；回應帶 locked=false', async () => {
    const { coach, a, b, c, login, now } = await setup();
    const ag = await login(coach);
    const newDate = iso(now + 5 * DAY);
    const r = await ag.patch('/api/coach/sessions/team1').send({ title: '  新主題  ', focus: '新的焦點', sessionDate: newDate, dueAt: iso(now + 12 * DAY), participantIds: [b.id, c.id] }).expect(200);
    const s = r.body.session;
    assert.equal(s.title, '新主題');
    assert.equal(s.focus, '新的焦點');
    assert.equal(new Date(s.sessionDate).toISOString(), newDate);
    assert.equal(s.dueAt, iso(now + 12 * DAY));
    assert.deepEqual(s.participants.map((p) => p.userId).sort(), [b.id, c.id].sort());
    assert.equal(s.locked, false);
    assert.ok(!s.participants.some((p) => p.userId === a.id));
  });

  test('只改日期：預設期限（日期 + 3 天）跟著重算；提醒紀錄清空', async () => {
    const { coach, db, login, now } = await setup();
    const newDate = iso(now + 6 * DAY);
    const r = await (await login(coach)).patch('/api/coach/sessions/team1').send({ sessionDate: newDate }).expect(200);
    assert.equal(r.body.session.dueAt, defaultDueAt(newDate));
    assert.deepEqual(db.data.coachingSessions.find((x) => x.id === 'team1').remindedIds, []);
  });

  test('教練自己改過的期限不被日期牽動；同時傳新期限以新期限為準', async () => {
    const { coach, login, now } = await setup();
    const ag = await login(coach);
    const custom = (await ag.patch('/api/coach/sessions/one1').send({ sessionDate: iso(now + 6 * DAY) }).expect(200)).body.session;
    assert.equal(custom.dueAt, iso(now + 9 * DAY), 'one1 的期限本來就不是預設，不動');
    const both = (await ag.patch('/api/coach/sessions/team1').send({ sessionDate: iso(now + 6 * DAY), dueAt: iso(now + 20 * DAY) }).expect(200)).body.session;
    assert.equal(both.dueAt, iso(now + 20 * DAY));
  });

  test('一對一必須剛好一位；參與者必須是班上成員；不能清空；不能亂傳格式', async () => {
    const { coach, b, c, outsider, login } = await setup();
    const ag = await login(coach);
    assert.equal((await ag.patch('/api/coach/sessions/one1').send({ participantIds: [b.id, c.id] })).status, 400);
    assert.equal((await ag.patch('/api/coach/sessions/one1').send({ participantIds: [outsider.id] })).status, 400);
    assert.equal((await ag.patch('/api/coach/sessions/team1').send({ participantIds: [] })).status, 400);
    assert.equal((await ag.patch('/api/coach/sessions/team1').send({ participantIds: 'x' })).status, 400);
    assert.equal((await ag.patch('/api/coach/sessions/team1').send({ sessionDate: 'not-a-date' })).status, 400);
    assert.equal((await ag.patch('/api/coach/sessions/team1').send({ title: '   ' })).status, 400);
    const ok = await ag.patch('/api/coach/sessions/one1').send({ participantIds: [b.id] }).expect(200);
    assert.deepEqual(ok.body.session.participants.map((p) => p.userId), [b.id]);
  });

  test('任何一項不合法就整筆不改（不會改一半）', async () => {
    const { coach, db, login } = await setup();
    const before = JSON.stringify(db.data.coachingSessions.find((x) => x.id === 'team1'));
    await (await login(coach)).patch('/api/coach/sessions/team1').send({ title: '會被擋下的新主題', participantIds: [] }).expect(400);
    assert.equal(JSON.stringify(db.data.coachingSessions.find((x) => x.id === 'team1')), before);
  });

  test('稽核 update_coaching_session：只記欄位與加減人數，不記內容', async () => {
    const { coach, db, login, b, c, now } = await setup();
    await (await login(coach)).patch('/api/coach/sessions/team1').send({ title: '祕密主題內容', sessionDate: iso(now + 4 * DAY), participantIds: [b.id, c.id] }).expect(200);
    const e = db.data.auditLog.filter((x) => x.action === 'update_coaching_session');
    assert.equal(e.length, 1);
    assert.deepEqual(e[0].fields.sort(), ['participants', 'sessionDate', 'title']);
    assert.equal(e[0].added, 1);
    assert.equal(e[0].removed, 1);
    assert.ok(!JSON.stringify(e[0]).includes('祕密主題內容'));
  });

  test('什麼都沒變就不寫稽核', async () => {
    const { coach, db, login, date } = await setup();
    await (await login(coach)).patch('/api/coach/sessions/team1').send({ title: '團隊會談', sessionDate: date }).expect(200);
    assert.equal(db.data.auditLog.filter((x) => x.action === 'update_coaching_session').length, 0);
  });
});

describe('編輯會談：已經有人繳反思 → 日期與參與者鎖定', () => {
  test('改日期或參與者回 409 SESSION_LOCKED，而且整筆不改；主題、焦點、期限仍可改', async () => {
    const { coach, db, a, b, c, login, reflect, now } = await setup();
    reflect('team1', a.id);
    const ag = await login(coach);
    const r1 = await ag.patch('/api/coach/sessions/team1').send({ sessionDate: iso(now + 7 * DAY) });
    assert.equal(r1.status, 409);
    assert.equal(r1.body.code, 'SESSION_LOCKED');
    const r2 = await ag.patch('/api/coach/sessions/team1').send({ participantIds: [a.id, b.id, c.id] });
    assert.equal(r2.status, 409);
    const r3 = await ag.patch('/api/coach/sessions/team1').send({ title: '同時想改主題與日期', sessionDate: iso(now + 7 * DAY) });
    assert.equal(r3.status, 409);
    assert.equal(db.data.coachingSessions.find((x) => x.id === 'team1').title, '團隊會談', '被擋下的請求，主題也不能偷偷改掉');
    const ok = await ag.patch('/api/coach/sessions/team1').send({ title: '改個主題', focus: '改焦點', dueAt: iso(now + 15 * DAY) }).expect(200);
    assert.equal(ok.body.session.title, '改個主題');
    assert.equal(ok.body.session.locked, true);
  });

  test('畫面送整份表單時，日期與參與者沒變就不算「更改」，不會被誤擋', async () => {
    const { coach, a, b, login, reflect, date } = await setup();
    reflect('team1', a.id);
    const r = await (await login(coach)).patch('/api/coach/sessions/team1').send({ title: '只改主題', sessionDate: date, participantIds: [b.id, a.id] });
    assert.equal(r.status, 200);
  });
});

describe('編輯會談：權限與封存', () => {
  test('別班的教練 404；管理員可以改；學員 403；封存班 409', async () => {
    const { coach, other, admin, a, db, login } = await setup();
    assert.equal((await (await login(other)).patch('/api/coach/sessions/team1').send({ title: 'x' })).status, 404);
    assert.equal((await (await login(admin)).patch('/api/coach/sessions/team1').send({ title: '管理員改的' })).status, 200);
    assert.equal((await (await login(a)).patch('/api/coach/sessions/team1').send({ title: 'x' })).status, 403);
    db.data.groups.find((g) => g.id === 'g1').archivedAt = iso(Date.now());
    db.data.groups.find((g) => g.id === 'g1').archivedReason = 'closed_by_coach';
    const r = await (await login(coach)).patch('/api/coach/sessions/team1').send({ title: '封存後' });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'GROUP_ARCHIVED');
  });
});
