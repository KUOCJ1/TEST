import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { applyRateeThreshold, pooledResult } from '../src/lib/rateePrivacy.js';

// DEF-009：受評者本人呼叫 GET /submissions/ratee/:自己 時，他評人數不足不得回傳個別分數（網路回應也不行）。
// 規則與前端 planVisibility 相同：他評合計 < 3 位整份隱藏；某一類 < 3 位不單獨回個別結果。

const JWT_SECRET = 'test-secret-please-change';
const AI = 'ai-competency';
const COMPASS = 'leadership-compass';

function result(avg, assessmentId = AI) {
  return {
    total: avg * 10, assessmentId,
    dimensions: [{ id: 'd1', index: 1, name: '構面', subtitle: 'D', color: '#111', score: avg * 4, max: 20, percent: Math.round((avg / 5) * 100), average: avg, rating: { label: '熟練' },
      subs: [{ id: 's1', name: '子', average: avg }] }],
  };
}

async function setup({ peers = 0, subs = 0, managers = 0, assessmentId = AI } = {}) {
  const db = createDb(':memory:');
  const pw = await hashPassword('abcdef12');
  const mk = (name, email, role = 'user') => ({ id: randomUUID(), name, email, role, passwordHash: pw });
  const admin = mk('管理員', 'admin@b.co', 'admin');
  const coach = mk('教練', 'coach@b.co', 'coach');
  const ratee = mk('受評者', 'ratee@b.co');
  const raters = [];
  const add = (n, type) => { for (let i = 0; i < n; i += 1) raters.push({ user: mk(`${type}${i}`, `${type}${i}@b.co`), type }); };
  add(peers, 'peer'); add(subs, 'subordinate'); add(managers, 'manager');
  db.data.users.push(admin, coach, ratee, ...raters.map((r) => r.user));
  const group = {
    id: randomUUID(), name: '班', coachId: coach.id, assessmentId,
    memberIds: [ratee.id, ...raters.map((r) => r.user.id)],
    startDate: '2020-01-01', endDate: '2020-02-01', publishedAt: '2020-02-02', pendingMembers: [],
  };
  db.data.groups.push(group);
  const base = { assessmentId, groupId: group.id, phase: 'pre' };
  db.data.submissions.push({ id: randomUUID(), userId: ratee.id, userName: ratee.name, rateeId: ratee.id, raterType: 'self', ...base, createdAt: '2020-01-09T10:00:00.000Z', result: result(4, assessmentId) });
  // 每位評分者一個不同的分數（2、3、4、5…），方便從回應裡辨認有沒有洩漏
  const scores = [];
  raters.forEach((r, i) => {
    const avg = 2 + (i % 4) + 0.5;
    scores.push(avg);
    db.data.submissions.push({ id: randomUUID(), userId: r.user.id, userName: r.user.name, rateeId: ratee.id, raterType: r.type, ...base, createdAt: `2020-01-1${i}T10:00:00.000Z`, result: result(avg, assessmentId) });
  });
  const app = createApp({ db, jwtSecret: JWT_SECRET });
  const login = async (email) => { const a = request.agent(app); await a.post('/api/auth/login').send({ email, password: 'abcdef12' }); return a; };
  const agents = { ratee: await login('ratee@b.co'), coach: await login('coach@b.co'), admin: await login('admin@b.co') };
  const get = async (who, id = ratee.id) => (await agents[who].get(`/api/submissions/ratee/${id}?assessmentId=${assessmentId}`)).body.submissions;
  return { db, app, ratee, raters, scores, get };
}

const others = (subs) => subs.filter((s) => s.raterType !== 'self');
const withResult = (subs) => others(subs).filter((s) => s.result);
const noIdentity = (body) => !/peer\d|subordinate\d|manager\d|@b\.co/.test(JSON.stringify(body).replace(/ratee@b\.co/g, ''));

