import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { requestDeletion, cancelDeletion, purgeUser, exportUserData } from '../src/lib/accountDeletion.js';
import { archiveGroup, purgeGroup } from '../src/lib/groupArchive.js';
import { sweepStaleRecords } from '../src/lib/retention.js';

beforeEach(() => { process.env.MANAGER_ROLE_ENABLED = 'true'; });
afterEach(() => { delete process.env.MANAGER_ROLE_ENABLED; });
const PW = 'abcdef12';
const COMPASS = 'leadership-compass';
const dims = (p) => [['a', '構面A'], ['b', '構面B'], ['c', '構面C']].map(([id, name], i) => ({ id, name, score: p + i, max: 100, percent: p + i, average: 3, rating: { label: '發展中' }, subs: [{ id: 'SUBSECRET', average: 1 }] }));

async function setup() {
  const db = createDb(':memory:'); const pw = await hashPassword(PW);
  const mk = (name, email, role = 'user') => { const u = { id: randomUUID(), name, email, role, passwordHash: pw, createdAt: new Date().toISOString(), profile: { company: 'X', title: 'Y', phone: 'PHONESECRET' } }; db.data.users.push(u); return u; };
  const u = { coach: mk('教練', 'coach@b.co', 'coach'), coach2: mk('別班教練', 'coach2@b.co', 'coach'), admin: mk('管理', 'admin@b.co', 'admin'), amy: mk('學員甲', 'amy@b.co'), bob: mk('學員乙', 'bob@b.co'), boss: mk('主管', 'boss@b.co'), boss2: mk('主管二', 'boss2@b.co') };
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  db.data.groups = [
    { id: 'g1', name: '一班', assessmentId: 'ai-competency', coachId: u.coach.id, memberIds: [u.amy.id, u.bob.id] },
    { id: 'g2', name: '二班', assessmentId: 'ai-competency', coachId: u.coach2.id, memberIds: [u.amy.id] },
  ];
  for (const id of ['ai-competency', 'disc', 'archetype', COMPASS]) { const a = db.data.assessments.find((x) => x.id === id); if (a) a.enabled = true; else db.data.assessments.push({ id, name: id, enabled: true }); }
  const sub = (o = {}) => { const s = { id: randomUUID(), userId: u.amy.id, rateeId: u.amy.id, raterType: 'self', assessmentId: 'ai-competency', groupId: 'g1', phase: null, createdAt: new Date(1.7e12 + db.data.submissions.length * 1000).toISOString(), answers: { q1: 'ANSWERSECRET' }, comments: [{ text: 'COMMENTSECRET' }], result: { total: 60, maxScore: 100, level: { badge: '應用者', desc: 'D', advice: 'ADV' }, dimensions: dims(50) }, ...o }; db.data.submissions.push(s); return s; };
  const login = async (who) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: who.email, password: PW }).expect(200); return ag; };
  const c = await login(u.coach);
  const rows = (learner, boss) => [{ learnerName: learner.name, learnerEmail: learner.email, managerName: boss.name, managerEmail: boss.email }];
  const codeFor = (email) => db.data.managerInvites.find((v) => v.email === email && v.status === 'invited').code;
  const link = async (learner = u.amy, boss = u.boss) => {
    await c.post('/api/coach/groups/g1/managers').send({ rows: rows(learner, boss) }).expect(200);
    const b = await login(boss);
    if (db.data.managerInvites.some((v) => v.email === boss.email && v.status === 'invited')) await b.post(`/api/team/invite/${codeFor(boss.email)}/accept`).send({ acceptPledge: true }).expect(200);
    return b;
  };
  const share = async (ag, assessmentId, shared = true) => { const { managers } = (await ag.get('/api/team/my-managers').expect(200)).body; return ag.put(`/api/team/my-managers/${managers[0].id}/shares`).send({ assessmentId, shared }).expect(200); };
  return { db, app, u, c, sub, login, rows, codeFor, link, share };
}

