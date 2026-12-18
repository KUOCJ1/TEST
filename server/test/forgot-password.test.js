import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { requestPasswordReset, queuePasswordReset, RESET_TTL_MS, RESET_COOLDOWN_MS } from '../src/lib/passwordReset.js';

// 自助忘記密碼（Sprint 53）。

async function setup() {
  const db = createDb(':memory:');
  const pw = await hashPassword('abcdef12');
  const mk = (email, extra = {}) => ({ id: randomUUID(), name: '甲', email, role: 'user', passwordHash: pw, createdAt: new Date().toISOString(), ...extra });
  db.data.users.push(mk('a@b.co'), mk('off@b.co', { disabled: true }), mk('g@b.co', { passwordHash: null, googleSub: 'g1' }));
  const sent = [];
  const send = async (m) => { sent.push(m); return { ok: true }; };
  return { db, sent, send };
}

describe('忘記密碼', () => {
  test('寄出重設連結（1 小時有效）；連結可以重設密碼，且只能用一次', async () => {
    const { db, sent, send } = await setup();
    const out = await requestPasswordReset(db, ' A@B.co ', { send, configured: true });
    assert.equal(out.status, 'sent');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'a@b.co');
    const token = /\?reset=([0-9a-f]+)/.exec(sent[0].text)[1];
    const u = db.data.users.find((x) => x.email === 'a@b.co');
    assert.ok(u.resetTokenExpires - Date.now() <= RESET_TTL_MS);
    assert.notEqual(u.resetTokenHash, token); // 只存雜湊
    const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
    const ok = await request(app).post('/api/auth/reset-password').send({ token, newPassword: 'NewPass987x' });
    assert.equal(ok.status, 200);
    assert.equal((await request(app).post('/api/auth/login').send({ email: 'a@b.co', password: 'NewPass987x' })).status, 200);
    assert.equal((await request(app).post('/api/auth/reset-password').send({ token, newPassword: 'Another987x' })).body.code, 'INVALID_RESET_TOKEN');
  });

  test('不洩漏帳號是否存在：沒有的、停用的都回成功但不寄信；60 秒內只寄一次；Google 帳號（沒密碼）也能設定密碼', async () => {
    const { db, sent, send } = await setup();
    assert.equal((await requestPasswordReset(db, 'nobody@b.co', { send, configured: true })).status, 'skipped');
    assert.equal((await requestPasswordReset(db, 'off@b.co', { send, configured: true })).status, 'skipped');
    assert.equal(sent.length, 0);
    const t0 = Date.now();
    assert.equal((await requestPasswordReset(db, 'a@b.co', { send, configured: true, now: t0 })).status, 'sent');
    assert.equal((await requestPasswordReset(db, 'a@b.co', { send, configured: true, now: t0 + 1000 })).status, 'skipped');
    assert.equal((await requestPasswordReset(db, 'a@b.co', { send, configured: true, now: t0 + RESET_COOLDOWN_MS + 1 })).status, 'sent');
    assert.equal((await requestPasswordReset(db, 'g@b.co', { send, configured: true })).status, 'sent');
    assert.equal(sent.length, 3);
  });

  test('寄信失敗不留權杖也不啟動冷卻；沒設定寄信回 mail_not_configured', async () => {
    const { db } = await setup();
    const fail = async () => ({ ok: false });
    assert.equal((await requestPasswordReset(db, 'a@b.co', { send: fail, configured: true })).status, 'send_failed');
    const u = db.data.users.find((x) => x.email === 'a@b.co');
    assert.equal(u.resetTokenHash, undefined);
    assert.equal(u.resetSentAt, undefined);
    assert.equal((await requestPasswordReset(db, 'a@b.co', { configured: false })).status, 'mail_not_configured');
  });

  test('API：格式錯誤 400；沒設定 SMTP 回 503 並提示聯絡信箱；有帳號與沒帳號回應相同', async () => {
    const { db } = await setup();
    const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
    assert.equal((await request(app).post('/api/auth/forgot-password').send({ email: 'x' })).status, 400);
    const prev = { h: process.env.SMTP_HOST, u: process.env.SMTP_USER, p: process.env.SMTP_PASS };
    delete process.env.SMTP_HOST; delete process.env.SMTP_USER; delete process.env.SMTP_PASS;
    const r = await request(app).post('/api/auth/forgot-password').send({ email: 'a@b.co' });
    assert.equal(r.status, 503);
    assert.match(r.body.error, /info@rong-rise\.com/);
    if (prev.h) process.env.SMTP_HOST = prev.h;
    if (prev.u) process.env.SMTP_USER = prev.u;
    if (prev.p) process.env.SMTP_PASS = prev.p;
  });

  test('Google 帳號（沒有密碼）按忘記密碼：回應與一般帳號相同，但寄的是「請用 Google 登入」，沒有重設連結、也不留權杖', async () => {
    const { db, sent, send } = await setup();
    const out = await requestPasswordReset(db, 'g@b.co', { send, configured: true });
    assert.equal(out.status, 'sent'); // 對外與一般帳號相同
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /Google/);
    assert.match(sent[0].text, /使用 Google 帳號繼續/);
    assert.doesNotMatch(sent[0].text, /\?reset=/);
    const u = db.data.users.find((x) => x.email === 'g@b.co');
    assert.equal(u.resetTokenHash, undefined);
    assert.ok(u.resetSentAt); // 冷卻照常
    assert.equal((await requestPasswordReset(db, 'g@b.co', { send, configured: true, now: Date.now() + 1000 })).status, 'skipped');
  });

  test('已登入的 Google 帳號按「設定密碼」：寄帶連結的信，點連結設定後可以用密碼登入；已有密碼的不能用這支', async () => {
    const { db, sent, send } = await setup();
    const out = await requestPasswordReset(db, 'g@b.co', { send, configured: true, purpose: 'set-password' });
    assert.equal(out.status, 'sent');
    assert.match(sent[0].subject, /設定/);
    const token = /\?reset=([0-9a-f]+)/.exec(sent[0].text)[1];
    const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
    assert.equal((await request(app).post('/api/auth/reset-password').send({ token, newPassword: 'NewPass987x' })).status, 200);
    assert.equal((await request(app).post('/api/auth/login').send({ email: 'g@b.co', password: 'NewPass987x' })).status, 200);
    // 路由：需要登入；已經有密碼的回 400
    assert.equal((await request(app).post('/api/auth/password/set-request')).status, 401);
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ email: 'g@b.co', password: 'NewPass987x' });
    const r = await agent.post('/api/auth/password/set-request');
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'HAS_PASSWORD');
  });

  test('沒有密碼的 Google 帳號：設定密碼的路由在沒有寄信服務時回 503 並提示聯絡信箱；變更密碼的說明不再要人找管理員', async () => {
    const { db } = await setup();
    const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
    // 用 Google 登入拿到 session：直接簽 cookie 太繁，改由 token 驗證用的測試金鑰流程已在 google-login.test.js；這裡直接改 DB 並登入用密碼設定前的帳號
    db.data.users.push({ id: randomUUID(), name: '乙', email: 'g2@b.co', role: 'user', passwordHash: null, googleSub: 'g2', emailVerifiedAt: new Date().toISOString(), createdAt: new Date().toISOString(), consent: { version: 'x' } });
    const { signToken } = await import('../src/auth.js');
    const u = db.data.users.find((x) => x.email === 'g2@b.co');
    const cookie = `aiassess_token=${signToken({ sub: u.id, v: 0 }, 'test-secret-please-change')}`;
    const prev = { h: process.env.SMTP_HOST, u: process.env.SMTP_USER, p: process.env.SMTP_PASS };
    delete process.env.SMTP_HOST; delete process.env.SMTP_USER; delete process.env.SMTP_PASS;
    const r = await request(app).post('/api/auth/password/set-request').set('Cookie', cookie);
    assert.equal(r.status, 503);
    assert.match(r.body.error, /info@rong-rise\.com/);
    const change = await request(app).post('/api/auth/password').set('Cookie', cookie).send({ currentPassword: '', newPassword: 'NewPass987x' });
    assert.equal(change.body.code, 'NO_PASSWORD');
    assert.doesNotMatch(change.body.error, /管理員/);
    assert.match(change.body.error, /設定密碼/);
    if (prev.h) process.env.SMTP_HOST = prev.h;
    if (prev.u) process.env.SMTP_USER = prev.u;
    if (prev.p) process.env.SMTP_PASS = prev.p;
  });

  test('B4：回應時間與有沒有帳號無關——寄信排進背景，存在、不存在、冷卻中都立刻回；信照樣寄出', async () => {
    const { db } = await setup();
    const sent = [];
    const slowSend = async (m) => { await new Promise((r) => setTimeout(r, 300)); sent.push(m); return { ok: true }; };
    const time = (fn) => { const t = performance.now(); fn(); return performance.now() - t; };
    let q1; let q2; let q3;
    const tNone = time(() => { q1 = queuePasswordReset(db, 'nobody@b.co', { send: slowSend, configured: true }); });
    const tExist = time(() => { q2 = queuePasswordReset(db, 'a@b.co', { send: slowSend, configured: true }); });
    assert.ok(tNone < 20 && tExist < 20, `排程呼叫要立刻返回：${tNone} / ${tExist}`);
    assert.equal(sent.length, 0); // 信還在背景
    assert.equal((await q1.done).status, 'skipped');
    assert.equal((await q2.done).status, 'sent');
    assert.equal(sent.length, 1);
    const tCool = time(() => { q3 = queuePasswordReset(db, 'a@b.co', { send: slowSend, configured: true, now: Date.now() + 1000 }); });
    assert.ok(tCool < 20);
    assert.equal((await q3.done).status, 'skipped');
  });

  test('B4：路由層——存在的與不存在的 Email 回應內容一致、回應時間都很短（寄信失敗也不影響回應）', async () => {
    const { db } = await setup();
    const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
    const prev = { h: process.env.SMTP_HOST, u: process.env.SMTP_USER, p: process.env.SMTP_PASS, port: process.env.SMTP_PORT };
    // 設成連不上的寄信主機：寄信會在背景失敗，回應不應該等它
    process.env.SMTP_HOST = '127.0.0.1'; process.env.SMTP_PORT = '1'; process.env.SMTP_USER = 'u'; process.env.SMTP_PASS = 'p';
    const t = async (email) => { const s = performance.now(); const r = await request(app).post('/api/auth/forgot-password').send({ email }); return { ms: performance.now() - s, status: r.status, body: r.body }; };
    const none = await t('nobody@b.co');
    const exist = await t('a@b.co');
    assert.deepEqual({ status: none.status, body: none.body }, { status: exist.status, body: exist.body });
    assert.equal(exist.status, 200);
    assert.ok(Math.abs(exist.ms - none.ms) < 150, `回應時間差 ${Math.abs(exist.ms - none.ms)} ms`);
    await new Promise((r) => setTimeout(r, 300)); // 讓背景寄信失敗的日誌先跑完
    for (const [k, v] of Object.entries({ SMTP_HOST: prev.h, SMTP_USER: prev.u, SMTP_PASS: prev.p, SMTP_PORT: prev.port })) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });
});