describe('受評者本人：他評人數不足時，個別分數不在網路回應裡', () => {
  test('1 位同儕：沒有任何個別他評分數，也沒有逐題資料', async () => {
    const t = await setup({ peers: 1 });
    const subs = await t.get('ratee');
    assert.equal(others(subs).length, 1, '仍告知有 1 筆（給畫面用），但沒有內容');
    assert.equal(withResult(subs).length, 0);
    assert.ok(!JSON.stringify(subs).includes('"total":25'), '那位同儕的總分不在回應裡');
    assert.ok(others(subs).every((s) => s.answers === undefined && s.userId === 'anonymous'));
    assert.equal(subs.filter((s) => s.raterType === 'self').length, 1, '自評照舊');
  });

  test('2 位同儕：同樣沒有個別分數', async () => {
    const t = await setup({ peers: 2 });
    const subs = await t.get('ratee');
    assert.equal(others(subs).length, 2);
    assert.equal(withResult(subs).length, 0);
    const raw = JSON.stringify(subs);
    t.scores.forEach((avg) => assert.ok(!raw.includes(`"average":${avg}`), `平均 ${avg} 不應在回應裡`));
  });

  test('1 位同儕＋1 位部屬＋1 位主管（各類都不足、合計 3 位）：只回平均，個別分數還原不出來', async () => {
    const t = await setup({ peers: 1, subs: 1, managers: 1 });
    const subs = others(await t.get('ratee'));
    assert.equal(subs.length, 3);
    // 每位評分者拿到同一份平均，無法分辨誰是誰
    const totals = new Set(subs.map((s) => s.result.total));
    assert.equal(totals.size, 1);
    const expectedMean = Math.round((t.scores.reduce((a, b) => a + b, 0) / 3) * 10);
    assert.equal([...totals][0], expectedMean);
    t.scores.forEach((avg) => assert.ok(!JSON.stringify(subs).includes(`"total":${avg * 10}`) || avg * 10 === expectedMean));
  });

  test('3 位同儕：行為與原本一致（個別匿名項目都在、含分數）', async () => {
    const t = await setup({ peers: 3 });
    const subs = await t.get('ratee');
    const o = others(subs);
    assert.equal(o.length, 3);
    assert.equal(withResult(subs).length, 3);
    assert.deepEqual(o.map((s) => s.result.total).sort(), t.scores.map((a) => a * 10).sort());
    assert.ok(o.every((s) => /^anon-/.test(s.userId) && s.userName === '匿名' && s.answers === undefined));
    assert.ok(noIdentity(subs));
  });

  test('3 位同儕＋1 位主管：同儕照舊個別項目；落單的主管不單獨回（併入平均）', async () => {
    const t = await setup({ peers: 3, managers: 1 });
    const subs = others(await t.get('ratee'));
    // planVisibility：同儕 3 位單獨呈現後，剩下的主管只有 1 位 → 同儕被併入合計，全部一起只回平均
    const totals = new Set(subs.map((s) => s.result.total));
    assert.equal(totals.size, 1, '剩餘 1 位會被相減還原，所以全部只回同一份平均');
  });

  test('3 位同儕＋3 位部屬：兩類都單獨呈現，個別項目照舊', async () => {
    const t = await setup({ peers: 3, subs: 3 });
    const subs = others(await t.get('ratee'));
    assert.equal(subs.length, 6);
    assert.equal(withResult(subs).length, 6);
    assert.equal(new Set(subs.map((s) => s.result.total)).size > 1, true);
  });
});

describe('匿名評分者代號：每位各自一個，不可還原', () => {
  test('5 位同儕：每位一個不同的代號，不是帳號，也不含帳號；同一位受評者內固定', async () => {
    const t = await setup({ peers: 5 });
    const first = others(await t.get('ratee'));
    assert.equal(first.length, 5);
    const codes = first.map((s) => s.userId);
    assert.equal(new Set(codes).size, 5, '五位各有各的代號');
    const realIds = t.raters.map((r) => r.user.id);
    assert.ok(codes.every((c) => /^anon-[A-Za-z0-9_-]{12}$/.test(c) && !realIds.includes(c)));
    assert.ok(!realIds.some((id) => JSON.stringify(first).includes(id)), '回應裡完全沒有評分者帳號');
    const second = others(await t.get('ratee'));
    assert.deepEqual(second.map((s) => s.userId).sort(), [...codes].sort(), '再查一次代號不變');
  });

  test('同一位評分者評兩位受評者：代號不同（不能跨受評者比對）', async () => {
    const t = await setup({ peers: 3 });
    const { db } = t;
    const other = { id: randomUUID(), name: '另一位受評者', email: 'ratee2@b.co', role: 'user', passwordHash: db.data.users.find((u) => u.id === t.ratee.id).passwordHash };
    db.data.users.push(other);
    const g = db.data.groups[0];
    g.memberIds.push(other.id);
    const base = { assessmentId: AI, groupId: g.id, phase: 'pre', createdAt: '2020-01-10T10:00:00.000Z' };
    db.data.submissions.push({ id: randomUUID(), userId: other.id, userName: other.name, rateeId: other.id, raterType: 'self', ...base, result: result(4) });
    t.raters.forEach((r) => db.data.submissions.push({ id: randomUUID(), userId: r.user.id, userName: r.user.name, rateeId: other.id, raterType: 'peer', ...base, result: result(3) }));
    const a = await t.get('ratee');
    const agent2 = (await import('supertest')).default.agent(t.app);
    await agent2.post('/api/auth/login').send({ email: 'ratee2@b.co', password: 'abcdef12' });
    const b = (await agent2.get(`/api/submissions/ratee/${other.id}?assessmentId=${AI}`)).body.submissions;
    const codesA = others(a).map((s) => s.userId);
    const codesB = others(b).map((s) => s.userId);
    assert.equal(codesA.length, 3);
    assert.equal(codesB.length, 3);
    assert.ok(codesA.every((c) => !codesB.includes(c)));
  });

  test('教練與管理員看到的仍是真實姓名與帳號（不受影響）', async () => {
    const t = await setup({ peers: 3 });
    const o = others(await t.get('coach'));
    assert.deepEqual(o.map((s) => s.userName).sort(), ['peer0', 'peer1', 'peer2']);
    assert.ok(o.every((s) => !/^anon-/.test(s.userId)));
  });
});

