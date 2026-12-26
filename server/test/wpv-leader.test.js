import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomInt, randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { SCENARIOS, CHOICES } from '../src/lib/wpvLeader.js';
import { clientMinOf, clientVisible } from '../src/lib/clientThreshold.js';
import { SHAREABLE } from '../src/lib/managerSummary.js';
import { requestDeletion, cancelDeletion, exportUserData } from '../src/lib/accountDeletion.js';
import { purgeGroup } from '../src/lib/groupArchive.js';
import { groupReportSummary } from '../src/routes/operator.js';

const ID = 'wpv-leader';
const A = '/api/admin/wpv-leader'; const U = '/api/wpv-leader';
// 假答案：每次執行隨機產生，只用來驗證機制，和真正的答案鍵無關（真正的答案不在 repo）。
const fakeKey = () => Object.fromEntries(SCENARIOS.map((s) => [s.id, { answer: CHOICES[randomInt(CHOICES.length)].id, reason: `測試理由-${randomUUID()}` }]));
const other = (id) => CHOICES.map((c) => c.id).find((c) => c !== id && c !== 'grey');
const result = { total: 63, minScore: 21, maxScore: 105, percent: 60, itemVersion: '2026-12-25', assessmentId: ID, level: { id: 'basic', badge: '基本具備' }, dimensions: ['L1', 'L2', 'L3', 'L4', 'L5'].map((id) => ({ id, name: id, average: 3, percent: 60 })) };

async function setup(n = 1) {
  const db = createDb(':memory:'); const pw = await hashPassword('abcdef12');
  const mk = (name, email, role = 'user', extra = {}) => { const u = { id: randomUUID(), name, email, role, emailVerifiedAt: '2026-01-01T00:00:00Z', passwordHash: pw, createdAt: new Date().toISOString(), profile: { company: 'X', title: 'Y' }, ...extra }; db.data.users.push(u); return u; };
  const admin = mk('管', 'admin@b.co', 'admin'); const coach = mk('教', 'coach@b.co', 'coach'); const coach2 = mk('別教', 'coach2@b.co', 'coach');
  const users = Array.from({ length: n }, (_, i) => mk(`主管${i}`, `u${i}@b.co`));
  const group = { id: 'g1', name: '主管班', coachId: coach.id, memberIds: users.map((u) => u.id), assessmentId: ID, createdAt: new Date().toISOString() }; db.data.groups.push(group);
  const subs = users.map((u) => { const s = { id: randomUUID(), userId: u.id, rateeId: u.id, raterType: 'self', assessmentId: ID, groupId: 'g1', phase: 'pre', createdAt: '2026-12-01T00:00:00Z', answers: {}, result }; db.data.submissions.push(s); return s; });
  db.data.assessments.find((a) => a.id === ID).enabled = true;
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const login = async (u) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }).expect(200); return ag; };
  const ad = await login(admin);
  const unlock = async (key = fakeKey()) => { await ad.put(A).send({ key, scenarioConfirmed: true }).expect(200); return key; };
  return { db, app, admin, coach, coach2, users, group, subs, login, ad, unlock, mk };
}
const noLeak = (body, key = {}) => { const s = JSON.stringify(body); for (const q of SCENARIOS) assert.ok(!s.includes(q.text), '不應該出現情境題'); for (const k of Object.values(key)) assert.ok(!s.includes(k.reason), '不應該出現理由'); assert.ok(!/"answer":"(fair|grey|bullying)"/.test(s)); };

