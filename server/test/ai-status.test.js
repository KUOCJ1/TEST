import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { classifyUpstream, studentResponse, safeUpstreamError } from '../src/lib/aiStatus.js';

// AI 小幫手：上游錯誤分流、日誌、管理後台「AI 服務狀態」。

const JWT_SECRET = 'test-secret-please-change';
const SECRET_KEY = 'sk-or-v1-THIS_MUST_NEVER_APPEAR_ANYWHERE_1234567890';
async function setup() {
  const db = createDb(':memory:');
  const app = createApp({ db, jwtSecret: JWT_SECRET });
  const pw = await hashPassword('abcdef12');
  const mk = (name, role) => ({ id: randomUUID(), name, email: `${name}@b.co`, role, passwordHash: pw, createdAt: new Date().toISOString(), profile: { company: 'X', title: 'Y' } });
  const admin = mk('admin', 'admin'); const user = mk('user', 'user'); const coach = mk('coach', 'coach');
  db.data.users.push(admin, user, coach);
  const login = async (u) => { const a = request.agent(app); await a.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }); return a; };
  return { db, app, admin, user, coach, login };
}
const msg = { messages: [{ role: 'user', content: 'hi' }] };
const mockErr = (t, status, body = {}) => t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status, json: async () => body }));

describe('AI 小幫手：錯誤分流', () => {
  let saved; let logs;
  beforeEach((t) => { saved = process.env.OPENROUTER_API_KEY; process.env.OPENROUTER_API_KEY = SECRET_KEY; logs = []; t.mock.method(console, 'error', (...a) => logs.push(a.join(' '))); });
  afterEach(() => { if (saved === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = saved; });

  test('分類：401／403 金鑰、402 額度、404 模型、429 限流、5xx 上游', () => {
    assert.equal(classifyUpstream(401).kind, 'auth');
    assert.equal(classifyUpstream(403).kind, 'auth');
    assert.equal(classifyUpstream(402).kind, 'credits');
    assert.equal(classifyUpstream(404).kind, 'model');
    assert.equal(classifyUpstream(429).kind, 'rate_limit');
    assert.equal(classifyUpstream(503).kind, 'upstream');
    assert.equal(studentResponse('auth').http, 503);
    assert.equal(studentResponse('rate_limit').http, 429);
  });

  test('學員看到的訊息：金鑰／額度問題不要求聯絡管理員；細節（AI_AUTH_ERROR 等）不外洩', async (t) => {
    const { app, user, login } = await setup();
    const a = await login(user);
    for (const [status, expectMsg] of [[401, '小幫手暫時無法使用，請稍後再試。'], [402, '小幫手暫時無法使用，請稍後再試。'], [404, '小幫手暫時無法使用，請稍後再試。'], [500, '小幫手暫時無法使用，請稍後再試。']]) {
      mockErr(t, status, { error: { code: status, message: 'upstream detail' } });
      const res = await a.post('/api/chat').send(msg);
      assert.equal(res.status, 503);
      assert.deepEqual(res.body, { code: 'AI_UNAVAILABLE', error: expectMsg });
      assert.doesNotMatch(JSON.stringify(res.body), /管理員|AUTH|CREDITS|upstream detail/);
      t.mock.restoreAll(); t.mock.method(console, 'error', (...x) => logs.push(x.join(' ')));
    }
    mockErr(t, 429);
    const busy = await a.post('/api/chat').send(msg);
    assert.equal(busy.status, 429);
    assert.deepEqual(busy.body, { code: 'AI_RATE_LIMIT', error: '目前使用人數較多，請稍後再試。' });
    assert.ok(app);
  });

  test('日誌記錄上游狀態碼、上游錯誤代碼、分類與時間；金鑰不會出現在日誌', async (t) => {
    const { user, login } = await setup();
    const a = await login(user);
    for (const status of [401, 402, 429, 502]) {
      mockErr(t, status, { error: { code: status, message: `bad key ${SECRET_KEY} Bearer ${SECRET_KEY}` } });
      await a.post('/api/chat').send(msg);
      t.mock.restoreAll(); t.mock.method(console, 'error', (...x) => logs.push(x.join(' ')));
    }
    const lines = logs.filter((l) => l.startsWith('[ai-chat] 上游失敗'));
    assert.equal(lines.length, 4);
    const parsed = lines.map((l) => JSON.parse(l.slice('[ai-chat] 上游失敗 '.length)));
    assert.deepEqual(parsed.map((p) => [p.status, p.kind]), [[401, 'auth'], [402, 'credits'], [429, 'rate_limit'], [502, 'upstream']]);
    assert.ok(parsed.every((p) => p.at && p.upstreamCode != null));
    assert.ok(!logs.join('\n').includes('THIS_MUST_NEVER_APPEAR'));
  });

  test('連不到上游、未設定金鑰：同樣回 503 AI_UNAVAILABLE 並記錄分類', async (t) => {
    const { user, login } = await setup();
    const a = await login(user);
    t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('fetch failed'); });
    const r1 = await a.post('/api/chat').send(msg);
    assert.equal(r1.status, 503); assert.equal(r1.body.code, 'AI_UNAVAILABLE');
    delete process.env.OPENROUTER_API_KEY;
    const r2 = await a.post('/api/chat').send(msg);
    assert.equal(r2.status, 503); assert.equal(r2.body.code, 'AI_UNAVAILABLE');
    const kinds = logs.filter((l) => l.startsWith('[ai-chat]')).map((l) => JSON.parse(l.slice('[ai-chat] 上游失敗 '.length)).kind);
    assert.deepEqual(kinds, ['network', 'not_configured']);
  });

  test('safeUpstreamError 遮掉長得像金鑰的字串並限制長度', () => {
    const out = safeUpstreamError({ error: { code: 401, message: `invalid ${SECRET_KEY} ${'x'.repeat(500)}` } });
    assert.ok(!out.message.includes('THIS_MUST_NEVER'));
    assert.ok(out.message.length <= 200);
  });
});

