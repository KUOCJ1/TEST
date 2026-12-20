import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {
  createKey, revokeKey, verifyBearer, keyView, hashKey, createOperatorGuards, keysExpiringSoon, sweepKeys,
  MAX_ACTIVE_KEYS, FAIL_LIMIT, FAIL_WINDOW_MS, RATE_PER_MINUTE, WRITE_PER_MINUTE, REVOKED_KEEP_DAYS,
} from '../src/lib/aiOperator.js';
import { setup, DAY } from './helpers/operatorHarness.js';

// AI 營運員 API（E2 金鑰、E3 三級權限、E4 核准、E5 稽核）。
// 測試用的金鑰一律在執行時產生，不寫死任何金鑰字串。

let savedEnv;
beforeEach(() => { savedEnv = { ...process.env }; process.env.AI_OPERATOR_ENABLED = 'true'; delete process.env.AI_OPERATOR_ALLOWED_IPS; });
afterEach(() => { process.env = savedEnv; });

describe('E2 金鑰：格式、儲存、驗證', () => {
  test('格式與只存雜湊：資料庫查不到明文', async () => {
    const { db, token, key } = await setup();
    assert.match(token, /^aiop_[a-z0-9]{8}_[A-Za-z0-9_-]{43}$/);
    assert.equal(key.prefix, token.slice(0, 8));
    const dump = JSON.stringify(db.data);
    assert.ok(!dump.includes(token), '資料庫不可含金鑰明文');
    assert.ok(!dump.includes(token.replace(/^aiop_[a-z0-9]{8}_/, '')), '資料庫不可含金鑰的機密部分');
    assert.equal(key.hash, hashKey(token));
    assert.deepEqual(Object.keys(keyView(key)).sort(), ['createdAt', 'daysLeft', 'expiresAt', 'id', 'lastUsedAt', 'lastUsedIp', 'name', 'prefix', 'revokedAt', 'status']);
  });

  test('到期預設 90 天、最長 180 天；同時有效最多 3 把；名稱必填', async () => {
    const { db, key } = await setup();
    assert.ok(Math.abs(Date.parse(key.expiresAt) - Date.now() - 90 * DAY) < 5000);
    assert.throws(() => createKey(db, { name: 'x', ttlDays: 181 }), (e) => e.code === 'INVALID_TTL');
    assert.throws(() => createKey(db, { name: ' ' }), (e) => e.code === 'INVALID_NAME');
    createKey(db, { name: 'b', ttlDays: 180 }); createKey(db, { name: 'c' });
    assert.equal(MAX_ACTIVE_KEYS, 3);
    assert.throws(() => createKey(db, { name: 'd' }), (e) => e.code === 'TOO_MANY_KEYS');
    revokeKey(db, key.id); // 撤銷後空出名額
    assert.doesNotThrow(() => createKey(db, { name: 'd' }));
  });

  test('verifyBearer：缺少、格式不對、查無、雜湊不符、撤銷、過期', async () => {
    const { db, token, key } = await setup();
    assert.equal(verifyBearer(db, undefined).reason, 'missing');
    assert.equal(verifyBearer(db, 'Bearer nope').reason, 'malformed');
    assert.equal(verifyBearer(db, 'Basic abc').reason, 'missing');
    const wrongSecret = `aiop_${key.keyId}_${'A'.repeat(43)}`;
    assert.equal(verifyBearer(db, `Bearer ${wrongSecret}`).reason, 'unknown');
    assert.equal(verifyBearer(db, `Bearer aiop_deadbeef_${'B'.repeat(43)}`).reason, 'unknown');
    assert.equal(verifyBearer(db, `Bearer ${token}`).ok, true);
    assert.equal(verifyBearer(db, `Bearer ${token}`, Date.now() + 91 * DAY).reason, 'expired');
    revokeKey(db, key.id);
    assert.equal(verifyBearer(db, `Bearer ${token}`).reason, 'revoked');
  });

  test('撤銷或到期超過 90 天的紀錄由定期清理刪除；14 天內到期會提醒', async () => {
    const { db, key } = await setup();
    assert.equal(keysExpiringSoon(db).length, 0);
    key.expiresAt = new Date(Date.now() + 10 * DAY).toISOString();
    assert.equal(keysExpiringSoon(db).length, 1);
    revokeKey(db, key.id, Date.now() - (REVOKED_KEEP_DAYS + 1) * DAY);
    assert.equal(sweepKeys(db), 1);
    assert.equal(db.data.aiOperatorKeys.length, 0);
  });

  test('速率限制元件：每把每分鐘 60 次、寫入 20 次；失敗 10 次封鎖，視窗過後解除', () => {
    let t = 1_700_000_000_000;
    const g = createOperatorGuards({ now: () => t });
    for (let i = 0; i < WRITE_PER_MINUTE; i += 1) assert.equal(g.consume('k', true), null);
    assert.equal(g.consume('k', true)?.scope, 'write');
    for (let i = WRITE_PER_MINUTE; i < RATE_PER_MINUTE; i += 1) assert.equal(g.consume('k', false), null);
    assert.equal(g.consume('k', false)?.scope, 'total');
    assert.equal(g.consume('other', true), null, '另一把金鑰不受影響');
    t += 60_000;
    assert.equal(g.consume('k', true), null, '下一分鐘重新計算');
    for (let i = 0; i < FAIL_LIMIT - 1; i += 1) g.recordFailure('1.2.3.4');
    assert.equal(g.blocked('1.2.3.4'), null);
    g.recordFailure('1.2.3.4');
    assert.ok(g.blocked('1.2.3.4').retryAfterSec > 0);
    t += FAIL_WINDOW_MS + 1000;
    assert.equal(g.blocked('1.2.3.4'), null);
  });
});