describe('情境模組預設鎖住', () => {
  test('題庫登記為預設停用；設定預設 scenarioConfirmed = false、沒有任何答案', async () => {
    const db = createDb(':memory:'); assert.equal(db.data.assessments.find((a) => a.id === ID).enabled, false);
    const { ad } = await setup(); const { body } = await ad.get(A).expect(200);
    assert.equal(body.scenarioConfirmed, false); assert.deepEqual(body.key, {}); assert.equal(body.items.length, 6);
  });
  test('鎖住時（即使答案已存）：本人、教練、班級彙總、匯出、登入回應都拿不到情境題與答案，也不能作答', async () => {
    const { ad, login, users, coach, subs, db, group } = await setup(5); const key = fakeKey();
    await ad.put(A).send({ key }).expect(200);
    const me = await login(users[0]); const co = await login(coach);
    for (const ag of [me, co, ad]) assert.deepEqual((await ag.get(`${U}/scenarios/${subs[0].id}`).expect(200)).body, { enabled: false });
    await me.post(`${U}/scenarios/${subs[0].id}`).send({ answers: Object.fromEntries(SCENARIOS.map((s) => [s.id, 'grey'])) }).expect(404);
    assert.deepEqual((await co.get(`${U}/groups/g1/scenarios`).expect(200)).body, { enabled: false });
    for (const url of ['/api/submissions/me', '/api/assessments', '/api/auth/me', '/api/account/export']) { const r = await me.get(url); noLeak(r.body, key); }
    noLeak((await co.get(`/api/coach/groups/${group.id}`)).body, key);
    noLeak(exportUserData(db, users[0]), key);
    noLeak(groupReportSummary(db, group), key);
  });
  test('重新鎖住後，已經作答的人也看不到，匯出也不帶', async () => {
    const { ad, login, users, subs, unlock, db } = await setup(); await unlock(); const me = await login(users[0]);
    await me.post(`${U}/scenarios/${subs[0].id}`).send({ answers: Object.fromEntries(SCENARIOS.map((s) => [s.id, 'grey'])) }).expect(201);
    assert.equal(exportUserData(db, users[0]).leaderScenarioAnswers.length, 1);
    await ad.put(A).send({ scenarioConfirmed: false }).expect(200);
    assert.deepEqual((await me.get(`${U}/scenarios/${subs[0].id}`)).body, { enabled: false });
    assert.equal(exportUserData(db, users[0]).leaderScenarioAnswers.length, 0);
  });
});

describe('答案鍵只有管理員能看、能改', () => {
  test('學員、教練、未登入都不行', async () => {
    const { app, login, users, coach } = await setup();
    await request(app).get(A).expect(401);
    for (const u of [users[0], coach]) { const ag = await login(u); await ag.get(A).expect(403); await ag.put(A).send({ scenarioConfirmed: true }).expect(403); }
  });
  test('沒輸入齊 6 題（答案與理由都要）不能開；開了之後不能改成不齊；格式不對 400', async () => {
    const { ad, db } = await setup(); const key = fakeKey();
    await ad.put(A).send({ scenarioConfirmed: true }).expect(409);
    const five = { ...key }; delete five.S6; await ad.put(A).send({ key: five, scenarioConfirmed: true }).expect(409);
    await ad.put(A).send({ key: { ...key, S6: { ...key.S6, reason: ' ' } }, scenarioConfirmed: true }).expect(409);
    assert.equal((await ad.get(A)).body.scenarioConfirmed, false);
    for (const bad of [{ S1: { answer: 'x', reason: 'a' } }, { S9: { answer: 'grey', reason: 'a' } }, [], { S1: { reason: 'a'.repeat(501) } }]) await ad.put(A).send({ key: bad }).expect(400);
    await ad.put(A).send({ scenarioConfirmed: 'yes' }).expect(400);
    await ad.put(A).send({ key, scenarioConfirmed: true }).expect(200);
    await ad.put(A).send({ key: five }).expect(409);
    assert.equal(Object.keys(db.data.orgSurveyConfig.find((c) => c.id === ID).key).length, 6);
  });
  test('稽核只記誰改了、開或關，不記答案與理由', async () => {
    const { db, unlock } = await setup(); const key = await unlock();
    const rows = db.data.auditLog.filter((e) => e.action === 'update_wpv_leader_scenarios'); assert.equal(rows.length, 1);
    assert.equal(rows[0].scenarioConfirmed ?? rows[0].extra?.scenarioConfirmed, true); const s = JSON.stringify(rows);
    for (const k of Object.values(key)) assert.ok(!s.includes(k.reason)); assert.ok(!/"answer"|"S1"/.test(s));
  });
});