describe('教練與管理員：可見範圍不變', () => {
  for (const who of ['coach', 'admin']) {
    test(`${who} 查同一位受評者（1 位同儕）：仍看得到個別分數與評分者姓名`, async () => {
      const t = await setup({ peers: 1 });
      const subs = await t.get(who);
      const o = others(subs);
      assert.equal(o.length, 1);
      assert.ok(o[0].result, '有分數');
      assert.equal(o[0].userName, 'peer0', '非羅盤：教練與管理員看得到評分者姓名');
      assert.equal(o[0].result.total, t.scores[0] * 10);
    });
  }
});

describe('領導力羅盤：嚴格隱私行為不變', () => {
  test('1 位同儕：本人仍然什麼他評都拿不到（既有行為）', async () => {
    const t = await setup({ peers: 1, assessmentId: COMPASS });
    const subs = await t.get('ratee');
    assert.equal(others(subs).length, 0);
  });
  test('3 位同儕：本人拿到彙整項目（aggregate）而不是個別分數', async () => {
    const t = await setup({ peers: 3, assessmentId: COMPASS });
    const o = others(await t.get('ratee'));
    assert.ok(o.length > 0 && o.every((s) => s.aggregate === true));
  });
});

describe('純函式', () => {
  const sub = (type, i, avg) => ({ id: `${type}${i}`, assessmentId: AI, rateeId: 'r', raterType: type, userId: `${type}${i}`, createdAt: `2020-01-0${i + 1}T00:00:00Z`, result: result(avg) });
  test('平均後，前端對全部評分者取等權重平均的結果與原本相同', () => {
    const rows = [sub('peer', 1, 2), sub('subordinate', 1, 3), sub('manager', 1, 5)];
    const out = applyRateeThreshold(rows);
    const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
    assert.equal(mean(out.map((s) => s.result.dimensions[0].average)), mean(rows.map((s) => s.result.dimensions[0].average)));
    assert.equal(mean(out.map((s) => s.result.dimensions[0].subs[0].average)), mean(rows.map((s) => s.result.dimensions[0].subs[0].average)));
  });
  test('人數不足時只回空殼（沒有 result、時間與逐題資料）', () => {
    const out = applyRateeThreshold([sub('peer', 1, 4), sub('peer', 2, 4)]);
    assert.ok(out.every((s) => s.suppressed === true && !s.result && !s.createdAt && !s.answers));
  });
  test('同一位評分者送出兩次：空殼只留最新一筆（人數才算得準）', () => {
    const old = { ...sub('peer', 1, 3), id: 'old', createdAt: '2020-01-01T00:00:00Z' };
    const latest = { ...sub('peer', 1, 5), id: 'new', createdAt: '2020-01-05T00:00:00Z' };
    const out = applyRateeThreshold([old, latest]);
    assert.equal(out.length, 1);
    assert.equal(out[0].id, 'hidden-new');
  });
  test('自評與嚴格隱私題庫原樣放過', () => {
    const self = { id: 's', assessmentId: AI, raterType: 'self', userId: 'u', result: result(4) };
    const compass = { ...sub('peer', 1, 3), assessmentId: COMPASS };
    const out = applyRateeThreshold([self, compass], (a) => a === COMPASS);
    assert.equal(out[0], self);
    assert.equal(out[1], compass);
  });
  test('pooledResult 不沿用某位評分者的等級', () => {
    const a = { ...result(2), level: { badge: 'A' } };
    const b = { ...result(4), level: { badge: 'B' } };
    assert.equal(pooledResult([a, b]).level, undefined);
  });
});
