import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { archiveGroup } from '../src/lib/groupArchive.js';
import { sweepApprovals, payloadHash } from '../src/lib/operatorApprovals.js';
import { setup, makeGroup, DAY } from './helpers/operatorHarness.js';

// E4：核准佇列。

let savedEnv;
beforeEach(() => { savedEnv = { ...process.env }; process.env.AI_OPERATOR_ENABLED = 'true'; delete process.env.AI_OPERATOR_ALLOWED_IPS; delete process.env.SMTP_HOST; });
afterEach(() => { process.env = savedEnv; });

const approve = (a, id) => a.post(`/api/admin/ai-operator/approvals/${id}/approve`);
const reject = (a, id) => a.post(`/api/admin/ai-operator/approvals/${id}/reject`);

async function propose(op, g, learners) {
  const r = await op('post', `/groups/${g.id}/members`).send({ add: [learners[3].id], remove: [learners[0].id] });
  assert.equal(r.status, 202, JSON.stringify(r.body));
  return r.body.approvalId;
}

describe('E4 核准：只有管理員 cookie 能核准，核准才執行，一筆只能一次', () => {
  test('核准後才執行；稽核寫「操作者 ai_operator、核准者 管理員」；重複核准 409', async () => {
    const { db, op, coach, learners, adminAgent, admin } = await setup();
    const g = makeGroup(db, coach, learners.slice(0, 3));
    const id = await propose(op, g, learners);
    assert.ok(db.data.groups.find((x) => x.id === g.id).memberIds.includes(learners[0].id), '核准前沒有變動');
    const a = await adminAgent();
    const ok = await approve(a, id);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.approval.status, 'done');
    const members = db.data.groups.find((x) => x.id === g.id).memberIds;
    assert.ok(members.includes(learners[3].id) && !members.includes(learners[0].id));
    // 稽核：既有處理函式寫的稽核被改記成 ai_operator，並帶核准者。
    const entries = db.data.auditLog.filter((e) => e.approvalId === id && e.action !== 'operator_call'); // 提出時的呼叫紀錄另計（那時還沒有核准者）
    assert.ok(entries.length >= 1);
    for (const e of entries) { assert.equal(e.actor, 'ai_operator'); assert.equal(e.approvedBy, admin.email); assert.equal(e.operatorKeyId.length, 8); }
    assert.ok(entries.some((e) => e.action === 'operator_approval_executed'));
    // 同一筆不能再核准，也不能再拒絕；成員不會被重複變更。
    const again = await approve(a, id);
    assert.equal(again.status, 409); assert.equal(again.body.code, 'ALREADY_DECIDED');
    assert.equal((await reject(a, id)).status, 409);
    assert.deepEqual(db.data.groups.find((x) => x.id === g.id).memberIds.sort(), members.slice().sort());
  });

  test('同時兩次核准：只會執行一次', async () => {
    const { db, op, coach, learners, adminAgent } = await setup();
    const g = makeGroup(db, coach, learners.slice(0, 3));
    const id = await propose(op, g, learners);
    const a = await adminAgent();
    const [r1, r2] = await Promise.all([approve(a, id), approve(a, id)]);
    assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
    assert.equal(db.data.auditLog.filter((e) => e.action === 'operator_approval_executed' && e.approvalId === id).length, 1);
  });

  test('營運員金鑰、教練、未登入都不能核准', async () => {
    const { app, db, op, coach, learners, token, loginAs } = await setup();
    const g = makeGroup(db, coach, learners.slice(0, 3));
    const id = await propose(op, g, learners);
    assert.equal((await request(app).post(`/api/admin/ai-operator/approvals/${id}/approve`)).status, 401);
    assert.equal((await request(app).post(`/api/admin/ai-operator/approvals/${id}/approve`).set('Authorization', `Bearer ${token}`)).status, 401);
    const c = await loginAs(coach);
    assert.equal((await approve(c, id)).status, 403);
    assert.equal((await request(app).post(`/api/operator/approvals/${id}/approve`).set('Authorization', `Bearer ${token}`)).status, 403, '營運員端點沒有核准這種東西');
    assert.equal(db.data.aiOperatorApprovals[0].status, 'pending');
  });

  test('拒絕：不執行，之後不能再核准', async () => {
    const { db, op, coach, learners, adminAgent } = await setup();
    const g = makeGroup(db, coach, learners.slice(0, 3));
    const id = await propose(op, g, learners);
    const a = await adminAgent();
    const r = await reject(a, id);
    assert.equal(r.status, 200); assert.equal(r.body.approval.status, 'rejected');
    assert.equal((await approve(a, id)).status, 409);
    assert.ok(db.data.groups.find((x) => x.id === g.id).memberIds.includes(learners[0].id));
  });

  test('7 天沒核准就過期：核准回 410、不執行', async () => {
    const { db, op, coach, learners, adminAgent } = await setup();
    const g = makeGroup(db, coach, learners.slice(0, 3));
    const id = await propose(op, g, learners);
    const rec = db.data.aiOperatorApprovals[0];
    assert.ok(Math.abs(Date.parse(rec.expiresAt) - Date.now() - 7 * DAY) < 5000);
    rec.expiresAt = new Date(Date.now() - 1000).toISOString();
    const a = await adminAgent();
    const r = await approve(a, id);
    assert.equal(r.status, 410); assert.equal(r.body.code, 'EXPIRED');
    assert.equal(rec.status, 'expired');
    assert.ok(db.data.groups.find((x) => x.id === g.id).memberIds.includes(learners[0].id));
  });

  test('清理：未處理且過期的標為過期；處理超過 90 天的紀錄刪除', async () => {
    const { db, op, coach, learners } = await setup();
    const g = makeGroup(db, coach, learners.slice(0, 3));
    await propose(op, g, learners);
    const rec = db.data.aiOperatorApprovals[0];
    rec.expiresAt = new Date(Date.now() - 1000).toISOString();
    assert.deepEqual(sweepApprovals(db), { expired: 1, removed: 0 });
    rec.decidedAt = new Date(Date.now() - 91 * DAY).toISOString();
    assert.deepEqual(sweepApprovals(db), { expired: 0, removed: 1 });
  });

  test('內容快照被改過（雜湊不符）：拒絕執行', async () => {
    const { db, op, coach, learners, adminAgent } = await setup();
    const g = makeGroup(db, coach, learners.slice(0, 3));
    const id = await propose(op, g, learners);
    const rec = db.data.aiOperatorApprovals[0];
    rec.payload.add = [learners[2].id, learners[1].id];
    assert.notEqual(payloadHash(rec.kind, rec.payload), rec.payloadHash);
    const a = await adminAgent();
    const r = await approve(a, id);
    assert.equal(r.status, 409); assert.equal(r.body.code, 'TAMPERED');
    assert.equal(rec.status, 'failed');
    assert.ok(db.data.groups.find((x) => x.id === g.id).memberIds.includes(learners[0].id));
  });

  test('核准時重新檢查前提：班級已封存、學員已不在班上、帳號已停用，都不執行並說明原因', async () => {
    const { db, op, coach, learners, adminAgent } = await setup();
    const a = await adminAgent();

    const g1 = makeGroup(db, coach, learners.slice(0, 3));
    const id1 = await propose(op, g1, learners);
    archiveGroup(db, g1, { reason: 'closed_by_coach' });
    const r1 = await approve(a, id1);
    assert.equal(r1.status, 409); assert.equal(r1.body.code, 'GROUP_ARCHIVED');
    assert.match(r1.body.error, /前提已不成立/);
    assert.ok(g1.memberIds.includes(learners[0].id));

    const g2 = makeGroup(db, coach, learners.slice(0, 3));
    const id2 = await propose(op, g2, learners);
    g2.memberIds = g2.memberIds.filter((x) => x !== learners[0].id); // 別人先把他移走了
    const r2 = await approve(a, id2);
    assert.equal(r2.status, 409); assert.equal(r2.body.code, 'NOT_IN_GROUP');

    const g3 = makeGroup(db, coach, learners.slice(0, 3));
    const id3 = await propose(op, g3, learners);
    learners[3].disabled = true; // 要加入的人被停用
    const r3 = await approve(a, id3);
    assert.equal(r3.status, 409); assert.equal(r3.body.code, 'BAD_MEMBER');
    assert.equal(db.data.aiOperatorApprovals.filter((x) => x.status === 'failed').length, 3);
  });

  test('結案封存、停用帳號、重設設定：核准後才發生', async () => {
    const { db, op, coach, learners, adminAgent } = await setup();
    const a = await adminAgent();
    const g = makeGroup(db, coach, learners);
    const close = await op('post', `/groups/${g.id}/close`);
    const dis = await op('post', `/users/${learners[1].id}/disable`);
    const reset = await op('post', '/company-maturity/config/reset');
    assert.ok(!g.archivedAt && !learners[1].disabled);
    assert.equal((await approve(a, close.body.approvalId)).status, 200);
    assert.ok(db.data.groups.find((x) => x.id === g.id).archivedAt);
    assert.equal(db.data.groups.find((x) => x.id === g.id).archivedReason, 'closed_by_coach');
    assert.equal((await approve(a, dis.body.approvalId)).status, 200);
    assert.equal(learners[1].disabled, true);
    assert.equal((await approve(a, reset.body.approvalId)).status, 200);
    // 封存後營運員不能再碰這個班（也不能解除封存）。
    assert.equal((await op('patch', `/groups/${g.id}`).send({ name: 'x' })).status, 409);
    assert.equal((await op('post', `/groups/${g.id}/unarchive`)).status, 403);
  });

  test('發佈題目文字：沒有草稿被擋；有草稿經核准才發佈', async () => {
    const { db, op, adminAgent } = await setup();
    const a = await adminAgent();
    assert.equal((await op('post', '/assessments/ai-competency/content/publish')).status, 409);
    const d = await a.put('/api/admin/assessment-content/ai-competency/draft').send({ overrides: { questions: { l1: '草稿題目' } } });
    assert.equal(d.status, 200, JSON.stringify(d.body));
    const r = await op('post', '/assessments/ai-competency/content/publish');
    assert.equal(r.status, 202);
    const rec = () => db.data.assessmentContent.find((c) => c.id === 'ai-competency');
    assert.ok(rec().draft && !rec().published, '核准前草稿還在');
    assert.equal((await approve(a, r.body.approvalId)).status, 200);
    assert.equal(rec().draft, null);
    assert.ok(rec().published);
  });

  test('寄信類：沒設定寄信服務時核准會失敗並說明，不會假裝寄出', async () => {
    const { db, op, coach, learners, adminAgent } = await setup();
    const a = await adminAgent();
    const g = makeGroup(db, coach, learners, { startDate: new Date(Date.now() - DAY).toISOString(), endDate: new Date(Date.now() + DAY).toISOString() });
    const r = await op('post', `/groups/${g.id}/notify`).send({ type: 'remind' });
    const res = await approve(a, r.body.approvalId);
    assert.equal(res.status, 409);
    assert.match(res.body.error, /執行失敗/);
    assert.equal(db.data.aiOperatorApprovals[0].status, 'failed');
    assert.ok(db.data.auditLog.some((e) => e.action === 'operator_approval_failed'));
  });
});
