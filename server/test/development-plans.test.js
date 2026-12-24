import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { assign, acceptManagerInvite, endAssignment, PLEDGE_VERSION } from '../src/lib/managers.js';
import { defaultPeriod, needsReconfirm, sanitizeContent } from '../src/lib/plans.js';
import { archiveGroup, purgeGroup } from '../src/lib/groupArchive.js';
import { requestDeletion, cancelDeletion, purgeUser, exportUserData } from '../src/lib/accountDeletion.js';

beforeEach(() => { process.env.MANAGER_ROLE_ENABLED = 'true'; });
afterEach(() => { delete process.env.MANAGER_ROLE_ENABLED; });

async function setup() {
  const db = createDb(':memory:'); const pw = await hashPassword('abcdef12');
  const mk = (name, email, role = 'user') => { const u = { id: randomUUID(), name, email, role, passwordHash: pw, createdAt: new Date().toISOString(), profile: { company: 'X', title: 'Y' } }; db.data.users.push(u); return u; };
  const coach = mk('教練', 'coach@b.co', 'coach'); const amy = mk('學員甲', 'amy@b.co'); const bob = mk('學員乙', 'bob@b.co'); const boss = mk('主管甲', 'boss@b.co'); const boss2 = mk('主管乙', 'boss2@b.co');
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  db.data.assessments.find((a) => a.id === 'ai-competency').enabled = true;
  const g = { id: 'g1', name: '一班', assessmentId: 'ai-competency', coachId: coach.id, memberIds: [amy.id, bob.id] }; db.data.groups = [g];
  db.data.submissions.push({ id: 's', userId: amy.id, rateeId: amy.id, raterType: 'self', assessmentId: 'ai-competency', groupId: 'g1', createdAt: new Date().toISOString(), result: { total: 1, dimensions: [{ id: 'd1', name: '構面一', score: 37, max: 100, percent: 37 }] } });
  const appoint = (who) => { const a = assign(db, g, { learnerId: amy.id, managerEmail: who.email, managerName: who.name }, coach.id); if (a.status === 'pending') acceptManagerInvite(db, { invite: db.data.managerInvites.find((v) => v.email === who.email && v.status === 'invited') }, who); return a; };
  const login = async (u) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }).expect(200); return ag; };
  return { db, g, coach, amy, bob, boss, boss2, appoint, login };
}
const P = '/api/team/my-plans';
const body = (o = {}, i = {}) => { const { startDate, endDate } = defaultPeriod(); return { startDate, endDate, items: [{ dimensionId: 'd1', dimensionName: '構面一', goal: '目標一', metric: '指標一', support: '支持', dueDate: endDate, actions: [{ text: '行動一' }, { text: '行動二' }], ...i }], ...o }; };
const cur = (r) => r.body.plans[0];