describe('E2 端點邊界：總開關、互不通用、限速、白名單', () => {
  test('總開關關閉時，所有營運員端點回 404（即使金鑰正確）', async () => {
    const { op } = await setup();
    process.env.AI_OPERATOR_ENABLED = 'false';
    assert.equal((await op('get', '/status')).status, 404);
    assert.equal((await op('get', '/groups')).status, 404);
    delete process.env.AI_OPERATOR_ENABLED;
    assert.equal((await op('get', '/status')).status, 404, '沒設定＝關閉');
  });

  test('只認 Bearer 金鑰：沒有標頭、只有 cookie 登入都是 401', async () => {
    const { app, adminAgent } = await setup();
    assert.equal((await request(app).get('/api/operator/status')).status, 401);
    const a = await adminAgent();
    assert.equal((await a.get('/api/operator/status')).status, 401, '管理員 cookie 不能打營運員端點');
    assert.equal((await a.get('/api/operator/groups')).status, 401);
  });

  test('金鑰不能打既有端點（管理員、教練、學員、公開），一律 401', async () => {
    const { app, token, adminAgent } = await setup();
    for (const p of ['/api/admin/overview', '/api/admin/system-status', '/api/coach/groups', '/api/auth/me', '/api/health', '/api/public/ai-maturity/config', '/api/assessments']) {
      const r = await request(app).get(p).set('Authorization', `Bearer ${token}`);
      assert.equal(r.status, 401, p);
      assert.equal(r.body.code, 'OPERATOR_KEY_NOT_ACCEPTED', p);
    }
    // 就算同時帶著管理員 cookie 也一樣：金鑰標頭一出現就拒絕。
    const a = await adminAgent();
    assert.equal((await a.get('/api/admin/overview').set('Authorization', `Bearer ${token}`)).status, 401);
    assert.equal((await a.get('/api/admin/overview')).status, 200, '沒帶金鑰標頭時管理員照常可用');
  });

  test('錯誤金鑰、過期、撤銷：401；撤銷與過期才告知原因，其餘同一個訊息', async () => {
    const { app, db, token, key } = await setup();
    const call = (t) => request(app).get('/api/operator/status').set('Authorization', `Bearer ${t}`);
    const unknown = await call(`aiop_${key.keyId}_${'A'.repeat(43)}`);
    const malformed = await call('nonsense');
    assert.equal(unknown.status, 401); assert.equal(malformed.status, 401);
    assert.deepEqual(unknown.body, malformed.body, '查無與格式不對的回應完全相同');
    key.expiresAt = new Date(Date.now() - 1000).toISOString();
    const exp = await call(token);
    assert.equal(exp.status, 401); assert.equal(exp.body.code, 'KEY_EXPIRED');
    key.expiresAt = new Date(Date.now() + DAY).toISOString();
    revokeKey(db, key.id);
    const rev = await call(token);
    assert.equal(rev.status, 401); assert.equal(rev.body.code, 'KEY_REVOKED');
  });

  test('限速：連續打超過每分鐘 60 次會回 429 與 Retry-After', async () => {
    const { op } = await setup();
    const codes = [];
    let retry = null;
    for (let i = 0; i < 130; i += 1) {
      const r = await op('get', '/groups');
      codes.push(r.status);
      if (r.status === 429) retry = r.headers['retry-after'];
    }
    assert.ok(codes.includes(429), '130 次請求內一定會被限速');
    assert.ok(retry && Number(retry) > 0);
    assert.ok(codes.filter((c) => c === 200).length <= 120);
  });

  test('同一 IP 驗證失敗 10 次：之後連正確金鑰也 429，並寫稽核（不含金鑰）', async () => {
    const { app, db, token, key } = await setup();
    for (let i = 0; i < FAIL_LIMIT; i += 1) {
      const r = await request(app).get('/api/operator/status').set('Authorization', `Bearer aiop_${key.keyId}_${'Z'.repeat(43)}`);
      assert.equal(r.status, 401);
    }
    const blocked = await request(app).get('/api/operator/status').set('Authorization', `Bearer ${token}`);
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.code, 'TOO_MANY_FAILURES');
    const entry = db.data.auditLog.find((e) => e.action === 'operator_auth_blocked');
    assert.ok(entry && entry.ip);
    assert.ok(!JSON.stringify(db.data.auditLog).includes(token));
    assert.ok(!JSON.stringify(db.data.auditLog).includes('Z'.repeat(43)));
  });

  test('IP 白名單：不在清單回 403；在清單可用（空白＝不限制）', async () => {
    const { app, token } = await setup({ trustProxy: 1 });
    process.env.AI_OPERATOR_ALLOWED_IPS = '203.0.113.9, 198.51.100.7';
    const call = (ip) => request(app).get('/api/operator/groups').set('Authorization', `Bearer ${token}`).set('X-Forwarded-For', ip);
    assert.equal((await call('192.0.2.1')).status, 403);
    assert.equal((await call('203.0.113.9')).status, 200);
    assert.equal((await call('198.51.100.7')).status, 200);
    process.env.AI_OPERATOR_ALLOWED_IPS = '';
    assert.equal((await call('192.0.2.1')).status, 200);
  });
});


