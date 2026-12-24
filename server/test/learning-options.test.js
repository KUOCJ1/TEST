import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import request from 'supertest';
import { randomUUID } from 'node:crypto';

// S1：班級可選學習發展方式。沒勾延伸閱讀＝伺服器也不呼叫第二大腦（用假的第二大腦計次）。
let hits = 0;
const brain = http.createServer((_q, r) => { hits += 1; r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ articles: [{ title: '文章', url: 'https://brain.example/x', category: '人才策略' }] })); });
let createApp; let createDb; let hashPassword; let sendNoGoalNudges; let buildWorkbench;
before(async () => {
  await new Promise((r) => { brain.listen(0, '127.0.0.1', r); });
  process.env.BRAIN_API_BASE_URL = `http://127.0.0.1:${brain.address().port}`;
  ({ createApp } = await import('../src/app.js')); ({ createDb } = await import('../src/db.js')); ({ hashPassword } = await import('../src/auth.js'));
  ({ sendNoGoalNudges } = await import('../src/lib/autoReminders.js')); ({ buildWorkbench } = await import('../src/lib/coachWorkbench.js'));
});
after(() => brain.close());

const DAY = 86400000;
async function setup() {
  hits = 0;
  const db = createDb(':memory:');
  const pw = await hashPassword('abcdef12');
  const mk = (name, role = 'user') => ({ id: randomUUID(), name, email: `${name}@b.co`, role, passwordHash: pw, createdAt: new Date().toISOString(), profile: { company: 'X', title: 'Y' } });
  const coach = mk('coach', 'coach'); const coach2 = mk('coach2', 'coach'); const amy = mk('amy'); const bob = mk('bob'); const cat = mk('cat');
  db.data.users.push(coach, coach2, amy, bob, cat);
  const group = { id: 'g1', name: '班', assessmentId: 'ai-competency', coachId: coach.id, memberIds: [amy.id, bob.id, cat.id], createdAt: new Date().toISOString() };
  db.data.groups = [group, { ...group, id: 'g2', name: '別班', coachId: coach2.id, memberIds: [amy.id] }];
  const sub = (id, u, groupId, ago, over = {}) => ({ id, userId: u.id, rateeId: u.id, assessmentId: 'ai-competency', groupId, raterType: 'self', phase: 'pre', result: { total: 100 }, createdAt: new Date(Date.now() - ago * DAY).toISOString(), ...over });
  db.data.submissions.push(sub('s1', amy, 'g1', 3), sub('s0', amy, null, 30), sub('b1', bob, null, 3), sub('c1', cat, 'g1', 3));
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const login = async (u) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }).expect(200); return ag; };
  return { db, group, coach, coach2, amy, bob, cat, login };
}
const opts = async (ag, q = '') => (await ag.get(`/api/learning-options?assessmentId=ai-competency${q}`).expect(200)).body;
const DIM = 'communication';
const M = (o = {}) => ({ title: '教材', url: 'https://example.com/a', note: '一句話', ...o });

