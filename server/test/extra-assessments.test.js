import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { POLICY_VERSION } from '../src/lib/policy.js';

// 一班多份問卷（docs/PROJECT_LAYER.md 第 4 節）：附加的一般評量用 surveyGroupId 歸屬，
// 不寫 groupId，所以不會混進主要評量的完成率與分數。
const PW = 'abcdef12';
const result = (total) => ({ total, maxScore: 160, percent: 50, level: { label: '一般' }, dimensions: [{ id: 'D', name: 'D', score: 20, max: 40, percent: 50, average: 2.5, rating: { label: '一般' } }] });

async function setup() {
  const db = createDb(':memory:'); const passwordHash = await hashPassword(PW);
  const mk = (k, role) => { const u = { id: randomUUID(), name: `名${k}`, email: `${k}@b.co`, role, passwordHash, createdAt: new Date().toISOString(), consent: { version: POLICY_VERSION } }; db.data.users.push(u); return u; };
  const u = { c1: mk('c1', 'coach'), c2: mk('c2', 'coach'), amy: mk('amy', 'user'), bob: mk('bob', 'user') };
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  db.data.groups = [
    { id: 'g1', name: '甲班', assessmentId: 'ai-competency', coachId: u.c1.id, memberIds: [u.amy.id, u.bob.id], startDate: '2026-01-01' },
    { id: 'g2', name: '乙班', assessmentId: 'disc', coachId: u.c2.id, memberIds: [], startDate: '2026-01-01' },
  ];
  const login = async (who) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: who.email, password: PW }).expect(200); return ag; };
  const s = { db, u, c1: await login(u.c1), c2: await login(u.c2), amy: await login(u.amy) };
  s.attach = (ids = ['disc']) => s.c1.put('/api/coach/groups/g1').send({ extraAssessmentIds: ids }).expect(200);
  s.submit = (total = 80, extra = {}) => s.amy.post('/api/submissions').send({ assessmentId: 'disc', raterType: 'self', answers: {}, result: result(total), ...extra });
  s.view = (ag = s.c1, id = 'disc') => ag.get(`/api/coach/groups/g1/extra/${id}`);
  s.card = async () => (await s.amy.get('/api/assessments').expect(200)).body.assessments.find((a) => a.id === 'disc');
  return s;
}

describe('一班多份問卷', () => {
  test('只能掛一般評量；主要評量、嚴格隱私、已停用的都擋掉', async () => {
    const x = await setup();
    x.db.data.assessments.forEach((a) => { if (['leadership-compass', 'succession-intent'].includes(a.id)) a.enabled = true; });
    x.db.data.assessments.find((a) => a.id === 'archetype').enabled = false;
    for (const id of ['leadership-9d', 'leadership-360-70']) Object.assign(x.db.data.assessments.find((a) => a.id === id), { retired: true, enabled: false });
    const g = (await x.attach(['disc', 'ai-competency', 'leadership-compass', 'succession-intent', 'archetype', 'leadership-9d', 'ai-course-post', 'nope'])).body.group;
    assert.deepEqual(g.extraAssessmentIds, ['disc', 'ai-course-post']);
    const list = (await x.c1.get('/api/assessments').expect(200)).body.assessments;
    assert.deepEqual(list.filter((a) => a.attachable).map((a) => a.id).sort(), ['ai-competency', 'disc']);
  });

  test('作答前告訴學員是哪個班指定的；以本班名義只算一次，之後重做是自己的', async () => {
    const x = await setup();
    assert.equal((await x.card()).requestedBy, undefined);
    await x.attach();
    assert.deepEqual((await x.card()).requestedBy, ['甲班']);
    const first = (await x.submit(80).expect(201)).body.submission;
    assert.equal(first.groupId, null); assert.equal(first.surveyGroupId, 'g1');
    assert.equal((await x.card()).requestedBy, undefined);
    const again = (await x.submit(99).expect(201)).body.submission;
    assert.equal(again.surveyGroupId, undefined);
    const v = (await x.view().expect(200)).body;
    assert.deepEqual(v.submissions.map((s) => s.result.total), [80]);
    assert.equal(v.members.length, 2);
    assert.equal(v.submissions[0].answers, undefined);
  });

  test('掛上之前自己做的不顯示；不混進主要評量', async () => {
    const x = await setup();
    await x.submit(11).expect(201);
    await x.attach();
    assert.deepEqual((await x.view().expect(200)).body.submissions, []);
    await x.submit(22).expect(201);
    const detail = (await x.c1.get('/api/coach/groups/g1').expect(200)).body;
    assert.equal(detail.submissions.length, 0);
    const pre = detail.group.stageProgress ?? null;
    assert.ok(!JSON.stringify(pre).includes('"done":1'));
    assert.deepEqual((await x.c1.get('/api/coach/overview').expect(200)).body.submissions.map((s) => s.result.total), [22]);
  });

  test('越權：別的教練、沒掛的評量都拿不到；後來加入的別班不會認領這筆', async () => {
    const x = await setup();
    await x.attach();
    await x.submit(33).expect(201);
    await x.view(x.c2).expect(403);
    await x.view(x.amy).expect(403);
    await x.view(x.c1, 'archetype').expect(404);
    await x.view(x.c1, 'ai-course-post').expect(404);
    x.db.data.groups[1].memberIds = [x.u.amy.id];
    assert.equal((await x.c2.get('/api/coach/groups/g2').expect(200)).body.submissions.length, 0);
    assert.deepEqual((await x.c2.get('/api/coach/overview').expect(200)).body.submissions, []);
    assert.deepEqual((await x.c2.get(`/api/submissions/ratee/${x.u.amy.id}`).expect(200)).body.submissions, []);
    // 拿掉附加後，教練就看不到
    await x.attach([]);
    await x.view().expect(404);
    assert.deepEqual((await x.c1.get('/api/coach/overview').expect(200)).body.submissions, []);
  });

  test('同一份也是另一班的主要評量：一律算那個班，附加的班拿不到，也不提示', async () => {
    const x = await setup();
    x.db.data.groups[1].memberIds = [x.u.amy.id];
    await x.attach();
    assert.equal((await x.card()).requestedBy, undefined);
    const s = (await x.submit(1).expect(201)).body.submission;
    assert.equal(s.groupId, 'g2'); assert.equal(s.surveyGroupId, undefined);
    assert.deepEqual((await x.view().expect(200)).body.submissions, []);
    await x.submit(3).expect(409);
  });

  test('班級還沒開放時擋下；封存後不能再用、評語也擋', async () => {
    const x = await setup();
    await x.attach();
    x.db.data.groups[0].startDate = '2999-01-01';
    await x.submit(1).expect(403);
    assert.equal((await x.card()).requestedBy, undefined);
    x.db.data.groups[0].startDate = '2026-01-01';
    const sub = (await x.submit(1).expect(201)).body.submission;
    await x.c1.post('/api/coach/groups/g1/archive').send({});
    x.db.data.groups[0].archivedAt ??= new Date().toISOString();
    await x.view().expect(409);
    await x.c1.post(`/api/submissions/${sub.id}/comment`).send({ text: '評語' }).expect(409);
  });

  test('專案頁列出每份問卷各自的完成人數', async () => {
    const x = await setup();
    await x.attach();
    await x.submit(1).expect(201);
    const g = (await x.c1.get('/api/coach/projects').expect(200)).body.unassigned.groups[0];
    assert.equal(g.completed, 0);
    assert.deepEqual(g.extras.map((e) => [e.assessmentId, e.completed]), [['disc', 1]]);
  });
});
