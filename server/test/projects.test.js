import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { purgeUser, exportUserData } from '../src/lib/accountDeletion.js';
import { purgeGroup, archiveGroup } from '../src/lib/groupArchive.js';

// 專案層（docs/PROJECT_LAYER.md 第一階段）：專案可有多位教練，但班級仍只有負責教練與管理員看得到。
beforeEach(() => { process.env.ENGAGEMENT_ENABLED = 'true'; });
afterEach(() => { delete process.env.ENGAGEMENT_ENABLED; });
const PW = 'abcdef12';

async function setup() {
  const db = createDb(':memory:'); const passwordHash = await hashPassword(PW);
  const mk = (key, role) => { const u = { id: randomUUID(), name: `名${key}`, email: `${key}@b.co`, role, passwordHash, createdAt: new Date().toISOString() }; db.data.users.push(u); return u; };
  const u = { admin: mk('admin', 'admin'), c1: mk('c1', 'coach'), c2: mk('c2', 'coach'), c3: mk('c3', 'coach'), amy: mk('amy', 'user'), bob: mk('bob', 'user') };
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  db.data.groups = [
    { id: 'g1', name: '一班', assessmentId: 'ai-competency', coachId: u.c1.id, memberIds: [u.amy.id, u.bob.id] },
    { id: 'g2', name: '二班祕密', assessmentId: 'disc', coachId: u.c2.id, memberIds: [u.bob.id] },
  ];
  db.data.submissions.push({ id: 's1', userId: u.amy.id, rateeId: u.amy.id, raterType: 'self', assessmentId: 'ai-competency', groupId: 'g1', createdAt: new Date().toISOString(), result: { total: 61 } });
  db.data.engagementSurveys = [{ id: 'sv1', orgName: '甲公司', title: '一期', coachId: u.c2.id, startDate: '2027-01-01', endDate: '2027-01-31', bank: { version: '1', items: [], open: [] } }];
  const login = async (who) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: who.email, password: PW }).expect(200); return ag; };
  const [a, c1, c2, c3, amy] = [await login(u.admin), await login(u.c1), await login(u.c2), await login(u.c3), await login(u.amy)];
  return { db, app, u, a, c1, c2, c3, amy };
}
const list = async (ag) => (await ag.get('/api/coach/projects').expect(200)).body;