describe('管理端：產生、列出、撤銷金鑰（需兩步驟驗證）', () => {
  test('沒啟用兩步驟驗證不能產生；驗證碼錯誤 401；正確 201 且明文只回一次', async () => {
    const { app, db, adminAgent, enableTotp, codeAt, token } = await setup();
    const a = await adminAgent();
    const no2fa = await a.post('/api/admin/ai-operator/keys').send({ name: 'x', totpCode: '123456' });
    assert.equal(no2fa.status, 400); assert.equal(no2fa.body.code, 'TOTP_NOT_ENABLED');

    enableTotp();
    const bad = await a.post('/api/admin/ai-operator/keys').send({ name: '新金鑰', totpCode: '000000' });
    assert.equal(bad.status, 401); assert.equal(bad.body.code, 'INVALID_TOTP');
    assert.equal(db.data.aiOperatorKeys.length, 1, '驗證失敗不會產生金鑰');

    const code = codeAt();
    const created = await a.post('/api/admin/ai-operator/keys').send({ name: '新金鑰', ttlDays: 30, totpCode: code });
    assert.equal(created.status, 201);
    assert.match(created.body.token, /^aiop_[a-z0-9]{8}_[A-Za-z0-9_-]{43}$/);
    assert.notEqual(created.body.token, token);
    assert.equal(created.body.key.name, '新金鑰');
    assert.ok(!('hash' in created.body.key) && !('token' in created.body.key));

    // 同一組驗證碼不能重複使用（防重放）。
    const replay = await a.post('/api/admin/ai-operator/keys').send({ name: '第三把', totpCode: code });
    assert.equal(replay.status, 401);

    // 列表永遠沒有明文與雜湊。
    const list = await a.get('/api/admin/ai-operator/keys');
    assert.equal(list.status, 200);
    assert.equal(list.body.keys.length, 2);
    const dump = JSON.stringify(list.body);
    assert.ok(!dump.includes(created.body.token) && !dump.includes(created.body.token.replace(/^aiop_[a-z0-9]{8}_/, '')));
    assert.ok(!dump.includes('"hash"'));
    // 新金鑰真的能用。
    assert.equal((await request(app).get('/api/operator/status').set('Authorization', `Bearer ${created.body.token}`)).status, 200, '新金鑰可以用');
    // 稽核有記，但不含金鑰。
    const audit = db.data.auditLog.find((e) => e.action === 'operator_key_create');
    assert.ok(audit && audit.keyName === '新金鑰');
    assert.ok(!JSON.stringify(db.data.auditLog).includes(created.body.token));
  });

  test('撤銷：立即生效；一般管理員以外（教練、學員）不能管理金鑰', async () => {
    const { app, db, key, token, adminAgent, coach, loginAs, op } = await setup();
    assert.equal((await op('get', '/status')).status, 200);
    const a = await adminAgent();
    const rev = await a.delete(`/api/admin/ai-operator/keys/${key.id}`);
    assert.equal(rev.status, 200); assert.equal(rev.body.key.status, 'revoked');
    const after = await op('get', '/status');
    assert.equal(after.status, 401); assert.equal(after.body.code, 'KEY_REVOKED');
    assert.ok(db.data.auditLog.some((e) => e.action === 'operator_key_revoke'));
    const c = await loginAs(coach);
    assert.equal((await c.get('/api/admin/ai-operator/keys')).status, 403);
    assert.equal((await request(app).get('/api/admin/ai-operator/keys').set('Authorization', `Bearer ${token}`)).status, 401);
  });
});
