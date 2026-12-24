import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { canRelease, settleSnapshots } from '../src/lib/othersSnapshot.js';
import { requestDeletion, cancelDeletion, purgeUser, exportUserData } from '../src/lib/accountDeletion.js';
import { purgeGroup } from '../src/lib/groupArchive.js';
import { sweepStaleRecords } from '../src/lib/retention.js';
import { PLEDGE_VERSION } from '../src/lib/managers.js';

// 主管看到的羅盤他評平均：固定在同意當下，而且任何兩個公開過的平均相減，都推不出 1–2 位評分者。
beforeEach(() => { process.env.MANAGER_ROLE_ENABLED = 'true'; });
afterEach(() => { delete process.env.MANAGER_ROLE_ENABLED; });
const COMPASS = 'leadership-compass';

async function setup() {
  const db = createDb(':memory:'); const passwordHash = await hashPassword('abcdef12');
  const mk = (id, role = 'user') => { const u = { id, name: `名${id}`, email: `${id}@b.co`, role, passwordHash, createdAt: new Date().toISOString(), profile: { company: 'X', title: 'Y' }, managerPledge: { version: PLEDGE_VERSION } }; db.data.users.push(u); return u; };
  const u = { coach: mk('coach', 'coach'), amy: mk('amy'), boss: mk('boss'), boss2: mk('boss2') };
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  db.data.groups = [{ id: 'g1', name: '一班', assessmentId: COMPASS, coachId: u.coach.id, memberIds: ['amy'] }];
  const c = db.data.assessments.find((x) => x.id === COMPASS); if (c) c.enabled = true; else db.data.assessments.push({ id: COMPASS, name: '羅盤', enabled: true });
  let n = 0;
  const sub = (userId, raterType, p, o = {}) => { n += 1; const s = { id: `s${n}`, userId, rateeId: 'amy', raterType, assessmentId: COMPASS, groupId: 'g1', phase: null, createdAt: new Date(1.7e12 + n * 1000).toISOString(), result: { dimensions: [{ id: 'a', name: '構面A', percent: p, score: p, max: 100 }] }, ...o }; db.data.submissions.push(s); return s; };
  sub('amy', 'self', 40);
  db.data.managerAssignments = [];
  const assignTo = (m) => { for (const a of db.data.managerAssignments) { a.status = 'ended'; a.endedAt = new Date().toISOString(); a.shares = {}; } const a = { id: `as${db.data.managerAssignments.length}`, groupId: 'g1', learnerId: 'amy', managerId: m.id, managerEmail: m.email, managerName: m.name, status: 'active', shares: {}, createdAt: new Date().toISOString() }; db.data.managerAssignments.push(a); return a; };
  const login = async (who) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: who.email, password: 'abcdef12' }).expect(200); return ag; };
  const amy = await login(u.amy); const agents = { boss: await login(u.boss), boss2: await login(u.boss2) };
  const share = async (shared = true) => amy.put(`/api/team/my-managers/${db.data.managerAssignments.at(-1).id}/shares`).send({ assessmentId: COMPASS, shared }).expect(200);
  const again = async () => { await share(false); await share(true); };
  const see = async (who = 'boss') => { const s = (await agents[who].get('/api/team/amy').expect(200)).body.summaries[0]; return s?.others?.[0]?.percent ?? null; };
  assignTo(u.boss);
  return { db, u, sub, assignTo, share, again, see };
}
const three = (x) => [x.sub('r1', 'peer', 60), x.sub('r2', 'peer', 70), x.sub('r3', 'subordinate', 80)];

