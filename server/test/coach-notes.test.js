import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { defaultDueAt } from '../src/lib/coaching.js';
import { exportUserData, purgeUser } from '../src/lib/accountDeletion.js';

// C3-2：教練筆記與下次焦點。只有該班教練與管理員看得到；學員端、下載資料、班級報告都不含；
// 學員刪帳號時一對一會談的筆記清空、團隊會談保留。
const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();
const SECRET = '這位學員很怕在人前說話，下次先從小組開始（機密筆記內容）';

async function setup() {
  delete process.env.RETIRED_ASSESSMENT_IDS;
  const db = createDb(':memory:');
  const pw = await hashPassword('abcdef12');
  const mk = (name, role) => ({ id: randomUUID(), name, email: `${name}@b.co`, role, passwordHash: pw, createdAt: iso(Date.now()), profile: { company: 'X', title: 'Y' } });
  const admin = mk('admin', 'admin'); const coach = mk('coach', 'coach'); const other = mk('othercoach', 'coach');
  const a = mk('a', 'user'); const b = mk('b', 'user');
  db.data.users.push(admin, coach, other, a, b);
  const now = Date.now();
  db.data.groups.push({ id: 'g1', name: '班', assessmentId: 'ai-competency', coachId: coach.id, coachName: 'coach', memberIds: [a.id, b.id], startDate: iso(now - 10 * DAY), endDate: iso(now + 30 * DAY), createdAt: iso(now - 20 * DAY) });
  const date = iso(now + 2 * DAY);
  db.data.coachingSessions = [
    { id: 'one1', groupId: 'g1', coachId: coach.id, createdBy: coach.id, type: 'one-on-one', title: '一對一', focus: '', sessionDate: date, dueAt: defaultDueAt(date), participantIds: [a.id], remindedIds: [], createdAt: iso(now) },
    { id: 'team1', groupId: 'g1', coachId: coach.id, createdBy: coach.id, type: 'team', title: '團隊', focus: '', sessionDate: date, dueAt: defaultDueAt(date), participantIds: [a.id, b.id], remindedIds: [], createdAt: iso(now) },
  ];
  db.data.sessionReflections = [];
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const login = async (u) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }); return ag; };
  return { db, admin, coach, other, a, b, login };
}

describe('教練筆記：存取', () => {
  test('教練可以寫、讀回來；回應帶 notesUpdatedAt；管理員看得到；別班教練看不到（404）', async () => {
    const { coach, other, admin, login } = await setup();
    const ag = await login(coach);
    const r = await ag.patch('/api/coach/sessions/one1').send({ coachNotes: `  ${SECRET}  `, nextFocus: '  小組練習  ' }).expect(200);
    assert.equal(r.body.session.coachNotes, SECRET, '前後空白會去掉');
    assert.equal(r.body.session.nextFocus, '小組練習');
    assert.ok(r.body.session.notesUpdatedAt);
    const list = (await ag.get('/api/coach/groups/g1/sessions').expect(200)).body.sessions;
    assert.equal(list.find((s) => s.id === 'one1').coachNotes, SECRET);
    const adminList = (await (await login(admin)).get('/api/coach/groups/g1/sessions').expect(200)).body.sessions;
    assert.equal(adminList.find((s) => s.id === 'one1').coachNotes, SECRET);
    assert.equal((await (await login(other)).patch('/api/coach/sessions/one1').send({ coachNotes: '偷改' })).status, 404);
    assert.equal((await (await login(other)).get('/api/coach/groups/g1/sessions')).status, 403);
  });

  test('已經有學員繳反思（日期與參與者鎖定）之後，筆記與下次焦點仍然可以寫', async () => {
    const { coach, a, db, login } = await setup();
    db.data.sessionReflections.push({ id: randomUUID(), sessionId: 'team1', userId: a.id, insight: 'x', action: 'y', submittedAt: iso(Date.now()) });
    const r = await (await login(coach)).patch('/api/coach/sessions/team1').send({ coachNotes: '鎖定後補的筆記', nextFocus: '授權' }).expect(200);
    assert.equal(r.body.session.locked, true);
    assert.equal(r.body.session.coachNotes, '鎖定後補的筆記');
  });

  test('長度與格式：筆記 4,000 字、下次焦點 500 字，超過回 400（不默默截掉教練寫的字）；非字串回 400；清空可以', async () => {
    const { coach, db, login } = await setup();
    const ag = await login(coach);
    assert.equal((await ag.patch('/api/coach/sessions/one1').send({ coachNotes: '字'.repeat(4000) })).status, 200);
    assert.equal((await ag.patch('/api/coach/sessions/one1').send({ coachNotes: '字'.repeat(4001) })).status, 400);
    assert.equal((await ag.patch('/api/coach/sessions/one1').send({ nextFocus: '字'.repeat(501) })).status, 400);
    assert.equal((await ag.patch('/api/coach/sessions/one1').send({ coachNotes: 123 })).status, 400);
    assert.equal(db.data.coachingSessions.find((s) => s.id === 'one1').coachNotes.length, 4000, '被拒絕的請求不改動既有內容');
    const cleared = await ag.patch('/api/coach/sessions/one1').send({ coachNotes: '', nextFocus: '' }).expect(200);
    assert.equal(cleared.body.session.coachNotes, '');
  });

  test('一起送主題與超長筆記：整筆不改（主題也不能偷偷改掉）', async () => {
    const { coach, db, login } = await setup();
    await (await login(coach)).patch('/api/coach/sessions/one1').send({ title: '新主題', coachNotes: '字'.repeat(4001) }).expect(400);
    assert.equal(db.data.coachingSessions.find((s) => s.id === 'one1').title, '一對一');
  });

  test('notesUpdatedAt 只在筆記或下次焦點真的有變時更新；稽核只記欄位名稱，不記筆記內容', async () => {
    const { coach, db, login } = await setup();
    const ag = await login(coach);
    await ag.patch('/api/coach/sessions/one1').send({ coachNotes: SECRET }).expect(200);
    const t1 = db.data.coachingSessions.find((s) => s.id === 'one1').notesUpdatedAt;
    await new Promise((r) => setTimeout(r, 5));
    await ag.patch('/api/coach/sessions/one1').send({ coachNotes: SECRET, title: '只改了主題' }).expect(200);
    assert.equal(db.data.coachingSessions.find((s) => s.id === 'one1').notesUpdatedAt, t1, '筆記沒變就不動時間');
    await ag.patch('/api/coach/sessions/one1').send({ nextFocus: '新的焦點' }).expect(200);
    assert.notEqual(db.data.coachingSessions.find((s) => s.id === 'one1').notesUpdatedAt, t1);
    const logs = db.data.auditLog.filter((e) => e.action === 'update_coaching_session');
    assert.ok(logs.some((e) => e.fields.includes('coachNotes')));
    assert.ok(!JSON.stringify(db.data.auditLog).includes(SECRET), '稽核紀錄裡沒有筆記內容');
  });

  test('封存班唯讀：改筆記回 409', async () => {
    const { coach, db, login } = await setup();
    const g = db.data.groups.find((x) => x.id === 'g1');
    g.archivedAt = iso(Date.now()); g.archivedReason = 'closed_by_coach';
    const r = await (await login(coach)).patch('/api/coach/sessions/one1').send({ coachNotes: '封存後' });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'GROUP_ARCHIVED');
  });
});

