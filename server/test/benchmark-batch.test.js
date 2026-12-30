import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';

const PW = 'abcdef12';
const result = (total) => ({ total, maxScore: 240, dimensions: [{ id: 'a', name: '構面', score: 3, max: 5, percent: 60, rating: { label: '發展中' } }] });

async function setup() {
  const db = createDb(':memory:'); const passwordHash = await hashPassword(PW);
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const mk = (id, role = 'user') => db.data.users.push({ id, name: id, email: `${id}@b.co`, role, passwordHash, createdAt: new Date().toISOString() });
  for (let i = 0; i < 14; i += 1) mk(`u${i}`);
  mk('coach', 'coach');
  db.data.assessments.find((a) => a.id === 'ai-competency').enabled = true;
  const group = (id, memberIds, extra = {}) => ({ id, name: id, assessmentId: 'disc', coachId: 'coach', memberIds, ...extra });
  db.data.groups = [group('g1', ['u1', 'u2']), group('g2', ['u3']), group('g3', ['u1', 'u4'], { archivedAt: new Date().toISOString() })];
  let clock = 1.7e12;
  const add = (userId, total) => { clock += 1000; db.data.submissions.push({ id: `s${clock}`, userId, rateeId: userId, raterType: 'self', assessmentId: 'ai-competency', createdAt: new Date(clock).toISOString(), result: result(total) }); };
  const login = async (id) => { const a = request.agent(app); await a.post('/api/auth/login').send({ email: `${id}@b.co`, password: PW }).expect(200); return a; };
  return { db, add, login };
}

describe('全站常模分批更新：不能從前後差異認出剛完成的人', () => {
  test('滿 3 人先公布；之後要有 5 位不同的人新作答才更新', async () => {
    const { add, login } = await setup(); const a = await login('u0');
    const totals = async () => (await a.get('/api/assessments/ai-competency/benchmark').expect(200)).body.totals;
    add('u1', 100); add('u2', 110); assert.deepEqual(await totals(), []);
    add('u3', 120); assert.deepEqual(await totals(), [100, 110, 120]);
    for (let i = 4; i <= 7; i += 1) { add(`u${i}`, 100 + i); assert.deepEqual(await totals(), [100, 110, 120]); }
    add('u8', 108); assert.equal((await totals()).length, 8);
    add('u9', 109); assert.equal((await totals()).length, 8);
  });

  test('同一個人重做很多次只算一位，不能用自己的作答湊滿一批', async () => {
    const { add, login } = await setup(); const a = await login('u0');
    const get = async () => (await a.get('/api/assessments/ai-competency/benchmark').expect(200)).body;
    ['u1', 'u2', 'u3'].forEach((u, i) => add(u, 100 + i));
    for (let i = 0; i < 6; i += 1) add('u0', 50 + i);
    add('u4', 177);
    assert.deepEqual((await get()).totals, [100, 101, 102]);
    ['u5', 'u6', 'u7'].forEach((u) => add(u, 130)); // u0、u4–u7 共 5 位
    const after = await get();
    assert.equal(after.count, 8); assert.ok(after.totals.includes(55)); assert.ok(!after.totals.includes(50)); // 每人只取最新一筆
  });
});

describe('一般 360° 他評要和受評者同班', () => {
  const rate = (agent, rateeId) => agent.post('/api/submissions').send({ assessmentId: 'ai-competency', rateeId, raterType: 'peer', result: result(120), answers: {} });
  test('同班可以；別班、沒有班級、已封存的班、不存在的人、評自己都不行，而且回應相同', async () => {
    const { db, login } = await setup();
    await rate(await login('u1'), 'u2').then((r) => assert.equal(r.status, 201));
    const count = db.data.submissions.length;
    for (const [rater, ratee] of [['u1', 'u3'], ['u5', 'u2'], ['u1', 'u4'], ['u1', 'nobody'], ['u1', 'u1']]) {
      const r = await rate(await login(rater), ratee);
      assert.equal(r.status, 403, `${rater}→${ratee}`); assert.equal(r.body.code, 'NOT_SAME_GROUP');
    }
    assert.equal(db.data.submissions.length, count);
  });
});