describe('學習發展方式', () => {
  test('既有班級與沒有班級：維持現狀（自備教材關）', async () => {
    const { amy, bob, login } = await setup();
    const want = { options: { reading: true, practice: true, goals: true, materials: false }, materials: [] };
    assert.deepEqual(await opts(await login(amy)), want);
    assert.deepEqual(await opts(await login(bob)), want);
  });

  test('教練設定後，依「該筆結果所屬班級」生效；別筆與沒班級的不受影響', async () => {
    const { coach, amy, login } = await setup();
    const c = await login(coach); const a = await login(amy);
    await c.put('/api/coach/groups/g1').send({ learningOptions: { goals: false, materials: true }, materials: [M()] }).expect(200);
    const cur = await opts(a);
    assert.deepEqual(cur.options, { reading: true, practice: true, goals: false, materials: true });
    assert.equal(cur.materials[0].title, '教材');
    const old = await opts(a, '&submissionId=s0');
    assert.equal(old.options.goals, true); assert.deepEqual(old.materials, []);
  });

  test('沒勾延伸閱讀：不呼叫第二大腦；勾了才呼叫', async () => {
    const { coach, amy, login } = await setup();
    const c = await login(coach); const a = await login(amy);
    await c.put('/api/coach/groups/g1').send({ learningOptions: { reading: false } }).expect(200);
    const off = await a.get(`/api/learning-resources?assessmentId=ai-competency&dimensionId=${DIM}`).expect(200);
    assert.deepEqual(off.body.byDimension, []); assert.equal(hits, 0);
    await c.put('/api/coach/groups/g1').send({ learningOptions: { reading: true } }).expect(200);
    const on = await a.get(`/api/learning-resources?assessmentId=ai-competency&dimensionId=${DIM}`).expect(200);
    assert.equal(on.body.byDimension[0].articles.length, 1); assert.equal(hits, 1);
  });

  test('教材驗證：20 筆上限、只收 https、標題必填、不收帶帳密的網址；不合格整筆不存', async () => {
    const { db, coach, login } = await setup();
    const c = await login(coach);
    const put = (materials) => c.put('/api/coach/groups/g1').send({ materials });
    await put(Array.from({ length: 20 }, () => M())).expect(200);
    for (const bad of [Array.from({ length: 21 }, () => M()), [M({ url: 'http://a.com' })], [M({ url: 'javascript:alert(1)' })], [M({ url: 'https://u:p@a.com' })], [M({ url: 'x' })], [M({ title: ' ' })], [M({ note: 'x'.repeat(121) })], 'x', [null]]) await put(bad).expect(400);
    await c.put('/api/coach/groups/g1').send({ learningOptions: { reading: 'no' } }).expect(400);
    assert.equal(db.data.groups[0].materials.length, 20);
    assert.ok(db.data.auditLog.some((l) => l.action === 'set_group_learning'));
  });

  test('權限：別班教練與學員不能改；封存班 409；別人的 submissionId 查不到設定；離開班級的人看不到教材', async () => {
    const { db, group, coach, coach2, amy, cat, login } = await setup();
    await (await login(coach2)).put('/api/coach/groups/g1').send({ learningOptions: { reading: false } }).expect(403);
    const a = await login(amy);
    await a.put('/api/coach/groups/g1').send({ learningOptions: { reading: false } }).expect(403);
    const c = await login(coach);
    await c.put('/api/coach/groups/g1').send({ learningOptions: { goals: false, materials: true }, materials: [M()] }).expect(200);
    assert.deepEqual(await opts(a, '&submissionId=c1'), { options: { reading: true, practice: true, goals: true, materials: false }, materials: [] });
    const mine = (await a.get('/api/groups/mine')).body.groups.find((g) => g.id === 'g1');
    assert.equal(mine.materials, undefined);
    db.data.groups[0].memberIds = [amy.id];
    assert.deepEqual((await opts(await login(cat))).materials, []);
    db.data.groups[0].archivedAt = new Date().toISOString();
    await c.put('/api/coach/groups/g1').send({ learningOptions: { goals: true } }).expect(409);
    const archived = await opts(a);
    assert.equal(archived.options.goals, false); assert.deepEqual(archived.materials, []);
  });

  test('關閉發展目標：不催「還沒設定目標」（自動信、工作台、手動提醒）；舊目標照常讀得到', async () => {
    const { db, group, coach, amy, login } = await setup();
    db.data.goals = [{ id: 'goal1', userId: amy.id, assessmentId: 'ai-competency', text: '舊目標', actions: [], createdAt: new Date().toISOString() }];
    const c = await login(coach);
    const sent = [];
    const createSender = () => async (m) => { sent.push(m.to); return { ok: true }; };
    await c.put('/api/coach/groups/g1').send({ learningOptions: { goals: false } }).expect(200);
    await sendNoGoalNudges(db, { createSender, configured: true, now: Date.now() + 2 * DAY });
    assert.ok(!sent.includes('cat@b.co')); assert.ok(sent.includes('bob@b.co'), '沒有班級的人維持現狀');
    const r = await c.post('/api/coach/groups/g1/remind-goals');
    assert.ok([409, 503].includes(r.status));
    const row = JSON.stringify(buildWorkbench(db, coach.id, {}) ?? {});
    assert.ok(!/"noGoal":[1-9]/.test(row), row.slice(0, 300));
    assert.equal((await (await login(amy)).get('/api/goals')).body.goals.length, 1);
    assert.equal(group.learningOptions, undefined, 'PUT 以新物件取代');
  });
});

describe('沒有班級的作答：沿用進行中班級', () => {
  const at = (n) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10); const on = { startDate: at(-5), endDate: at(5) };
  test('班級關掉延伸閱讀，班外自做的結果也不顯示；伺服器也不查第二大腦', async () => {
    const { db, bob, login } = await setup(); Object.assign(db.data.groups[0], on, { learningOptions: { reading: false, materials: true }, materials: [{ id: 'm', title: 'T', url: 'https://a.b/', note: '', dimensionId: null }] }); const b = await login(bob);
    const r = await opts(b, '&submissionId=b1'); assert.equal(r.options.reading, false); assert.equal(r.materials.length, 1);
    await b.get(`/api/learning-resources?assessmentId=ai-competency&dimensionId=${DIM}`).expect(200); assert.equal(hits, 0);
  });
  test('多班任一班開放就顯示；已截止、封存、還沒開始、已離開的班不算；都沒有就維持現狀', async () => {
    const { db, group, amy, bob, login } = await setup(); const off = { learningOptions: { reading: false, goals: false } }; const [g1, g2] = db.data.groups; Object.assign(g1, on, off); Object.assign(g2, on, { learningOptions: { reading: true, goals: false }, memberIds: [amy.id, bob.id] });
    const b = await login(bob); let o = (await opts(b)).options; assert.deepEqual([o.reading, o.goals, o.practice], [true, false, true]);
    g2.endDate = at(-2); assert.equal((await opts(b)).options.reading, false, '只剩 g1');
    for (const change of [{ endDate: at(-2) }, { startDate: at(2) }, { archivedAt: new Date().toISOString() }, { memberIds: [amy.id] }]) { Object.assign(g1, on, { archivedAt: undefined, memberIds: [amy.id, bob.id] }, change); assert.equal((await opts(b)).options.reading, true, JSON.stringify(Object.keys(change))); }
    assert.equal(group.id, 'g1');
  });
  test('有班級的作答仍只看那一班', async () => { const { db, amy, login } = await setup(); Object.assign(db.data.groups[0], on, { learningOptions: { reading: false } }); Object.assign(db.data.groups[1], on, { learningOptions: { reading: true } }); assert.equal((await opts(await login(amy), '&submissionId=s1')).options.reading, false); });
});