describe('教練筆記：學員與報告都看不到', () => {
  test('學員打「我的反思／會談」端點、送出反思，整份回應都不含筆記與下次焦點', async () => {
    const { coach, a, login } = await setup();
    await (await login(coach)).patch('/api/coach/sessions/one1').send({ coachNotes: SECRET, nextFocus: '機密的下次焦點' }).expect(200);
    const ag = await login(a);
    const mine = await ag.get('/api/reflections').expect(200);
    const text = JSON.stringify(mine.body);
    assert.ok(text.includes('一對一'), '學員看得到會談本身');
    assert.ok(!text.includes(SECRET) && !text.includes('機密的下次焦點'));
    assert.ok(!/coachNotes|nextFocus|notesUpdatedAt/.test(text), '欄位名稱也不會出現');
    const put = await ag.put('/api/reflections/one1').send({ insight: '收穫', action: '行動', rating: 4 }).expect(200);
    assert.ok(!/coachNotes|nextFocus|機密/.test(JSON.stringify(put.body)));
  });

  test('班級總覽（含班級報告用的 coachingSummary）不含筆記內容', async () => {
    const { coach, login } = await setup();
    const ag = await login(coach);
    await ag.patch('/api/coach/sessions/one1').send({ coachNotes: SECRET }).expect(200);
    const g = await ag.get('/api/coach/groups/g1').expect(200);
    assert.ok(!JSON.stringify(g.body).includes(SECRET));
    assert.ok(g.body.coachingSummary, '彙總還在');
  });

  test('「下載我的資料」不含教練筆記（但含自己的反思）', async () => {
    const { coach, a, db, login } = await setup();
    await (await login(coach)).patch('/api/coach/sessions/one1').send({ coachNotes: SECRET, nextFocus: '機密的下次焦點' }).expect(200);
    await (await login(a)).put('/api/reflections/one1').send({ insight: '我的收穫', action: '我的行動', rating: 5 }).expect(200);
    const dump = JSON.stringify(exportUserData(db, db.data.users.find((u) => u.id === a.id)));
    assert.ok(dump.includes('我的收穫'));
    assert.ok(!dump.includes(SECRET) && !dump.includes('機密的下次焦點'));
    assert.ok(!/coachNotes|nextFocus/.test(dump));
  });
});

describe('教練筆記：學員刪除帳號', () => {
  test('一對一會談：筆記與下次焦點清空；團隊會談：筆記保留，只移除他的參與紀錄', async () => {
    const { coach, a, db, login } = await setup();
    const ag = await login(coach);
    await ag.patch('/api/coach/sessions/one1').send({ coachNotes: SECRET, nextFocus: '一對一的下次焦點' }).expect(200);
    await ag.patch('/api/coach/sessions/team1').send({ coachNotes: '團隊的筆記', nextFocus: '團隊的下次焦點' }).expect(200);
    purgeUser(db, db.data.users.find((u) => u.id === a.id));
    const one = db.data.coachingSessions.find((s) => s.id === 'one1');
    assert.equal(one.coachNotes, undefined);
    assert.equal(one.nextFocus, undefined);
    assert.equal(one.notesUpdatedAt, undefined);
    assert.ok(!JSON.stringify(db.data).includes(SECRET), '資料庫裡不再有那段筆記');
    const team = db.data.coachingSessions.find((s) => s.id === 'team1');
    assert.equal(team.coachNotes, '團隊的筆記');
    assert.equal(team.nextFocus, '團隊的下次焦點');
    assert.ok(!team.participantIds.includes(a.id));
  });

  test('別的學員刪帳號，不影響與他無關的一對一筆記', async () => {
    const { coach, b, db, login } = await setup();
    await (await login(coach)).patch('/api/coach/sessions/one1').send({ coachNotes: SECRET }).expect(200);
    purgeUser(db, db.data.users.find((u) => u.id === b.id));
    assert.equal(db.data.coachingSessions.find((s) => s.id === 'one1').coachNotes, SECRET);
  });
});