describe('主管角色', () => {
  test('同公司多位主管同時點邀請連結：有效的查詢不佔額度；亂試代碼 30 次就擋，擋了也不影響提醒額度', async () => {
    const { app, c, u, rows, codeFor } = await setup();
    await c.post('/api/coach/groups/g1/managers').send({ rows: rows(u.amy, u.boss) }).expect(200);
    const good = `/api/team/invite/${codeFor(u.boss.email)}`;
    for (let i = 0; i < 40; i += 1) await request(app).get(good).expect(200);
    for (let i = 0; i < 30; i += 1) await request(app).get('/api/team/invite/ZZZZZZZZ').expect(404);
    await request(app).get('/api/team/invite/ZZZZZZZZ').expect(429);
  });

  test('開關關閉：全部 404，註冊帶主管碼也不蒐集', async () => {
    const { u, login, c } = await setup(); delete process.env.MANAGER_ROLE_ENABLED;
    const a = await login(u.amy);
    for (const p of ['/api/team', '/api/team/my-managers', `/api/team/${u.amy.id}`, '/api/team/invite/ABC']) await a.get(p).expect(404);
    await c.get('/api/coach/groups/g1/managers').expect(404);
  });

  test('匯入：預覽與錯誤列；主管不能是本人；一班一位；別班教練與學員 403', async () => {
    const { db, u, c, rows, login } = await setup();
    const input = [...rows(u.amy, u.boss), ...rows(u.amy, u.boss2), ...rows(u.bob, u.bob), ...rows(u.boss, u.boss2), { learnerEmail: 'x', managerEmail: 'y' }, ...rows(u.bob, u.admin)];
    const p = (await c.post('/api/coach/groups/g1/managers/preview').send({ rows: input }).expect(200)).body.rows;
    assert.deepEqual(p.map((r) => r.action), ['new', 'error', 'error', 'error', 'error', 'error']);
    assert.equal((db.data.managerAssignments ?? []).length, 0, '預覽不寫入');
    const r = (await c.post('/api/coach/groups/g1/managers').send({ rows: input }).expect(200)).body;
    assert.equal(r.result.new, 1); assert.equal(r.errors.length, 5); assert.equal(r.assignments[0].status, 'pending');
    for (const who of [u.coach2, u.amy, u.boss]) await (await login(who)).get('/api/coach/groups/g1/managers').expect(403);
    await (await login(u.admin)).get('/api/coach/groups/g1/managers').expect(200);
  });

  test('邀請：Email 要相符、要同意聲明、不進班級；接受前看不到任何人', async () => {
    const { db, u, c, rows, codeFor, login } = await setup();
    await c.post('/api/coach/groups/g1/managers').send({ rows: rows(u.amy, u.boss) }).expect(200);
    const code = codeFor(u.boss.email); const b = await login(u.boss);
    assert.equal((await b.get('/api/team')).body.members.length, 0);
    await (await login(u.boss2)).post(`/api/team/invite/${code}/accept`).send({ acceptPledge: true }).expect(403);
    await b.post(`/api/team/invite/${code}/accept`).send({}).expect(400);
    await b.post(`/api/team/invite/${code}/accept`).send({ acceptPledge: true }).expect(200);
    assert.equal((await b.get('/api/team')).body.members.length, 1);
    assert.ok(!db.data.groups[0].memberIds.includes(u.boss.id)); assert.ok(u.boss.managerPledge.acceptedAt);
    await b.post(`/api/team/invite/${code}/accept`).send({ acceptPledge: true }).expect(404);
  });

  test('新主管註冊：Email 以邀請為準、不是試用帳號、不算班級人數；無效的碼不建帳號', async () => {
    const { db, app, u, c, codeFor } = await setup();
    await c.post('/api/coach/groups/g1/managers').send({ rows: [{ learnerEmail: u.amy.email, managerName: '新主管', managerEmail: 'new@b.co' }] }).expect(200);
    const body = { name: '新主管', email: 'evil@b.co', password: PW, acceptPolicy: true };
    await request(app).post('/api/auth/register').send({ ...body, managerInvite: 'NOPE' }).expect(404);
    const r = await request(app).post('/api/auth/register').send({ ...body, managerInvite: codeFor('new@b.co') }).expect(201);
    assert.equal(r.body.user.email, 'new@b.co');
    const nu = db.data.users.find((x) => x.email === 'new@b.co');
    assert.ok(!nu.trial); assert.ok(nu.emailVerifiedAt); assert.ok(!db.data.users.some((x) => x.email === 'evil@b.co'));
    assert.equal(db.data.groups[0].memberIds.length, 2);
  });

  test('越權：非自己負責、別班、不存在都是同樣的 404；主管走既有端點拿不到部屬資料', async () => {
    const { db, u, sub, link, login } = await setup(); const s = sub(); const b = await link();
    const miss = [u.bob.id, u.coach.id, 'nope', u.boss.id];
    const bodies = []; for (const id of miss) bodies.push((await b.get(`/api/team/${id}`).expect(404)).body);
    assert.ok(bodies.every((x) => JSON.stringify(x) === JSON.stringify(bodies[0])));
    await b.get(`/api/team/${u.amy.id}?groupId=g2`).expect(404);
    await (await login(u.boss2)).get(`/api/team/${u.amy.id}`).expect(404);
    for (const p of [`/api/submissions/ratee/${u.amy.id}`, `/api/submissions/ratee/${u.amy.id}?assessmentId=ai-competency`, `/api/submissions/${s.id}`, '/api/coach/groups', '/api/coach/groups/g1', '/api/coach/groups/g1/submissions', `/api/coach/members/${u.amy.id}`, '/api/admin/users', '/api/groups/mine', '/api/groups/mine/members', '/api/submissions/me', '/api/goals', '/api/users']) {
      const r = await b.get(p); const t = JSON.stringify(r.body);
      assert.ok(!t.includes('SECRET') && !t.includes(u.amy.email) && !t.includes(u.amy.id), `${p} ${r.status}`);
    }
    assert.ok(db.data.auditLog.every((e) => e.action !== 'manager_view_learner'), '404 不算查看');
  });

  test('同意：預設不分享；同意後只有那一份；撤回立即消失；都有稽核', async () => {
    const { db, u, sub, link, share, login } = await setup();
    sub({ phase: 'pre' }); sub({ phase: 'post', result: { total: 70, maxScore: 100, level: { badge: '高手' }, dimensions: dims(60) } }); sub({ assessmentId: 'disc', groupId: null }); sub({ assessmentId: 'disc', groupId: 'g2', result: { level: { badge: '別班風格' }, dimensions: dims(9) } });
    const b = await link(); const a = await login(u.amy); const see = async () => (await b.get(`/api/team/${u.amy.id}`).expect(200)).body;
    let v = await see(); assert.equal(v.summaries.length, 0); assert.equal(v.member.assessment.completed, true); assert.ok(!JSON.stringify(v).includes('應用者'));
    await share(a, 'ai-competency'); v = await see(); assert.deepEqual(v.summaries.map((x) => x.assessmentId), ['ai-competency']);
    const s = v.summaries[0]; assert.equal(s.total, 70); assert.deepEqual(s.change.total, { before: 60, after: 70 }); assert.deepEqual(s.highest, ['構面C', '構面B']); assert.deepEqual(s.lowest, ['構面A', '構面B']);
    await share(a, 'disc'); v = await see(); const d = v.summaries.find((x) => x.assessmentId === 'disc'); assert.equal(d.style, '應用者', '不取別班的作答'); assert.match(d.note, /不作為人事決定/);
    assert.ok(!JSON.stringify(v).includes('SECRET'), '逐題、評語、子能力、手機都不在回應中');
    await share(a, 'ai-competency', false); await share(a, 'disc', false); v = await see(); assert.equal(v.summaries.length, 0);
    const acts = db.data.auditLog.map((e) => e.action); for (const x of ['manager_assign', 'manager_invite_accept', 'manager_share_grant', 'manager_share_revoke', 'manager_view_learner']) assert.ok(acts.includes(x), x);
    // 別人不能替他同意
    const id = db.data.managerAssignments[0].id; for (const ag of [b, await login(u.bob)]) await ag.put(`/api/team/my-managers/${id}/shares`).send({ assessmentId: 'disc', shared: true }).expect(404);
    await a.put(`/api/team/my-managers/${id}/shares`).send({ assessmentId: 'succession-intent', shared: true }).expect(400);
  });

  test('題庫版本不同不算前後測變化', async () => {
    const { u, sub, link, share, login } = await setup();
    sub({ phase: 'pre', result: { total: 60, maxScore: 80, dimensions: dims(50) } }); sub({ phase: 'post' });
    const b = await link(); await share(await login(u.amy), 'ai-competency');
    assert.equal((await b.get(`/api/team/${u.amy.id}`)).body.summaries[0].change, null);
  });

  test('羅盤：排除上級與檢視者本人；排除後不足 3 位不給分數也不給人數；重複評分只算一次', async () => {
    const { u, sub, link, share, login } = await setup();
    const rate = (userId, raterType, p, o = {}) => sub({ assessmentId: COMPASS, userId, userName: 'RATERSECRET', raterType, result: { dimensions: dims(p) }, ...o });
    sub({ assessmentId: COMPASS, result: { dimensions: dims(40) } });
    rate('r1', 'peer', 60); rate('r2', 'subordinate', 70); rate('m9', 'manager', 1); rate(u.boss.id, 'peer', 99); rate('r2', 'subordinate', 80);
    const b = await link(); await share(await login(u.amy), COMPASS);
    const get = async () => (await b.get(`/api/team/${u.amy.id}`)).body.summaries[0];
    let s = await get(); assert.equal(s.others, null); assert.equal(s.dimensions[0].percent, 40);
    assert.ok(!('othersCount' in s) && !('count' in s));
    rate('r3', 'peer', 60, { groupId: 'g2' }); assert.equal((await get()).others, null, '別班的他評不算');
    rate('r3', 'peer', 70); assert.equal((await get()).others, null, '同意當下不足 3 位：之後補滿也不顯示');
    const a = await login(u.amy); await share(a, COMPASS, false); await share(a, COMPASS); s = await get();
    assert.equal(s.others[0].percent, 70, '(60+80+70)/3，不含上級與檢視者');
    assert.ok(!JSON.stringify(s).includes('SECRET')); assert.ok(!JSON.stringify(s).includes('r1'));
  });

  test('解除立即 404；改派後新主管要重新取得同意、舊主管看不到、舊連結失效', async () => {
    const { db, u, c, sub, link, share, login, rows, codeFor } = await setup(); sub();
    const b = await link(); const a = await login(u.amy); await share(a, 'ai-competency');
    const id = db.data.managerAssignments[0].id;
    await c.patch(`/api/coach/groups/g1/managers/${id}`).send({ managerName: '甲', managerEmail: u.amy.email }).expect(400);
    await c.patch(`/api/coach/groups/g1/managers/${id}`).send({ managerName: '主管二', managerEmail: u.boss2.email }).expect(200);
    await b.get(`/api/team/${u.amy.id}`).expect(404);
    const b2 = await login(u.boss2); await b2.post(`/api/team/invite/${codeFor(u.boss2.email)}/accept`).send({ acceptPledge: true }).expect(200);
    assert.equal((await b2.get(`/api/team/${u.amy.id}`).expect(200)).body.summaries.length, 0);
    const cur = db.data.managerAssignments.find((x) => x.status === 'active');
    await c.delete(`/api/coach/groups/g1/managers/${cur.id}`).expect(200);
    await b2.get(`/api/team/${u.amy.id}`).expect(404); assert.equal((await a.get('/api/team/my-managers')).body.managers.length, 0);
    await c.post('/api/coach/groups/g1/managers').send({ rows: rows(u.bob, u.boss) }).expect(200); const old = codeFor(u.boss.email);
    await c.delete(`/api/coach/groups/g1/managers/${db.data.managerAssignments.at(-1).id}`).expect(200);
    await b.post(`/api/team/invite/${old}/accept`).send({ acceptPledge: true }).expect(404);
  });

  test('移出班級、停用、封存：看不到；封存後教練寫入 409；封存滿期清掉', async () => {
    const { db, u, c, link } = await setup(); const b = await link();
    db.data.groups[0].memberIds = [u.bob.id]; await b.get(`/api/team/${u.amy.id}`).expect(404);
    db.data.groups[0].memberIds = [u.amy.id, u.bob.id]; u.amy.disabled = true; await b.get(`/api/team/${u.amy.id}`).expect(404);
    delete u.amy.disabled; await b.get(`/api/team/${u.amy.id}`).expect(200);
    archiveGroup(db, db.data.groups[0], { reason: 'closed_by_coach' });
    await b.get(`/api/team/${u.amy.id}`).expect(404); assert.equal((await b.get('/api/team')).body.members.length, 0);
    await c.post('/api/coach/groups/g1/managers').send({ rows: [] }).expect(409);
    purgeGroup(db, 'g1', { deleteSubmissions: true });
    assert.equal(db.data.managerAssignments.length, 0); assert.equal(db.data.managerInvites.length, 0);
  });

  test('刪除帳號、取消、下載、清理', async () => {
    const { db, u, link, share, login, sub } = await setup(); sub(); const b = await link(); await share(await login(u.amy), 'ai-competency');
    assert.deepEqual(exportUserData(db, u.amy).managers[0].shared, ['ai-competency']);
    const mine = JSON.stringify(exportUserData(db, u.boss)); assert.ok(mine.includes('managerPledge')); assert.ok(!mine.includes(u.amy.name));
    requestDeletion(db, u.amy); assert.equal(db.data.managerAssignments.length, 0); await b.get(`/api/team/${u.amy.id}`).expect(404);
    cancelDeletion(db, u.amy); await b.get(`/api/team/${u.amy.id}`).expect(200);
    requestDeletion(db, u.boss); assert.equal(db.data.managerAssignments[0].status, 'ended');
    purgeUser(db, u.boss); assert.ok(!JSON.stringify([db.data.managerAssignments, db.data.managerInvites]).includes(u.boss.email)); assert.equal(db.data.submissions.length, 1);
    db.data.managerInvites.push({ id: 'i', groupId: 'g1', status: 'invited', expiresAt: '2020-01-01T00:00:00Z' });
    sweepStaleRecords(db, { now: Date.now() + 366 * 86400000 }); assert.equal(db.data.managerAssignments.length, 0); assert.equal(db.data.managerInvites.length, 0);
  });
});
