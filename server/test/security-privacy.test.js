import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { hotp, base32Encode, base32Decode, verifyTotp, encryptSecret, decryptSecret, newRecoveryCodes, consumeRecoveryCode } from '../src/lib/totp.js';
import { sendGroupDeadlineReminders, sendRaterNudges } from '../src/lib/autoReminders.js';
import { senderFactory } from '../src/lib/reminders.js';
import { exportUserData } from '../src/lib/accountDeletion.js';

const SECRET = 'test-secret-please-change';
const PW = 'abcdef12';

async function boot(role = 'coach') {
  const db = createDb(':memory:');
  db.data.users.push({ id: 'c1', name: '教練', email: 'c@b.co', role, passwordHash: await hashPassword(PW) });
  const app = createApp({ db, jwtSecret: SECRET });
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email: 'c@b.co', password: PW });
  return { db, app, agent };
}
const codeNow = (secret, offset = 0) => hotp(secret, Math.floor(Date.now() / 1000 / 30) + offset);

describe('TOTP 核心', () => {
  test('RFC 6238 測試向量（SHA1）與 base32 往返', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    assert.equal(secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    assert.deepEqual(base32Decode(secret), Buffer.from('12345678901234567890'));
    assert.equal(hotp(secret, Math.floor(59 / 30)).slice(-6), '287082'.slice(-6)); // 59 秒 → 94287082 的後 6 碼
    assert.notEqual(verifyTotp(secret, '287082', 59 * 1000), null);
  });
  test('驗證碼：容許前後 1 步、不能重放、錯誤格式拒絕', () => {
    const secret = base32Encode(Buffer.from('abcdefghijklmnopqrst'));
    const now = 1_700_000_000_000; const step = Math.floor(now / 30000);
    assert.equal(verifyTotp(secret, hotp(secret, step - 1), now), step - 1);
    assert.equal(verifyTotp(secret, hotp(secret, step + 5), now), null);
    assert.equal(verifyTotp(secret, hotp(secret, step), now, step), null, '同一步不能再用');
    assert.equal(verifyTotp(secret, 'abc123', now), null);
  });
  test('密鑰加密往返；金鑰不同解不開；備用碼只能用一次', () => {
    const blob = encryptSecret('ABCDEF', 's1');
    assert.equal(decryptSecret(blob, 's1'), 'ABCDEF');
    assert.equal(decryptSecret(blob, 's2'), null);
    assert.ok(!blob.includes('ABCDEF'));
    const { codes, hashes } = newRecoveryCodes(3);
    const t = { recovery: [...hashes] };
    assert.equal(consumeRecoveryCode(t, codes[0].toLowerCase()), true);
    assert.equal(consumeRecoveryCode(t, codes[0]), false);
    assert.equal(t.recovery.length, 2);
  });
});

