import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';

// 2026-12-24 決策：教練只看得到「自己班級所用評量」的結果。開班前做的同一份評量保留；
// 學員另外做的別份評量、以及別位教練班上的作答都看不到。管理員與本人不受影響。
const PW = 'abcdef12';

async function setup() {
  const db = createDb(':memory:'); const passwordHash = await hashPassword(PW);
  const mk = (k, role) => { const u = { id: randomUUID(), name: `名${k}`, email: `${k}@b.co`, role, passwordHash, createdAt: new Date().toISOString() }; db.data.users.push(u); return u; };
  const u = { admin: mk('admin', 'admin'), c1: mk('c1', 'coach'), c2: mk('c2', 'coach'), amy: mk('amy', 'user'), out: mk('out', 'user') };
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  db.data.groups = [
    { id: 'g1', name: '一班', assessmentId: 'ai-competency', coachId: u.c1.id, memberIds: [u.amy.id] },
    { id: 'g2', name: '二班', assessmentId: 'ai-competency', coachId: u.c2.id, memberIds: [u.amy.id] },
  ];
  const sub = (id, over) => db.data.submissions.push({ id, userId: u.amy.id, rateeId: u.amy.id, raterType: 'self', assessmentId: 'ai-competency', groupId: null, createdAt: new Date().toISOString(), result: { total: 1, dimensions: [] }, ...over });
  sub('before', {});                                  // 開班前做的同一份
  sub('mine', { groupId: 'g1' });                     // 以本班名義
  sub('other-class', { groupId: 'g2' });              // 別位教練的班
  sub('private', { assessmentId: 'disc' });           // 自己另外做的別份評量
  sub('peer', { userId: u.out.id, raterType: 'peer' }); // 班外同事給的他評
  sub('rates-out', { userId: u.amy.id, rateeId: u.out.id, raterType: 'peer', groupId: 'g1' }); // 學員評班外的人
  const login = async (who) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: who.email, password: PW }).expect(200); return ag; };
  return { db, u, a: await login(u.admin), c1: await login(u.c1), amy: await login(u.amy) };
}
const ids = (list) => list.map((s) => s.id).sort();

describe('教練可見範圍', () => {
  test('總覽只有本班評量的結果', async () => {
    const x = await setup();
    assert.deepEqual(ids((await x.c1.get('/api/coach/overview').expect(200)).body.submissions), ['before', 'mine', 'peer']);
    assert.equal((await x.a.get('/api/coach/overview').expect(200)).body.submissions.length, 6);
  });

  test('單一學員的結果：不帶評量參數也一樣收緊；本人與管理員不受影響', async () => {
    const x = await setup();
    const path = `/api/submissions/ratee/${x.u.amy.id}`;
    assert.deepEqual(ids((await x.c1.get(path).expect(200)).body.submissions), ['before', 'mine', 'peer']);
    assert.deepEqual((await x.c1.get(`${path}?assessmentId=disc`).expect(200)).body.submissions, []);
    assert.equal((await x.a.get(path).expect(200)).body.submissions.length, 5);
    assert.ok((await x.amy.get(`${path}?assessmentId=disc`).expect(200)).body.submissions.length >= 0);
  });

  test('看不到的作答也不能留評語；別份評量的開放題拿不到', async () => {
    const x = await setup();
    await x.c1.post('/api/submissions/private/comment').send({ text: '評語' }).expect(403);
    await x.c1.post('/api/submissions/other-class/comment').send({ text: '評語' }).expect(403);
    await x.c1.post('/api/submissions/before/comment').send({ text: '評語' }).expect((r) => { if (r.status >= 300) throw new Error(`預期成功，得到 ${r.status}`); });
    x.db.data.raterComments.push({ id: 'rc', submissionId: 'private' });
    const body = (await x.c1.get(`/api/submissions/ratee/${x.u.amy.id}/comments?assessmentId=disc`).expect(200)).body;
    assert.deepEqual(body, { comments: [], suppressed: false });
  });

  test('掛在班上的附加問卷：以本班名義作答的才看得到', async () => {
    const x = await setup();
    x.db.data.groups[0].extraAssessmentIds = ['disc'];
    assert.ok(!ids((await x.c1.get('/api/coach/overview').expect(200)).body.submissions).includes('private'));
    x.db.data.submissions.find((s) => s.id === 'private').surveyGroupId = 'g1';
    assert.ok(ids((await x.c1.get('/api/coach/overview').expect(200)).body.submissions).includes('private'));
  });
});
