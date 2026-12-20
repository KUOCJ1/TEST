import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import express from 'express';
import { createDb } from '../src/db.js';
import { createKey } from '../src/lib/aiOperator.js';
import { createOperatorRouter } from '../src/routes/operator.js';
import { setup, makeGroup, addSelfSubmission } from './helpers/operatorHarness.js';

// E5：稽核、監控、防外洩。

let savedEnv; let logs; let restore = [];
beforeEach((t) => {
  savedEnv = { ...process.env }; process.env.AI_OPERATOR_ENABLED = 'true'; delete process.env.AI_OPERATOR_ALLOWED_IPS;
  logs = [];
  for (const m of ['log', 'error', 'warn', 'info']) restore.push(t.mock.method(console, m, (...a) => logs.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '))));
});
afterEach(() => { process.env = savedEnv; restore = []; });

describe('E5 稽核：每次營運員呼叫都留紀錄，只記欄位名稱', () => {
  test('呼叫紀錄含金鑰名稱、等級、方法與路徑、結果碼；請求的值不進稽核', async () => {
    const { db, op, coach } = await setup();
    const made = await op('post', '/groups').send({ coachId: coach.id, name: 'MARKER-班名-12345', companyName: 'MARKER-公司' });
    assert.equal(made.status, 201);
    await op('get', '/groups');
    await op('patch', '/groups/ghost').send({ name: 'x' });
    await op('delete', '/users/ghost'); // C 級
    const calls = db.data.auditLog.filter((e) => e.action === 'operator_call');
    assert.equal(calls.length, 4);
    const create = calls[0];
    assert.equal(create.actor, 'ai_operator');
    assert.equal(create.keyName, '測試金鑰');
    assert.equal(create.tier, 'A'); assert.equal(create.method, 'POST'); assert.equal(create.path, '/api/operator/groups'); assert.equal(create.status, 201);
    assert.deepEqual(create.fields.sort(), ['coachId', 'companyName', 'name']);
    assert.equal(calls[1].path, '/api/operator/groups'); assert.equal(calls[1].status, 200);
    assert.equal(calls[2].status, 404);
    assert.equal(calls[3].tier, 'C'); assert.equal(calls[3].status, 403);
    // 值不進「呼叫紀錄」（個人資料與機密都只看欄位名稱）。
    const dump = JSON.stringify(calls);
    assert.ok(!dump.includes('MARKER-'), '請求內容的值不能進呼叫紀錄');
    assert.ok(!dump.includes(coach.id), '請求內容的值（coachId）不能進呼叫紀錄');
  });

  test('B 級提出時的呼叫紀錄帶 approvalId；管理員稽核頁可依 actor 篩選', async () => {
    const { db, op, coach, learners, adminAgent } = await setup();
    const g = makeGroup(db, coach, learners);
    const r = await op('post', `/groups/${g.id}/close`);
    const a = await adminAgent();
    const filtered = await a.get('/api/admin/audit-log?actor=ai_operator');
    assert.equal(filtered.status, 200);
    assert.ok(filtered.body.entries.length >= 1);
    assert.ok(filtered.body.entries.every((e) => e.actor === 'ai_operator'));
    assert.ok(filtered.body.entries.some((e) => e.approvalId === r.body.approvalId && e.tier === 'B'));
    const none = await a.get('/api/admin/audit-log?actor=nobody');
    assert.equal(none.body.entries.length, 0);
  });
});

describe('E5 監控：活動、到期提醒、工作台', () => {
  test('營運員活動：今日呼叫數、最近紀錄；金鑰 14 天內到期會提醒；工作台有待核准件數', async () => {
    const { db, op, coach, learners, key, adminAgent } = await setup();
    const a = await adminAgent();
    const g = makeGroup(db, coach, learners);
    await op('get', '/status'); await op('get', '/groups');
    await op('post', `/groups/${g.id}/close`);
    let act = await a.get('/api/admin/ai-operator/activity');
    assert.equal(act.status, 200);
    assert.equal(act.body.callsToday, 3);
    assert.equal(act.body.pendingApprovals, 1);
    assert.equal(act.body.keysExpiringSoon.length, 0);
    assert.equal(act.body.recent[0].path, '/api/operator/groups/:id/close');
    assert.ok(!JSON.stringify(act.body).includes('fields'), '活動只有路徑與結果碼');

    key.expiresAt = new Date(Date.now() + 9 * 86400000).toISOString();
    act = await a.get('/api/admin/ai-operator/activity');
    assert.equal(act.body.keysExpiringSoon.length, 1);
    assert.equal(act.body.keysExpiringSoon[0].name, '測試金鑰');

    const wb = await a.get('/api/admin/workbench');
    assert.equal(wb.status, 200);
    assert.equal(wb.body.aiOperator.enabled, true);
    assert.equal(wb.body.aiOperator.pendingApprovals, 1);
    assert.equal(wb.body.aiOperator.keysExpiringSoon.length, 1);
    assert.equal(wb.body.aiOperator.callsToday, 3);
  });

  test('營運員讀不到不該讀的：回應裡沒有個人分數、個人 id、Email', async () => {
    const { db, op, coach, learners } = await setup();
    const g = makeGroup(db, coach, learners);
    for (const l of learners) { addSelfSubmission(db, l, g, 'pre', 3.5); addSelfSubmission(db, l, g, 'post', 4.2); }
    const bodies = [await op('get', '/groups'), await op('get', `/groups/${g.id}`), await op('get', `/groups/${g.id}/report`), await op('get', '/status')];
    const dump = JSON.stringify(bodies.map((r) => r.body));
    for (const l of learners) assert.ok(!dump.includes(l.id) && !dump.includes(l.email) && !dump.includes(l.name), '不含學員身分');
    assert.ok(!dump.includes(coach.id) && !dump.includes(coach.email));
    const rep = bodies[2].body.report;
    assert.equal(rep.phases.pre.available, true);
    assert.equal(rep.phases.pre.dimensions[0].average, 3.5);
  });
});

describe('E5 防外洩：Authorization 標頭與金鑰不進日誌', () => {
  test('各種情境（成功、失敗、被封鎖、錯誤、壞 JSON、錯誤金鑰）的日誌都不含金鑰', async () => {
    const { app, db, op, coach, learners, token, key } = await setup();
    const secretPart = token.replace(/^aiop_[a-z0-9]{8}_/, '');
    const g = makeGroup(db, coach, learners);
    await op('get', '/status');
    await op('post', '/groups').send({ coachId: coach.id, name: '班' });
    await op('post', `/groups/${g.id}/close`);
    await op('delete', '/users/x');
    await request(app).get('/api/operator/status').set('Authorization', `Bearer aiop_${key.keyId}_${'Q'.repeat(43)}`);
    await request(app).get('/api/admin/overview').set('Authorization', `Bearer ${token}`);
    // 壞 JSON：Express 的錯誤處理會記日誌。
    await request(app).post('/api/operator/groups').set('Authorization', `Bearer ${token}`).set('Content-Type', 'application/json').send('{"bad json');
    for (let i = 0; i < 12; i += 1) await request(app).get('/api/operator/status').set('Authorization', `Bearer aiop_${key.keyId}_${'R'.repeat(43)}`);
    await op('get', '/status'); // 被封鎖
    const all = logs.join('\n');
    assert.ok(all.length > 0, '有日誌才有意義');
    assert.ok(!all.includes(token), '日誌不得含金鑰');
    assert.ok(!all.includes(secretPart), '日誌不得含金鑰的機密部分');
    assert.ok(!/Authorization/i.test(all), '日誌不得出現 Authorization 標頭');
    assert.ok(!/Bearer\s+aiop_/i.test(all));
    assert.ok(!all.includes('Q'.repeat(43)) && !all.includes('R'.repeat(43)));
  });

  test('處理函式丟出錯誤（500）：回給營運員的是通用訊息，日誌與稽核不含金鑰或請求內容', async () => {
    const db = createDb(':memory:');
    const { token } = createKey(db, { name: 'k' });
    const ctx = { coach: async () => { throw new Error('boom internal detail'); }, admin: async () => { throw new Error('x'); }, company: async () => { throw new Error('x'); } };
    db.data.users.push({ id: 'c1', role: 'coach', name: 'c', email: 'c@b.co' });
    const app = express(); app.set('trust proxy', 0);
    app.use(express.json());
    app.use('/api/operator', createOperatorRouter({ db, ctx }));
    const r = await request(app).post('/api/operator/groups').set('Authorization', `Bearer ${token}`).send({ coachId: 'c1', name: 'PRIVATE-NAME' });
    assert.equal(r.status, 500);
    assert.deepEqual(r.body, { code: 'SERVER_ERROR', error: '伺服器發生錯誤，請稍後再試' });
    const all = logs.join('\n') + JSON.stringify(db.data.auditLog);
    assert.ok(!all.includes(token) && !all.includes(token.replace(/^aiop_[a-z0-9]{8}_/, '')));
    assert.ok(!all.includes('PRIVATE-NAME'));
    assert.ok(!/Authorization/i.test(all));
  });
});
