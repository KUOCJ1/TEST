import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { AI_ID, JOBS, FREQUENCY, NEEDS, cleanAiAnswers, pastedBand } from '../src/lib/aiIndividual.js';
import { COMPANY_MATURITY_SEED as SEED } from '../src/lib/companyMaturitySeed.js';
import { SHAREABLE } from '../src/lib/managerSummary.js';
import { PREP_EXCLUDED } from '../src/lib/coachPrep.js';
import { exportUserData } from '../src/lib/accountDeletion.js';
import { groupReportSummary } from '../src/routes/operator.js';
import { itemsOf } from '../src/lib/companyMaturity.js';

const DIMS = ['A', 'B', 'C', 'D', 'E', 'F']; const CM = '/api/admin/company-maturity';
const answersOf = (v, extra = {}) => ({ ...Object.fromEntries(DIMS.flatMap((d) => [1, 2, 3, 4].map((n) => [`${d}${n}`, n === 4 ? 6 - v : v]))), P1: '業務', P2: '幾乎每天', N1: ['行政文書與報告'], ...extra });
const resultOf = (v) => ({ total: v * 24, minScore: 24, maxScore: 120, percent: v * 20, itemVersion: '2026-12-25', assessmentId: AI_ID, level: { id: 'x', badge: 'x' }, dimensions: DIMS.map((id) => ({ id, name: id, average: v, percent: v * 20, score: v * 4, max: 20, rating: { label: 'x' } })) });