describe('個人發展計畫', () => {
  test('預設期間 6 個月；月底不溢位；最多 3 項、5 個行動；不收多餘欄位', () => {
    assert.deepEqual(defaultPeriod(Date.parse('2026-08-31T04:00:00Z')), { startDate: '2026-08-31', endDate: '2027-02-28' });
    const c = sanitizeContent({ items: Array(5).fill({ goal: 'g', evil: 1, dueDate: '2026-02-31', actions: Array(9).fill({ text: 'a', done: true }) }) });
    assert.equal(c.items.length, 3); assert.equal(c.items[0].actions.length, 5); assert.ok(!('evil' in c.items[0])); assert.equal(c.items[0].dueDate, null);
  });

  test('開關關閉 404；沒有主管不能寫、清單是空的', async () => {
    const { amy, login } = await setup(); const a = await login(amy);
    assert.deepEqual((await a.get(P).expect(200)).body.eligible, []); await a.put(`${P}/g1/draft`).send(body()).expect(404);
    delete process.env.MANAGER_ROLE_ENABLED; await a.get(P).expect(404); await a.get('/api/team/x/plan').expect(404);
  });

  test('狀態流轉：草稿只有本人看得到 → 送出 → 退回附意見 → 再送 → 確認 → 執行 → 完成', async () => {
    const { amy, boss, appoint, login } = await setup(); appoint(boss); const a = await login(amy); const b = await login(boss); const M = `/api/team/${amy.id}/plan`;
    await a.post(`${P}/g1/submit`).expect(409);
    let r = await a.put(`${P}/g1/draft`).send(body({}, { metric: '' })).expect(200); assert.equal(cur(r).status, 'draft');
    assert.equal((await b.get(M)).body.plan, null); assert.equal((await b.get('/api/team')).body.members[0].plan, 'none', '不透露有草稿');
    assert.match((await a.post(`${P}/g1/submit`).expect(400)).body.error, /成功指標/);
    await a.put(`${P}/g1/draft`).send(body()).expect(200); r = await a.post(`${P}/g1/submit`).expect(200); assert.equal(cur(r).status, 'submitted');
    let v = (await b.get(M)).body.plan; assert.equal(v.content.items[0].goal, '目標一'); assert.ok(!('draft' in v));
    await a.patch(`${P}/g1/progress`).send({ itemId: v.content.items[0].id, done: true }).expect(409);
    await b.post(`${M}/decision`).send({ decision: 'returned', rev: v.rev }).expect(400); await b.post(`${M}/decision`).send({ decision: 'done', rev: v.rev }).expect(400);
    await b.post(`${M}/decision`).send({ decision: 'returned', rev: v.rev, note: '再具體一點' }).expect(200); assert.equal(cur(await a.get(P)).returnNote, '再具體一點');
    const item = cur(await a.get(P)).content.items[0]; await a.put(`${P}/g1/draft`).send(body({}, { ...item, goal: '目標二' })).expect(200);
    assert.equal((await b.get(M)).body.plan.content.items[0].goal, '目標一', '修改中主管看到的仍是上次送出的');
    await a.post(`${P}/g1/submit`).expect(200); await b.post(`${M}/decision`).send({ decision: 'confirmed', rev: v.rev }).expect(409);
    await b.post(`${M}/decision`).send({ decision: 'confirmed', rev: v.rev + 1 }).expect(200); await b.post(`${M}/decision`).send({ decision: 'confirmed', rev: v.rev + 1 }).expect(409);
    const it = cur(await a.get(P)).content.items[0];
    await a.patch(`${P}/g1/progress`).send({ itemId: it.id, actionId: it.actions[0].id, done: true }).expect(200); await a.patch(`${P}/g1/progress`).send({ itemId: 'x', done: true }).expect(400);
    assert.equal(cur(await a.get(P)).status, 'confirmed', '勾行動不用重新確認'); await a.post(`${P}/g1/complete`).expect(400);
    await a.patch(`${P}/g1/progress`).send({ itemId: it.id, done: true }).expect(200); r = await a.post(`${P}/g1/complete`).expect(200); assert.equal(cur(r).status, 'done'); assert.equal(cur(r).readOnly, true);
    assert.equal((await b.get(M)).body.plan.status, 'done'); await b.post(`${M}/notes`).send({ text: 'x' }).expect(409);
    await a.put(`${P}/g1/draft`).send(body()).expect(200); assert.equal((await a.get(P)).body.plans.length, 2, '完成後可以開新的一份');
    assert.equal((await b.get(M)).body.plan.status, 'done', '新草稿不透露');
  });

  test('重新確認：改目標、指標、完成日要；改行動與支持不用；保留前版與進度', async () => {
    const { amy, boss, appoint, login } = await setup(); appoint(boss); const a = await login(amy); const b = await login(boss); const M = `/api/team/${amy.id}/plan`;
    const go = async (patch) => { const p = cur(await a.get(P)); const src = p?.content ?? body(); await a.put(`${P}/g1/draft`).send({ ...src, items: [{ ...src.items[0], ...patch }] }).expect(200); return cur(await a.post(`${P}/g1/submit`).expect(200)); };
    const ok = async () => b.post(`${M}/decision`).send({ decision: 'confirmed', rev: (await b.get(M)).body.plan.rev }).expect(200);
    await go({}); await ok(); const it = cur(await a.get(P)).content.items[0]; await a.patch(`${P}/g1/progress`).send({ itemId: it.id, actionId: it.actions[0].id, done: true }).expect(200);
    assert.equal((await go({ support: '更多支持', actions: [...it.actions, { text: '行動三' }] })).status, 'confirmed');
    for (const patch of [{ goal: '新目標' }, { metric: '新指標' }, { dueDate: defaultPeriod().startDate }]) { assert.equal((await go(patch)).status, 'submitted'); await ok(); }
    const p = cur(await a.get(P)); assert.equal(p.versions.length, 3); assert.equal(p.versions[0].items[0].goal, '目標一'); assert.ok(p.content.items[0].actions[0].doneAt, '進度沒有弄丟');
    // 等待確認期間再改一次：前版仍是「上次確認的那一版」，不重複收
    await go({ goal: 'A' }); const w = cur(await a.get(P)); await a.patch(`${P}/g1/progress`).send({ itemId: w.content.items[0].id, actionId: w.content.items[0].actions[1].id, done: true }).expect(200); await go({ goal: 'B' }); await ok(); assert.equal(cur(await a.get(P)).versions.length, 4); assert.equal(cur(await a.get(P)).versions[3].items[0].goal, '新目標');
    const x = body(); assert.equal(needsReconfirm({ ...x, items: [{ ...x.items[0], id: '1' }] }, { ...x, items: [] }), true);
  });

  test('追蹤紀錄雙方可寫可看；基準分數只在分享時附上，撤回就消失；計畫裡沒有私人目標', async () => {
    const { db, amy, boss, appoint, login } = await setup(); const as = appoint(boss); const a = await login(amy); const b = await login(boss); const M = `/api/team/${amy.id}/plan`;
    db.data.goals.push({ id: 'g', userId: amy.id, text: 'PRIVATEGOAL', actions: [], checkins: [{ text: 'PRIVATENOTE' }] });
    await a.post(`${P}/g1/notes`).send({ text: 'x' }).expect(409); await a.put(`${P}/g1/draft`).send(body()); await a.post(`${P}/g1/submit`).expect(200);
    await a.post(`${P}/g1/notes`).send({ text: '學員寫' }).expect(200); await b.post(`${M}/notes`).send({ text: ' ' }).expect(400); await b.post(`${M}/notes`).send({ text: '主管寫' }).expect(200);
    assert.deepEqual(cur(await a.get(P)).notes.map((n) => [n.by, n.text]), [['learner', '學員寫'], ['manager', '主管寫']]);
    const base = async () => (await b.get(M)).body.plan.content.items[0].baseline;
    assert.equal(await base(), undefined); as.shares['ai-competency'] = 'x'; assert.equal(await base(), 37); delete as.shares['ai-competency']; assert.equal(await base(), undefined);
    assert.ok(!JSON.stringify((await b.get(M)).body).includes('PRIVATE'));
  });

  test('越權與改派：別人 404；新主管接手、舊主管立即看不到', async () => {
    const { amy, bob, coach, boss, boss2, appoint, login } = await setup(); const as = appoint(boss); const a = await login(amy); const b = await login(boss); const b2 = await login(boss2); const M = `/api/team/${amy.id}/plan`;
    await a.put(`${P}/g1/draft`).send(body()); await a.post(`${P}/g1/submit`).expect(200);
    for (const ag of [b2, await login(bob), await login(coach), a]) { await ag.get(M).expect(404); await ag.post(`${M}/decision`).send({ decision: 'confirmed', rev: 1 }).expect(404); await ag.post(`${M}/notes`).send({ text: 'x' }).expect(404); }
    appoint(boss2); await b.get(M).expect(404); assert.equal((await b2.get(M).expect(200)).body.plan.content.items[0].goal, '目標一');
    await b2.post(`${M}/decision`).send({ decision: 'confirmed', rev: 1 }).expect(200); assert.equal(as.status, 'ended');
    assert.equal(PLEDGE_VERSION, boss2.managerPledge.version);
  });

  test('解除主管後唯讀；封存 409 且看得到自己的；封存到期刪除；管理員真刪除保留給本人', async () => {
    const { db, g, amy, boss, appoint, login } = await setup(); const as = appoint(boss); const a = await login(amy); const b = await login(boss);
    await a.put(`${P}/g1/draft`).send(body()); await a.post(`${P}/g1/submit`).expect(200);
    endAssignment(as, 'removed'); assert.equal(cur(await a.get(P)).readOnly, true); await a.put(`${P}/g1/draft`).send(body()).expect(404);
    appoint(boss); archiveGroup(db, g, { reason: 'closed_by_coach' });
    for (const [m, p, d] of [['put', 'draft', body()], ['post', 'submit', {}], ['patch', 'progress', {}], ['post', 'notes', { text: 'x' }], ['post', 'complete', {}]]) assert.equal((await a[m](`${P}/g1/${p}`).send(d).expect(409)).body.code, 'GROUP_ARCHIVED');
    assert.equal(cur(await a.get(P)).readOnly, true); await b.get(`/api/team/${amy.id}/plan`).expect(404);
    const keep = structuredClone(db.data.developmentPlans); const groups = structuredClone(db.data.groups);
    purgeGroup(db, 'g1', { deleteSubmissions: false }); assert.equal(db.data.developmentPlans[0].groupId, null); assert.equal((await a.get(P)).body.plans.length, 1);
    db.data.developmentPlans = keep; db.data.groups = groups; purgeGroup(db, 'g1', { deleteSubmissions: true }); assert.equal(db.data.developmentPlans.length, 0);
  });

  test('刪除帳號、取消、下載；主管刪帳號後計畫保留、姓名去識別', async () => {
    const { db, amy, boss, appoint, login } = await setup(); appoint(boss); const a = await login(amy); const b = await login(boss);
    await a.put(`${P}/g1/draft`).send(body()); await a.post(`${P}/g1/submit`).expect(200); await b.post(`/api/team/${amy.id}/plan/notes`).send({ text: '主管寫' }).expect(200);
    const mine = exportUserData(db, amy); assert.equal(mine.developmentPlans[0].content.items[0].goal, '目標一'); assert.equal(mine.developmentPlans[0].notes.length, 1);
    const his = JSON.stringify(exportUserData(db, boss)); assert.ok(his.includes('主管寫')); assert.ok(!his.includes('目標一') && !his.includes(amy.name));
    requestDeletion(db, amy); assert.equal(db.data.developmentPlans.length, 0); cancelDeletion(db, amy); assert.equal(db.data.developmentPlans.length, 1);
    purgeUser(db, boss); const p = JSON.stringify(db.data.developmentPlans); assert.ok(p.includes('主管寫') && !p.includes(boss.id) && !p.includes(boss.name));
    purgeUser(db, amy); assert.equal(db.data.developmentPlans.length, 0);
  });
});