describe('兩步驟驗證流程（教練／管理員）', () => {
  test('學員不提供；設定 → 啟用（拿到備用碼）→ 登入要驗證碼 → 錯碼被鎖計 → 備用碼可用一次', async () => {
    const stu = await boot('user');
    assert.equal((await stu.agent.get('/api/auth/2fa')).body.available, false);
    assert.equal((await stu.agent.post('/api/auth/2fa/setup')).status, 403);

    const { db, app, agent } = await boot('coach');
    const setup = (await agent.post('/api/auth/2fa/setup')).body;
    assert.match(setup.otpauthUrl, /^otpauth:\/\/totp\//);
    assert.equal((await agent.post('/api/auth/2fa/enable').send({ code: '000000' })).status, 400);
    const en = await agent.post('/api/auth/2fa/enable').send({ code: codeNow(setup.secret) });
    assert.equal(en.status, 200); assert.equal(en.body.recoveryCodes.length, 8);
    assert.ok(db.data.users[0].totp.enc && !JSON.stringify(db.data.users[0]).includes(setup.secret), '資料庫裡沒有明文密鑰');
    assert.equal((await agent.get('/api/auth/me')).status, 200, '啟用的這個裝置保持登入');

    const fresh = request.agent(app);
    const noCode = await fresh.post('/api/auth/login').send({ email: 'c@b.co', password: PW });
    assert.equal(noCode.status, 401); assert.equal(noCode.body.code, 'TOTP_REQUIRED');
    assert.equal((await fresh.post('/api/auth/login').send({ email: 'c@b.co', password: PW, totpCode: '123456' })).body.code, 'INVALID_TOTP');
    const ok = await fresh.post('/api/auth/login').send({ email: 'c@b.co', password: PW, totpCode: codeNow(setup.secret, 1) });
    assert.equal(ok.status, 200);

    const rec = en.body.recoveryCodes[0];
    const viaRecovery = await request.agent(app).post('/api/auth/login').send({ email: 'c@b.co', password: PW, totpCode: rec });
    assert.equal(viaRecovery.status, 200);
    const again = await request.agent(app).post('/api/auth/login').send({ email: 'c@b.co', password: PW, totpCode: rec });
    assert.equal(again.status, 401);
    assert.ok(db.data.auditLog.some((e) => e.action === 'login_with_recovery_code'));
  });

  test('停用要密碼＋驗證碼；管理員可重設別人的 2FA；匯出資料有 twoFactorEnabled 但沒有密鑰', async () => {
    const { db, agent } = await boot('admin');
    const setup = (await agent.post('/api/auth/2fa/setup')).body;
    await agent.post('/api/auth/2fa/enable').send({ code: codeNow(setup.secret) });
    assert.equal(exportUserData(db, db.data.users[0]).account.twoFactorEnabled, true);
    assert.ok(!JSON.stringify(exportUserData(db, db.data.users[0])).includes(db.data.users[0].totp.enc), '匯出不含密鑰');
    assert.equal((await agent.post('/api/auth/2fa/disable').send({ password: 'wrong', code: codeNow(setup.secret, 1) })).status, 401);
    assert.equal(db.data.users[0].totp.enc !== undefined, true);
    db.data.users.push({ id: 'c2', name: '另一位', email: 'd@b.co', role: 'coach', passwordHash: 'x', totp: { enc: 'e', recovery: [] } });
    assert.equal((await agent.delete('/api/admin/users/c2/2fa')).status, 200);
    assert.equal(db.data.users.find((u) => u.id === 'c2').totp, undefined);
    assert.ok(db.data.auditLog.some((e) => e.action === 'admin_reset_2fa'));
    assert.equal((await agent.post('/api/auth/2fa/disable').send({ password: PW, code: codeNow(setup.secret, 1) })).status, 200);
    assert.equal(db.data.users[0].totp, undefined);
  });
});

describe('登出所有裝置、密碼強度', () => {
  test('登出所有裝置：其他裝置的 cookie 失效，這個裝置保持登入，並留稽核', async () => {
    const { db, app, agent } = await boot('user');
    const other = request.agent(app);
    await other.post('/api/auth/login').send({ email: 'c@b.co', password: PW });
    assert.equal((await other.get('/api/auth/me')).status, 200);
    assert.equal((await agent.post('/api/auth/logout-all')).status, 200);
    assert.equal((await other.get('/api/auth/me')).status, 401);
    assert.equal((await agent.get('/api/auth/me')).status, 200);
    assert.ok(db.data.auditLog.some((e) => e.action === 'logout_all_devices'));
  });

  test('改密碼與註冊都擋常見弱密碼', async () => {
    const { agent, app } = await boot('user');
    const weak = await agent.post('/api/auth/password').send({ currentPassword: PW, newPassword: 'password123' });
    assert.equal(weak.status, 400); assert.equal(weak.body.code, 'WEAK_PASSWORD');
    const reg = await request(app).post('/api/auth/register').send({ acceptPolicy: true, name: 'x', email: 'n@b.co', password: '12345678' });
    assert.equal(reg.status, 400);
  });
});

describe('提醒細項開關', () => {
  const NOW = Date.parse('2026-12-10T04:00:00Z');
  const iso = (t) => new Date(t).toISOString();
  test('關閉「作答期限提醒」「360° 評分提醒」就不寄，其他提醒不受影響', async () => {
    const db = createDb(':memory:');
    db.data.users.push({ id: 'a', name: 'a', email: 'a@e.com', role: 'user', preferences: { remindDeadline: false, remindRater: false } });
    db.data.users.push({ id: 'b', name: 'b', email: 'b@e.com', role: 'user' });
    db.data.groups.push({ id: 'g', name: '班', assessmentId: 'ai-competency', memberIds: ['a', 'b'], startDate: iso(NOW - 3 * 864e5), endDate: iso(NOW + 9 * 864e5), autoRemind: true });
    db.data.raterInvites = [{ id: 'i', groupId: 'g', rateeId: 'b', raterUserId: 'a', status: 'active', usedPhases: [], createdAt: iso(NOW - 4 * 864e5) }];
    const sent = [];
    const factory = senderFactory(db, { now: NOW, send: async (m) => { sent.push(m.to); return { ok: true }; }, mailConfigured: true });
    await sendGroupDeadlineReminders(db, { now: NOW, createSender: factory, configured: true });
    await sendRaterNudges(db, { now: NOW, createSender: factory, configured: true });
    assert.deepEqual(sent, ['b@e.com']);
  });
  test('偏好白名單接受新的細項鍵', async () => {
    const { sanitizePreferences } = await import('../src/routes/auth.js');
    assert.deepEqual(sanitizePreferences({ remindDeadline: false, remindRater: true, remindFollowUp: false, evil: 1 }), { remindDeadline: false, remindRater: true, remindFollowUp: false });
  });
});