describe('作答與判讀', () => {
  test('送出前只給題目與選項；送出後才回正解與理由；答對、保守、灰色題的算法', async () => {
    const { login, users, subs, unlock } = await setup(); const key = fakeKey();
    // 哪一題設成灰色、哪一題設成明確，每次隨機決定，避免被誤會成真正的答案。
    const [g, k, w] = SCENARIOS.map((s) => s.id).sort(() => randomInt(3) - 1); const clear = CHOICES.filter((c) => c.id !== 'grey')[randomInt(2)].id;
    key[g].answer = 'grey'; key[k].answer = clear; key[w].answer = clear;
    await unlock(key); const me = await login(users[0]);
    const before = (await me.get(`${U}/scenarios/${subs[0].id}`).expect(200)).body;
    assert.equal(before.answered, false); assert.equal(before.items.length, 6); assert.equal(before.choices.length, 3); assert.ok(!/"answer"|"reason"/.test(JSON.stringify(before)));
    const ans = Object.fromEntries(SCENARIOS.map((s) => [s.id, key[s.id].answer])); ans[k] = 'grey'; ans[w] = other(clear);
    await me.post(`${U}/scenarios/${subs[0].id}`).send({ answers: { [g]: 'grey' } }).expect(400);
    await me.post(`${U}/scenarios/${subs[0].id}`).send({ answers: { ...ans, [g]: 'zzz' } }).expect(400);
    const { body } = await me.post(`${U}/scenarios/${subs[0].id}`).send({ answers: ans }).expect(201);
    assert.equal(body.correct, 4); assert.equal(body.conservative, 1); assert.equal(body.total, 6);
    const by = Object.fromEntries(body.items.map((x) => [x.id, x])); assert.deepEqual([g, k, w].map((id) => by[id].outcome), ['correct', 'conservative', 'wrong']);
    assert.equal(by[k].reason, key[k].reason);
    await me.post(`${U}/scenarios/${subs[0].id}`).send({ answers: ans }).expect(409);
  });
  test('權限：別人、別班教練 404；本班教練看得到作答後的結果，作答前只知道還沒作答；別種評量 404', async () => {
    const { login, users, coach, coach2, subs, unlock, db } = await setup(2); await unlock();
    const co = await login(coach); const me = await login(users[0]);
    await (await login(users[1])).get(`${U}/scenarios/${subs[0].id}`).expect(404);
    await (await login(coach2)).get(`${U}/scenarios/${subs[0].id}`).expect(404);
    assert.deepEqual((await co.get(`${U}/scenarios/${subs[0].id}`).expect(200)).body, { enabled: true, answered: false });
    await co.post(`${U}/scenarios/${subs[0].id}`).send({ answers: {} }).expect(404);
    await me.post(`${U}/scenarios/${subs[0].id}`).send({ answers: Object.fromEntries(SCENARIOS.map((s) => [s.id, 'grey'])) }).expect(201);
    assert.equal((await co.get(`${U}/scenarios/${subs[0].id}`)).body.answered, true);
    db.data.submissions.push({ ...subs[0], id: 'zz', assessmentId: 'disc' }); await me.get(`${U}/scenarios/zz`).expect(404);
  });
  test('前後測：課後的結果帶上一次答對幾題；封存班教練與管理員 409、本人仍看得到', async () => {
    const { login, ad, users, coach, subs, unlock, db, group } = await setup(); const key = await unlock(); const me = await login(users[0]);
    const right = Object.fromEntries(SCENARIOS.map((s) => [s.id, key[s.id].answer]));
    await me.post(`${U}/scenarios/${subs[0].id}`).send({ answers: right }).expect(201);
    db.data.submissions.push({ ...subs[0], id: 'post', phase: 'post', createdAt: '2026-12-20T00:00:00Z' });
    const { body } = await me.post(`${U}/scenarios/post`).send({ answers: right }).expect(201); assert.equal(body.previousCorrect, 6);
    group.archivedAt = new Date().toISOString();
    await me.get(`${U}/scenarios/post`).expect(200); await ad.get(`${U}/scenarios/post`).expect(409); assert.ok([404, 409].includes((await (await login(coach)).get(`${U}/scenarios/post`)).status));
    await ad.get(`${U}/groups/g1/scenarios`).expect(409);
  });
});