describe('管理後台：AI 服務狀態', () => {
  let saved;
  beforeEach((t) => { saved = process.env.OPENROUTER_API_KEY; process.env.OPENROUTER_API_KEY = SECRET_KEY; t.mock.method(console, 'error', () => {}); });
  afterEach(() => { if (saved === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = saved; });

  test('失敗後狀態頁顯示最近一次失敗（狀態碼、上游代碼、分類、時間），成功後顯示最近一次成功；不含金鑰', async (t) => {
    const { admin, user, login } = await setup();
    const u = await login(user); const adm = await login(admin);
    mockErr(t, 401, { error: { code: 401, message: 'User not found.' } });
    await u.post('/api/chat').send(msg);
    let view = (await adm.get('/api/admin/system-status')).body.ai;
    assert.equal(view.configured, true);
    assert.equal(view.lastFailure.status, 401);
    assert.equal(view.lastFailure.kind, 'auth');
    assert.equal(view.lastFailure.upstreamCode, '401');
    assert.ok(view.lastFailure.at);
    assert.equal(view.consecutiveFailures, 1);
    assert.equal(view.lastSuccess, null);
    t.mock.restoreAll(); t.mock.method(console, 'error', () => {});
    t.mock.method(globalThis, 'fetch', async () => ({ ok: true, status: 200, body: (async function* () { yield Buffer.from('data: {"choices":[{"delta":{"content":"你好"}}]}\n\n'); })() }));
    const ok = await u.post('/api/chat').send(msg);
    assert.equal(ok.status, 200);
    view = (await adm.get('/api/admin/ai-status')).body;
    assert.equal(view.lastSuccess.status, 200);
    assert.equal(view.consecutiveFailures, 0);
    assert.ok(!JSON.stringify(view).includes('THIS_MUST_NEVER'));
    assert.ok(!JSON.stringify((await adm.get('/api/admin/system-status')).body).includes('THIS_MUST_NEVER'));
  });

  test('測試連線：送最短請求並記錄結果；只有管理員能用（學員、教練 403）', async (t) => {
    const { admin, user, coach, login } = await setup();
    const adm = await login(admin);
    for (const who of [user, coach]) {
      const a = await login(who);
      assert.equal((await a.post('/api/admin/ai-status/test')).status, 403);
      assert.equal((await a.get('/api/admin/ai-status')).status, 403);
    }
    const mock = mockErr(t, 402, { error: { code: 402, message: 'Insufficient credits' } });
    const res = await adm.post('/api/admin/ai-status/test');
    assert.equal(res.body.result.ok, false);
    assert.equal(res.body.result.kind, 'credits');
    assert.equal(res.body.status.lastFailure.source, 'test');
    const sent = JSON.parse(mock.mock.calls[0].arguments[1].body);
    assert.equal(sent.max_tokens, 5);
    assert.equal(sent.messages.length, 1);
    assert.ok(!JSON.stringify(res.body).includes('THIS_MUST_NEVER'));
  });
});
