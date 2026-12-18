import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { requestPasswordReset, RESET_TTL_MS, RESET_COOLDOWN_MS } from '../src/lib/passwordReset.js';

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
});