describe('客戶端只給 5 人以上的班級彙總（lib/clientThreshold.js）', () => {
  test('門檻：這份評量 5 人，其他評量維持 3 人', () => {
    assert.equal(clientMinOf(ID), 5); assert.equal(clientMinOf('disc'), 3); assert.equal(clientVisible(ID, 4), false); assert.equal(clientVisible(ID, 5), true); assert.equal(clientVisible('disc', 3), true);
  });
  test('班級情境彙總：4 人不給任何數字，5 人只給平均答對題數，沒有個人與逐題', async () => {
    const { login, users, coach, coach2, subs, unlock } = await setup(5); await unlock(); const co = await login(coach);
    const put = async (i) => (await login(users[i])).post(`${U}/scenarios/${subs[i].id}`).send({ answers: Object.fromEntries(SCENARIOS.map((s) => [s.id, 'grey'])) }).expect(201);
    for (let i = 0; i < 4; i += 1) await put(i);
    assert.deepEqual((await co.get(`${U}/groups/g1/scenarios`)).body, { enabled: true, hidden: true, min: 5 });
    await put(4); const { body } = await co.get(`${U}/groups/g1/scenarios`).expect(200);
    assert.deepEqual(Object.keys(body).sort(), ['averageCorrect', 'enabled', 'n', 'total']); assert.equal(body.n, 5);
    const count = async () => (await co.get(`${U}/groups/g1/scenarios`)).body; subs[0].groupId = null; assert.equal((await count()).n, 5, '加入班級前做的要算'); subs[0].groupId = 'other'; assert.equal((await count()).hidden, true, '別班的不算'); subs[0].groupId = 'g1';
    await (await login(coach2)).get(`${U}/groups/g1/scenarios`).expect(404); await (await login(users[0])).get(`${U}/groups/g1/scenarios`).expect(404);
  });
  test('主管角色拿不到這份評量；彙總端點 4 人不給平均', async () => {
    assert.ok(!SHAREABLE.includes(ID));
    const four = await setup(4); assert.equal(groupReportSummary(four.db, four.group).phases.pre.available, false);
    const five = await setup(5); assert.equal(groupReportSummary(five.db, five.group).phases.pre.available, true);
  });
  test('試用帳號不能作答這份評量', async () => {
    const { login, mk } = await setup(); const t = mk('試', 't@b.co', 'user', { trial: true });
    const r = await (await login(t)).post('/api/submissions').send({ assessmentId: ID, raterType: 'self', answers: {}, result }).expect(403); assert.equal(r.body.code, 'TRIAL_LOCKED');
  });
});

describe('刪除、還原與清理', () => {
  test('申請刪除搬走、取消搬回、封存到期隨作答一起刪', async () => {
    const { db, login, users, subs, unlock, group } = await setup(2); await unlock();
    for (const i of [0, 1]) await (await login(users[i])).post(`${U}/scenarios/${subs[i].id}`).send({ answers: Object.fromEntries(SCENARIOS.map((s) => [s.id, 'grey'])) }).expect(201);
    requestDeletion(db, users[0]); assert.equal(db.data.wpvScenarioAnswers.length, 1);
    cancelDeletion(db, users[0]); assert.equal(db.data.wpvScenarioAnswers.length, 2);
    purgeGroup(db, group.id, { deleteSubmissions: true }); assert.equal(db.data.wpvScenarioAnswers.length, 0);
  });
});