async function setup(n = 5, score = () => 3, extra = () => ({})) {
  const db = createDb(':memory:'); const pw = await hashPassword('abcdef12');
  const mk = (name, email, role = 'user', x = {}) => { const u = { id: randomUUID(), name, email, role, emailVerifiedAt: '2026-01-01T00:00:00Z', passwordHash: pw, createdAt: new Date().toISOString(), profile: { company: 'X', title: 'Y' }, ...x }; db.data.users.push(u); return u; };
  const admin = mk('管', 'admin@b.co', 'admin'); const coach = mk('教', 'c1@b.co', 'coach'); const coach2 = mk('別教', 'c2@b.co', 'coach'); const users = Array.from({ length: n }, (_, i) => mk(`員工${i}`, `u${i}@b.co`));
  const group = { id: 'g1', name: '班', coachId: coach.id, projectId: 'p1', memberIds: users.map((u) => u.id), assessmentId: AI_ID, createdAt: new Date().toISOString() }; db.data.groups.push(group);
  (db.data.projects ??= []).push({ id: 'p1', name: '示範專案', coachIds: [] });
  users.forEach((u, i) => db.data.submissions.push({ id: `s${i}`, userId: u.id, rateeId: u.id, raterType: 'self', assessmentId: AI_ID, groupId: 'g1', phase: 'pre', createdAt: '2026-12-01T00:00:00Z', answers: answersOf(score(i), extra(i)), result: resultOf(score(i)) }));
  db.data.assessments.find((a) => a.id === AI_ID).enabled = true;
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const login = async (u) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }).expect(200); return ag; };
  return { db, app, admin, coach, coach2, users, group, login, mk };
}
const exec = (db, v = 4, extra = {}) => { const r = { id: randomUUID(), userId: 'boss', status: 'submitted', version: 'full', g1: 'x', p1: '11–30', p2: '製造', answers: Object.fromEntries(itemsOf('full').map((i) => [i.id, i.reverse || i.reversed ? 6 - v : v])), n: { n1: ['財務會計與報表'], n2: [], n3: [], n4a: '3 個月', n4b: '未編列', n5: '秘密的五', n6: true }, submittedAt: '2026-12-02T00:00:00Z', projectId: 'p1', ...extra }; (db.data.companyMaturityResponses ??= []).push(r); return r; };
const noF4 = (body) => assert.ok(!/"F4"|"answers":\{/.test(JSON.stringify(body)), 'F4 或逐題作答外流');

describe('送出與登記', () => {
  test('登記為預設停用；N1 選項與企業版相同；試用帳號不能作答；不送 AI 備課', async () => {
    const db = createDb(':memory:'); assert.equal(db.data.assessments.find((a) => a.id === AI_ID).enabled, false); assert.deepEqual(NEEDS, SEED.needs.N1.options); assert.ok(PREP_EXCLUDED.has(AI_ID));
    const { login, mk } = await setup(1); const t = await login(mk('試', 't@b.co', 'user', { trial: true })); const r = await t.post('/api/submissions').send({ assessmentId: AI_ID, answers: answersOf(3), result: resultOf(3) }).expect(403); assert.equal(r.body.code, 'TRIAL_LOCKED');
  });
  test('缺題、選項不認得、超過 3 項都退回；只留認得的欄位', async () => {
    const { login, mk, db } = await setup(1); const u = await login(mk('新', 'n@b.co'));
    for (const bad of [{ P1: undefined }, { P2: '常常' }, { N1: [] }, { N1: NEEDS.slice(0, 4) }, { F4: 6 }, { A1: undefined }]) await u.post('/api/submissions').send({ assessmentId: AI_ID, answers: answersOf(3, bad), result: resultOf(3) }).expect(400).expect((r) => assert.equal(r.body.code, 'INVALID_ANSWERS'));
    await u.post('/api/submissions').send({ assessmentId: AI_ID, answers: answersOf(3, { x: 1 }), result: resultOf(3) }).expect(201); assert.equal(db.data.submissions.at(-1).answers.x, undefined);
    assert.equal(cleanAiAnswers(null), null); assert.equal(JOBS.length, 11); assert.equal(FREQUENCY.length, 4);
  });
});

describe('F4 不外流、客戶端 5 人門檻', () => {
  test('教練、管理員、同學、營運員、主管白名單：任何端點都沒有逐題作答；本人自己下載才有', async () => {
    const { db, login, admin, coach, users, group } = await setup(5, () => 3, () => ({ F4: 5 }));
    const c = await login(coach); const ad = await login(admin); const me = await login(users[0]);
    noF4((await c.get('/api/coach/groups/g1').expect(200)).body); noF4((await c.get('/api/coach/groups').expect(200)).body); noF4((await ad.get('/api/coach/groups/g1').expect(200)).body);
    noF4((await me.get('/api/submissions/me').expect(200)).body); noF4((await me.get(`/api/assessments/${AI_ID}/benchmark`).expect(200)).body); noF4((await c.get('/api/ai-individual/groups/g1/summary').expect(200)).body);
    noF4(groupReportSummary(db, group)); assert.ok(!SHAREABLE.includes(AI_ID)); await me.get('/api/ai-individual/groups/g1/summary').expect(404);
    assert.ok(JSON.stringify(exportUserData(db, users[0])).includes('"F4":5'));
  });
  test('4 人：班級彙總與營運員彙總都不給數字；5 人才給 F4，而且只有區間', async () => {
    const four = await setup(4); const c4 = await login4(four); assert.deepEqual((await c4.get('/api/ai-individual/groups/g1/summary')).body, { hidden: true, min: 5 }); assert.equal(groupReportSummary(four.db, four.group).phases.pre.available, false);
    const five = await setup(5, () => 3, (i) => ({ F4: i < 2 ? 4 : 1 })); const c5 = await login4(five); const { body } = await c5.get('/api/ai-individual/groups/g1/summary').expect(200);
    assert.equal(body.n, 5); assert.equal(body.pastedBand, '25–49%'); assert.equal(body.pastedPercent, undefined); assert.deepEqual(body.frequency.at(-1), { label: '幾乎每天', percent: 100 });
  });
  test('F4 區間：全部都有和差一個人分不出來，全部沒有和只有一個人也分不出來（5 人以上任何人數）', async () => {
    for (let n = 5; n <= 60; n += 1) { assert.equal(pastedBand(n, n), '75% 以上'); assert.equal(pastedBand(n - 1, n), '75% 以上'); assert.equal(pastedBand(0, n), '未滿 25%'); assert.equal(pastedBand(1, n), '未滿 25%'); }
    assert.deepEqual([[1, 4], [249, 1000], [1, 2], [499, 1000], [3, 4], [749, 1000]].map(([k, n]) => pastedBand(k, n)), ['25–49%', '未滿 25%', '50–74%', '25–49%', '75% 以上', '50–74%']);
    const bodyOf = async (k) => { const s = await setup(5, () => 3, (i) => ({ F4: i < k ? 5 : 1 })); return (await (await login4(s)).get('/api/ai-individual/groups/g1/summary').expect(200)).body; };
    assert.deepEqual(await bodyOf(5), await bodyOf(4)); assert.deepEqual(await bodyOf(0), await bodyOf(1));
  });
  test('職務別每類 5 人以上才列，只有人數、沒有分數', async () => {
    const s = await setup(9, () => 3, (i) => ({ P1: i < 5 ? '業務' : '品保' })); const { body } = await (await login4(s)).get('/api/ai-individual/groups/g1/summary');
    assert.deepEqual(body.jobs, [{ label: '業務', n: 5 }]); assert.ok(!JSON.stringify(body).includes('品保'));
  });
  test('權限：別班教練 404、未登入 401；封存班 409；測試帳號不計入', async () => {
    const s = await setup(5); await (await s.login(s.coach2)).get('/api/ai-individual/groups/g1/summary').expect(404); await request(s.app).get('/api/ai-individual/groups/g1/summary').expect(401);
    s.users[0].isTest = true; assert.equal((await (await login4(s)).get('/api/ai-individual/groups/g1/summary')).body.hidden, true);
    s.group.archivedAt = '2026-12-05T00:00:00Z'; await (await s.login(s.admin)).get('/api/ai-individual/groups/g1/summary').expect(409);
  });
  test('加入班級前做的（沒有班級歸屬、同一份主要評量）算進來；別班的不算；整班都是測試帳號時照算（示範用）', async () => {
    const s = await setup(5); delete s.db.data.submissions[0].groupId; const c = await login4(s); const get = async () => (await c.get('/api/ai-individual/groups/g1/summary')).body;
    assert.equal((await get()).n, 5); s.db.data.submissions[0].groupId = 'other'; assert.equal((await get()).hidden, true); s.db.data.submissions[0].groupId = 'g1';
    s.users.forEach((u) => { u.isTest = true; }); assert.equal((await get()).n, 5);
  });
  test('本人看同班平均：3 人以上才給；別人的作答 404', async () => {
    const two = await setup(2); assert.equal((await (await two.login(two.users[0])).get('/api/ai-individual/class-average/s0').expect(200)).body.dimensions, null);
    const three = await setup(3, (i) => i + 2); const me = await three.login(three.users[0]); const { body } = await me.get('/api/ai-individual/class-average/s0'); assert.deepEqual(body.dimensions[0], { id: 'A', percent: 60 }); await me.get('/api/ai-individual/class-average/s1').expect(404);
  });
});
const login4 = (s) => s.login(s.coach);

describe('公司對照報告', () => {
  const get = async (s) => (await (await s.login(s.admin)).get(`${CM}/projects/p1/comparison`).expect(200)).body.comparison;
  test('只有管理員；指派專案、移除、專案刪除時清掉；既有資料沒有 projectId', async () => {
    const s = await setup(5); const r = exec(s.db, 4, { projectId: undefined }); const ad = await s.login(s.admin); const c = await s.login(s.coach);
    await c.get(`${CM}/projects/p1/comparison`).expect(403); await c.put(`${CM}/responses/${r.id}/project`).send({ projectId: 'p1' }).expect(403); await (await s.login(s.users[0])).get(`${CM}/projects/p1/comparison`).expect(403);
    assert.equal((await get(s)).exec, null); await ad.put(`${CM}/responses/${r.id}/project`).send({ projectId: 'zz' }).expect(400); await ad.put(`${CM}/responses/${r.id}/project`).send({}).expect(400);
    await ad.put(`${CM}/responses/${r.id}/project`).send({ projectId: 'p1' }).expect(200); assert.ok((await get(s)).exec); assert.equal((await ad.get(`${CM}/responses`)).body.responses[0].projectId, 'p1');
    await ad.put(`${CM}/responses/${r.id}/project`).send({ projectId: null }).expect(200); assert.ok(!('projectId' in r)); r.projectId = 'p1'; await ad.delete('/api/coach/projects/p1').expect(200); assert.ok(!('projectId' in r));
  });
  test('員工 4 人：員工平均與落差都不給', async () => {
    const s = await setup(4); exec(s.db); const c = await get(s); assert.deepEqual(c.staff, { hidden: true, min: 5 }); assert.equal(c.gaps, null);
  });
  test('5 人：差 ≥0.8 標高層較樂觀、≤−0.8 標員工較快、其他不標', async () => {
    const run = async (staff, boss) => { const s = await setup(5, staff); exec(s.db, boss); return get(s); };
    const up = await run((i) => (i === 0 ? 4 : 3), 4); assert.equal(up.gaps[0].diff, 0.8); assert.ok(up.gaps.every((g) => g.note === '高層看法明顯較樂觀'));
    const down = await run((i) => (i === 0 ? 3 : 4), 3); assert.equal(down.gaps[0].diff, -0.8); assert.ok(down.gaps.every((g) => g.note === '員工走得比公司快'));
    const near = await run((i) => (i < 2 ? 4 : 3), 4); assert.equal(near.gaps[0].diff, 0.6); assert.ok(near.gaps.every((g) => g.note === null));
    assert.deepEqual(up.exec.needs, ['財務會計與報表']); assert.equal(up.staff.needs.find((x) => x.label === '行政文書與報告').percent, 100);
  });
  test('不帶旗標、燈號、追問、預備單、N5、F4；起步版不拿來比；測試資料不算；封存班不算', async () => {
    const s = await setup(5); exec(s.db); const c = await get(s); assert.deepEqual(Object.keys(c).sort(), ['exec', 'gaps', 'project', 'staff', 'starterOnly', 'threshold']); assert.deepEqual(Object.keys(c.exec).sort(), ['dims', 'needs', 'submittedAt']); assert.deepEqual(Object.keys(c.exec.dims[0]).sort(), ['avg', 'id', 'name']);
    assert.ok(!/flag|toler|light|follow|秘密|F4|pasted/i.test(JSON.stringify(c)));
    s.db.data.companyMaturityResponses[0].isTest = true; assert.equal((await get(s)).exec, null); exec(s.db, 4, { version: 'starter' }); const st = await get(s); assert.equal(st.exec, null); assert.equal(st.starterOnly, true);
    s.group.archivedAt = '2026-12-05T00:00:00Z'; assert.equal((await get(s)).staff.hidden, true);
  });
  test('測試帳號與測試作答預設不算，管理員選「顯示測試資料」才看得到', async () => {
    const s = await setup(5); s.users.forEach((u) => { u.isTest = true; }); exec(s.db, 4, { isTest: true }); const hidden = await get(s); assert.equal(hidden.exec, null); assert.equal(hidden.staff.hidden, true);
    const shown = (await (await s.login(s.admin)).get(`${CM}/projects/p1/comparison?includeTest=1`).expect(200)).body.comparison; assert.ok(shown.exec); assert.equal(shown.staff.n, 5);
  });
});