describe('主管看到的他評平均：固定與不可相減', () => {
  test('規則：每次公開的名單切開後，每一塊都要至少 3 位', () => {
    const S = (t) => t.split('');
    assert.equal(canRelease([], S('ab')), false);
    assert.equal(canRelease([], S('abc')), true);
    assert.equal(canRelease([S('abc')], S('abc')), true);
    for (const next of ['abcd', 'abcde', 'abd', 'ab']) assert.equal(canRelease([S('abc')], S(next)), false, next);
    assert.equal(canRelease([S('abcde')], S('abc')), false, '少 2 位');
    assert.equal(canRelease([S('abc')], S('abcdef')), true, '多 3 位');
    assert.equal(canRelease([S('abc'), S('def')], S('abcdefg')), false, '三個平均一起算也推不出 g');
  });

  test('同意後新增他評：數字不變；同一位重評也不變', async () => {
    const x = await setup(); three(x); await x.share(); assert.equal(await x.see(), 70);
    x.sub('r4', 'peer', 10); assert.equal(await x.see(), 70);
    x.sub('r1', 'peer', 0); assert.equal(await x.see(), 70);
    await x.share(true); assert.equal(await x.see(), 70, '重送同意不重算');
  });

  test('撤回再同意：差 1–2 位沿用舊數字，差 3 位以上才更新', async () => {
    const x = await setup(); three(x); await x.share();
    x.sub('r4', 'peer', 10); await x.again(); assert.equal(await x.see(), 70);
    x.sub('r5', 'peer', 10); await x.again(); assert.equal(await x.see(), 70);
    x.sub('r6', 'peer', 10); await x.again(); assert.equal(await x.see(), 40);
    x.sub('r6', 'peer', 90); await x.again(); assert.equal(await x.see(), 40, '一位重評也算差 1 位');
  });

  test('改派主管：新主管沿用同一個數字；舊平均含新主管自己的評分就不顯示', async () => {
    const x = await setup(); three(x); await x.share();
    x.sub('r4', 'peer', 10); x.assignTo(x.u.boss2); assert.equal(await x.see('boss2'), null, '還沒同意');
    await x.share(); assert.equal(await x.see('boss2'), 70);
    const y = await setup(); three(y); y.sub('boss2', 'peer', 90); await y.share(); assert.equal(await y.see(), 75);
    y.assignTo(y.u.boss2); await y.share(); assert.equal(await y.see('boss2'), null);
  });

  test('反過來：新主管多看到前主管的評分時也不顯示', async () => {
    const x = await setup(); three(x); x.sub('boss', 'peer', 0); await x.share(); assert.equal(await x.see(), 70);
    x.assignTo(x.u.boss2); await x.share(); assert.equal(await x.see('boss2'), 70, '沿用不含前主管的舊數字');
  });

  test('有人缺某個構面：那個構面整個不給', async () => {
    const x = await setup(); three(x); x.sub('r4', 'peer', 1, { result: { dimensions: [{ id: 'b', name: '構面B', percent: 1 }] } });
    await x.share(); assert.equal(await x.see(), null);
  });

  test('評分資料被刪除：舊平均作廢；重算後會洩漏就不顯示', async () => {
    const x = await setup(); three(x); const s4 = x.sub('r4', 'peer', 10); await x.share(); assert.equal(await x.see(), 55);
    x.db.data.submissions = x.db.data.submissions.filter((s) => s !== s4);
    assert.equal(await x.see(), null, '還沒重算之前也不能給舊數字');
    settleSnapshots(x.db); assert.equal(await x.see(), null, '少 1 位：不給新數字');
    assert.ok(!JSON.stringify(x.db.data.managerOthersSnapshots).includes('percent'));
    await x.again(); assert.equal(await x.see(), null);
    x.sub('r5', 'peer', 1); x.sub('r6', 'peer', 1); x.sub('r7', 'peer', 1); await x.again(); assert.equal(await x.see(), null, '和舊名單仍差 r4 一位');
  });

  test('評分者刪除帳號：去識別化保留的評分不影響數字，也留不下帳號', async () => {
    const x = await setup(); three(x); await x.share();
    const r1 = { id: 'r1', name: 'R', email: 'r1@b.co', role: 'user' }; x.db.data.users.push(r1); purgeUser(x.db, r1);
    assert.equal(await x.see(), 70); assert.ok(!JSON.stringify(x.db.data.managerOthersSnapshots).includes('r1'));
  });

  test('受評者刪除帳號、取消、下載；班級刪除；定期清理', async () => {
    const x = await setup(); three(x); await x.share(); const { db, u } = x;
    const out = exportUserData(db, u.amy).managerOthersAverages; assert.equal(out.length, 1);
    assert.equal(out[0].group, '一班'); assert.ok(out[0].fixedAt); assert.ok(!JSON.stringify(out).includes('70') || !('dims' in out[0])); assert.ok(!('submissionIds' in out[0]));
    requestDeletion(db, u.amy); assert.equal(db.data.managerOthersSnapshots.length, 0);
    cancelDeletion(db, u.amy); assert.equal(await x.see(), 70);
    // 主管關係的紀錄清掉之後：數字刪除，但「用過哪幾筆」要留著，之後才不會給出可相減的數字。
    db.data.managerAssignments = []; sweepStaleRecords(db); assert.equal(db.data.managerOthersSnapshots.length, 1); assert.equal(db.data.managerOthersSnapshots[0].dims, null);
    x.sub('r4', 'peer', 10); x.assignTo(u.boss2); await x.share(); assert.equal(await x.see('boss2'), null);
    purgeGroup(db, 'g1', { deleteSubmissions: true }); assert.equal(db.data.managerOthersSnapshots.length, 0);
    const y = await setup(); three(y); await y.share(); purgeUser(y.db, y.u.amy); assert.equal(y.db.data.managerOthersSnapshots.length, 0);
  });
});
