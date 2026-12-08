import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { buildResult } from '../../src/survey/utils/scoring.js';
import { getAssessment } from '../../src/survey/data/assessments/index.js';
import { syncRetiredAssessments, retiredIdsFromEnv } from '../src/lib/retired.js';

const PW = 'abcdef12';
const clear = () => { delete process.env.RETIRED_ASSESSMENT_IDS; };
afterEach(clear);

async function boot(role = 'user') {
  const db = createDb(':memory:');
  db.data.users.push({ id: 'u1', name: '學員', email: 'u@b.co', role, passwordHash: await hashPassword(PW) });
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email: 'u@b.co', password: PW });
  return { db, app, agent };
}

describe('題庫下架（RETIRED_ASSESSMENT_IDS）', () => {
  test('沒設定＝完全不影響；設定後標記 retired、強制停用，資料保留', () => {
    const db = createDb(':memory:');
    assert.deepEqual(syncRetiredAssessments(db, {}).ids, []);
    assert.equal(db.data.assessments.find((a) => a.id === 'leadership-9d').enabled, true);
    db.data.submissions.push({ id: 's1', userId: 'u1', assessmentId: 'leadership-9d', createdAt: new Date().toISOString() });
    const r = syncRetiredAssessments(db, { RETIRED_ASSESSMENT_IDS: ' leadership-9d , leadership-360-70 ' });
    assert.deepEqual(r.ids.sort(), ['leadership-360-70', 'leadership-9d']);
    for (const id of r.ids) {
      const a = db.data.assessments.find((x) => x.id === id);
      assert.equal(a.retired, true); assert.equal(a.enabled, false);
    }
    assert.equal(db.data.assessments.find((a) => a.id === 'disc').enabled, true, '其他題庫不受影響');
    assert.equal(db.data.submissions.length, 1, '作答資料保留');
    assert.deepEqual([...retiredIdsFromEnv({})], []);
  });

  test('從清單移除：retired 標記清掉，但不會自動重新啟用', () => {
    const db = createDb(':memory:');
    syncRetiredAssessments(db, { RETIRED_ASSESSMENT_IDS: 'leadership-9d' });
    syncRetiredAssessments(db, { RETIRED_ASSESSMENT_IDS: '' });
    const a = db.data.assessments.find((x) => x.id === 'leadership-9d');
    assert.equal(a.retired, undefined); assert.equal(a.enabled, false);
  });

  test('學員：評量清單看不到、不能作答、「我的作答」與自己的報告不再列出；其他題庫正常', async () => {
    process.env.RETIRED_ASSESSMENT_IDS = 'leadership-9d';
    const { db, agent } = await boot('user');
    db.data.submissions.push(
      { id: 's1', userId: 'u1', assessmentId: 'leadership-9d', raterType: 'self', createdAt: new Date().toISOString(), result: {} },
      { id: 's2', userId: 'u1', assessmentId: 'disc', raterType: 'self', createdAt: new Date().toISOString(), result: {} },
    );
    const list = (await agent.get('/api/assessments')).body.assessments.map((a) => a.id);
    assert.ok(!list.includes('leadership-9d')); assert.ok(list.includes('disc'));
    const l9d = getAssessment('leadership-9d');
    const result = buildResult(Object.fromEntries(l9d.ALL_QUESTIONS.map((q) => [q.id, 3])), l9d);
    const post = await agent.post('/api/submissions').send({ assessmentId: 'leadership-9d', result, answers: {} });
    assert.equal(post.status, 403); assert.equal(post.body.code, 'ASSESSMENT_DISABLED');
    assert.equal(db.data.submissions.length, 2, '沒有新增作答');
    const mine = (await agent.get('/api/submissions/me')).body.submissions.map((s) => s.id);
    assert.deepEqual(mine, ['s2']);
    assert.equal((await agent.get('/api/submissions/ratee/u1?assessmentId=leadership-9d')).status, 404);
  });

  test('管理員：看得到已下架標記、不能重新啟用；教練與管理員仍查得到資料（交接用）', async () => {
    process.env.RETIRED_ASSESSMENT_IDS = 'leadership-9d';
    const { agent } = await boot('admin');
    const a = (await agent.get('/api/admin/assessments')).body.assessments.find((x) => x.id === 'leadership-9d');
    assert.equal(a.retired, true); assert.equal(a.enabled, false);
    const enable = await agent.patch('/api/admin/assessments/leadership-9d').send({ enabled: true });
    assert.equal(enable.status, 409); assert.equal(enable.body.code, 'ASSESSMENT_RETIRED');
    assert.equal((await agent.patch('/api/admin/assessments/disc').send({ enabled: true })).status, 200);
    assert.equal((await agent.get('/api/submissions/ratee/u1?assessmentId=leadership-9d')).status, 200, '管理員查得到');
  });
});