describe('專案層', () => {
  test('學員與未登入不能用；教練建立後只有自己在內', async () => {
    const x = await setup();
    await request(x.app).get('/api/coach/projects').expect(401);
    await x.amy.get('/api/coach/projects').expect(403);
    await x.c1.post('/api/coach/projects').send({ name: '  ' }).expect(400);
    const p = (await x.c1.post('/api/coach/projects').send({ name: '客戶甲 2027', clientName: '客戶甲', coachIds: [x.u.c2.id] }).expect(201)).body.project;
    assert.deepEqual(p.coaches.map((c) => c.id), [x.u.c1.id], '教練不能指定別人');
    assert.equal((await list(x.c1)).projects.length, 1);
    assert.equal((await list(x.c2)).projects.length, 0);
    assert.equal((await list(x.a)).projects.length, 1);
    assert.ok(x.db.data.auditLog.some((e) => e.action === 'create_project'));
  });

  test('加教練只有管理員能做；不在專案裡的人一律 404', async () => {
    const x = await setup();
    const id = (await x.c1.post('/api/coach/projects').send({ name: 'P' }).expect(201)).body.project.id;
    await x.c1.patch(`/api/coach/projects/${id}`).send({ coachIds: [x.u.c1.id, x.u.c2.id] }).expect(403);
    await x.c2.patch(`/api/coach/projects/${id}`).send({ name: '改' }).expect(404);
    await x.c2.put(`/api/coach/projects/${id}/groups/g2`).expect(404);
    await x.a.patch(`/api/coach/projects/${id}`).send({ coachIds: [x.u.c1.id, x.u.amy.id] }).expect(400);
    await x.a.patch(`/api/coach/projects/${id}`).send({ coachIds: [x.u.c1.id, x.u.c2.id] }).expect(200);
    assert.equal((await list(x.c2)).projects[0].coaches.length, 2);
    assert.equal((await list(x.c1)).coaches, undefined, '教練拿不到全部教練名單');
    assert.ok((await list(x.a)).coaches.some((c) => c.id === x.u.c3.id));
    await x.c1.delete(`/api/coach/projects/${id}`).expect(403);
  });

  test('多位教練各看各的班與調查；只能放自己的班', async () => {
    const x = await setup();
    const id = (await x.a.post('/api/coach/projects').send({ name: 'P', coachIds: [x.u.c1.id, x.u.c2.id] }).expect(201)).body.project.id;
    await x.c1.put(`/api/coach/projects/${id}/groups/g2`).expect(404);
    await x.c1.put(`/api/coach/projects/${id}/surveys/sv1`).expect(404);
    await x.c1.put(`/api/coach/projects/${id}/groups/g1`).expect(200);
    await x.c2.put(`/api/coach/projects/${id}/groups/g2`).expect(200);
    await x.c2.put(`/api/coach/projects/${id}/surveys/sv1`).expect(200);
    const mine = (await list(x.c1)).projects[0];
    assert.deepEqual(mine.groups.map((g) => [g.id, g.learners, g.completed]), [['g1', 2, 1]]);
    assert.equal(mine.surveys.length, 0);
    assert.ok(!JSON.stringify(await list(x.c1)).includes('祕密'));
    const leaked = [];
    JSON.stringify(await list(x.c1), (k, v) => { if (['result', 'total', 'score', 'average', 'dimensions'].includes(k) || v === 61) leaked.push(k); return v; });
    assert.deepEqual(leaked, [], '不帶分數');
    const all = (await list(x.a)).projects[0];
    assert.equal(all.groups.length, 2); assert.equal(all.surveys.length, 1);
    await x.c2.delete(`/api/coach/projects/${id}/groups/g1`).expect(404);
    await x.c1.delete(`/api/coach/projects/${id}/groups/g1`).expect(200);
    assert.equal(x.db.data.groups[0].projectId, undefined);
    const free = await list(x.c1); assert.deepEqual(free.unassigned.groups.map((g) => g.id), ['g1']);
  });

  test('封存班不能移動；刪專案只解除關聯；敬業度關閉時不出現調查', async () => {
    const x = await setup();
    const id = (await x.c1.post('/api/coach/projects').send({ name: 'P' }).expect(201)).body.project.id;
    archiveGroup(x.db, x.db.data.groups[0], { reason: 'closed_by_coach' });
    await x.c1.put(`/api/coach/projects/${id}/groups/g1`).expect(409);
    await x.c2.put(`/api/coach/projects/${id}/surveys/sv1`).expect(404);
    await x.a.put(`/api/coach/projects/${id}/groups/g2`).expect(200);
    await x.a.put(`/api/coach/projects/${id}/surveys/sv1`).expect(200);
    delete process.env.ENGAGEMENT_ENABLED;
    assert.equal((await list(x.a)).projects[0].surveys.length, 0);
    await x.a.put(`/api/coach/projects/${id}/surveys/sv1`).expect(404);
    await x.a.delete(`/api/coach/projects/${id}`).expect(200);
    assert.equal(x.db.data.projects.length, 0);
    assert.equal(x.db.data.groups[1].projectId, undefined);
    assert.equal(x.db.data.engagementSurveys[0].projectId, undefined);
    assert.equal(x.db.data.groups.length, 2);
  });

  test('教練刪帳號移出專案；下載資料列出參與的專案名稱', async () => {
    const x = await setup();
    await x.a.post('/api/coach/projects').send({ name: 'P', coachIds: [x.u.c1.id, x.u.c2.id] }).expect(201);
    assert.deepEqual(exportUserData(x.db, x.u.c1).projects, ['P']);
    purgeUser(x.db, x.u.c1);
    assert.deepEqual(x.db.data.projects[0].coachIds, [x.u.c2.id]);
    purgeGroup(x.db, 'g2', { deleteSubmissions: true });
  });
});
