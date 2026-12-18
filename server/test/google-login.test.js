import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { generateKeyPairSync, createSign, randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { resetGoogleKeyCache, verifyGoogleIdToken } from '../src/lib/googleAuth.js';
import { POLICY_VERSION } from '../src/lib/policy.js';

// Google 登入與第一次登入的會員資料（Sprint 52）。用自己產生的金鑰模擬 Google 的簽章與 JWKS。

const JWT_SECRET = 'test-secret-please-change';
const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function idToken(claims = {}, { kid = 'k1', key = privateKey } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'RS256', kid, typ: 'JWT' });
  const body = b64({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: 'g-123', email: 'boss@gmail.com', email_verified: true, name: '王老闆', iat: now, exp: now + 3600, ...claims });
  const s = createSign('RSA-SHA256'); s.update(`${head}.${body}`);
  return `${head}.${body}.${s.sign(key).toString('base64url')}`;
}

let realFetch;
beforeEach(() => {
  process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
  resetGoogleKeyCache();
  realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ keys: [jwk] }), headers: { get: () => 'max-age=600' } });
});
afterEach(() => { globalThis.fetch = realFetch; delete process.env.GOOGLE_CLIENT_ID; });

async function setup() {
  const db = createDb(':memory:');
  const app = createApp({ db, jwtSecret: JWT_SECRET, enforceProfile: true });
  return { db, app };
}

describe('Google ID token 驗證', () => {
  test('簽章、aud、過期、Email 未驗證、未設定 Client ID', async () => {
    assert.equal((await verifyGoogleIdToken(idToken())).ok, true);
    const { privateKey: other } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    assert.equal((await verifyGoogleIdToken(idToken({}, { key: other }))).code, 'INVALID_TOKEN');
    assert.equal((await verifyGoogleIdToken(idToken({ aud: 'someone-else' }))).code, 'INVALID_TOKEN');
    assert.equal((await verifyGoogleIdToken(idToken({ exp: Math.floor(Date.now() / 1000) - 3600 }))).code, 'TOKEN_EXPIRED');
    assert.equal((await verifyGoogleIdToken(idToken({ email_verified: false }))).code, 'EMAIL_NOT_VERIFIED');
    assert.equal((await verifyGoogleIdToken('not.a.jwt')).code, 'INVALID_TOKEN');
    assert.equal((await verifyGoogleIdToken(idToken(), { clientId: '' })).code, 'GOOGLE_NOT_CONFIGURED');
  });
});

describe('Google 登入', () => {
  test('新使用者：建立帳號（試用、無密碼、信箱已驗證）；資料沒填完前只能填資料；填完同時同意政策', async () => {
    const { app, db } = await setup();
    const agent = request.agent(app);
    assert.equal((await agent.get('/api/auth/providers')).body.googleClientId, CLIENT_ID);
    // 第一次：還沒同意 → 不建立帳號、不給登入，只回 Google 帶來的姓名與 Email
    const first = await agent.post('/api/auth/google').send({ credential: idToken() });
    assert.equal(first.status, 200);
    assert.deepEqual(first.body, { signupRequired: true, email: 'boss@gmail.com', name: '王老闆' });
    assert.equal(db.data.users.length, 0);
    assert.equal((await agent.get('/api/auth/me')).status, 401);
    const r = await agent.post('/api/auth/google').send({ credential: idToken(), acceptPolicy: true });
    assert.equal(r.status, 201);
    assert.equal(r.body.user.consent.version, POLICY_VERSION);
    assert.equal(r.body.created, true);
    assert.equal(r.body.user.needsProfile, true);
    assert.equal(r.body.user.hasPassword, false);
    assert.equal(r.body.user.name, '王老闆');
    const u = db.data.users.find((x) => x.email === 'boss@gmail.com');
    assert.equal(u.trial, true);
    assert.ok(u.emailVerifiedAt);
    // 資料沒填完：其他功能 428
    const blocked = await agent.get('/api/goals');
    assert.equal(blocked.status, 428);
    assert.equal(blocked.body.code, 'PROFILE_REQUIRED');
    assert.equal((await agent.get('/api/auth/me')).status, 200);
    // 缺必填擋；已經同意過，補資料不用再勾同意
    assert.equal((await agent.post('/api/auth/onboarding').send({ profile: { company: '範例商行' } })).body.code, 'PROFILE_INCOMPLETE');
    const ok = await agent.post('/api/auth/onboarding').send({ name: '王大明', profile: { company: '範例商行', title: '總經理', phone: '0912', companySize: '10–50人', industry: '零售', department: '' } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user.needsProfile, false);
    assert.equal(ok.body.user.consent.version, POLICY_VERSION);
    assert.equal(ok.body.user.profile.companySize, '10–50人');
    assert.equal(ok.body.user.name, '王大明');
    assert.notEqual((await agent.get('/api/goals')).status, 428);
    // 第二次登入不建立新帳號
    const again = await request.agent(app).post('/api/auth/google').send({ credential: idToken() });
    assert.equal(again.body.signupRequired, undefined);
    assert.equal(again.status, 200);
    assert.equal(again.body.created, false);
    assert.equal(db.data.users.filter((x) => x.email === 'boss@gmail.com').length, 1);
  });

  test('同一個 Email 已用密碼註冊、但信箱沒驗證：不自動連結（防接管）；用密碼登入後在設定裡連結', async () => {
    const { app, db } = await setup();
    const pwAgent = request.agent(app);
    await pwAgent.post('/api/auth/register').send({ acceptPolicy: true, name: '老闆', email: 'boss@gmail.com', password: 'abcdef12', company: '範例', title: '經理' });
    const refused = await request(app).post('/api/auth/google').send({ credential: idToken(), acceptPolicy: true });
    assert.equal(refused.status, 409);
    assert.equal(refused.body.code, 'LINK_REQUIRES_VERIFIED_EMAIL');
    assert.equal(refused.body.email, 'boss@gmail.com');
    assert.match(refused.body.error, /忘記密碼/);
    assert.equal(db.data.users[0].googleSub, undefined);
    assert.equal(db.data.users.length, 1);
    // 設定裡連結：Email 不同的 Google 帳號不行；相同的可以，連結後信箱視為已驗證
    assert.equal((await pwAgent.post('/api/auth/google/link').send({ credential: idToken({ sub: 'g-x', email: 'other@gmail.com' }) })).body.code, 'GOOGLE_EMAIL_MISMATCH');
    const linked = await pwAgent.post('/api/auth/google/link').send({ credential: idToken() });
    assert.equal(linked.body.user.googleLinked, true);
    assert.equal(linked.body.user.emailVerified, true);
    assert.equal((await request(app).post('/api/auth/google').send({ credential: idToken() })).status, 200);
  });

  test('同一個 Email 已用密碼註冊、信箱已驗證：連結到同一個帳號；之後兩種方式都能登入', async () => {
    const { app, db } = await setup();
    await request(app).post('/api/auth/register').send({ acceptPolicy: true, name: '老闆', email: 'boss@gmail.com', password: 'abcdef12', company: '範例', title: '經理' });
    db.data.users[0].emailVerifiedAt = new Date().toISOString();
    const r = await request(app).post('/api/auth/google').send({ credential: idToken() });
    assert.equal(r.status, 200);
    assert.equal(r.body.linkedExisting, true);
    assert.equal(r.body.user.googleLinked, true);
    assert.equal(r.body.user.hasPassword, true);
    assert.equal(r.body.user.needsProfile, false);
    assert.equal(db.data.users.length, 1);
    assert.equal((await request(app).post('/api/auth/login').send({ email: 'boss@gmail.com', password: 'abcdef12' })).status, 200);
    // 這個 Email 已連結 Google 帳號 A，換成另一個 Google 帳號（不同 sub）不能接管
    assert.equal((await request(app).post('/api/auth/google').send({ credential: idToken({ sub: 'other' }) })).body.code, 'GOOGLE_ACCOUNT_MISMATCH');
  });

  test('教練開了兩步驟驗證：Google 登入也要驗證碼', async () => {
    const { app, db } = await setup();
    db.data.users.push({ id: randomUUID(), name: '教練', email: 'boss@gmail.com', role: 'coach', passwordHash: await hashPassword('abcdef12'), createdAt: new Date().toISOString(), emailVerifiedAt: new Date().toISOString(), totp: { enc: 'x' }, profile: { company: 'a', title: 'b' } });
    const r = await request(app).post('/api/auth/google').send({ credential: idToken() });
    assert.equal(r.status, 401);
    assert.equal(r.body.code, 'TOTP_REQUIRED');
    assert.equal((await request(app).post('/api/auth/google').send({ credential: idToken(), totpCode: '000000' })).body.code, 'INVALID_TOTP');
  });

  test('報到碼：用 Google 登入直接加入班級（不是試用）；邀請的 Email 不同時不建立帳號', async () => {
    const { app, db } = await setup();
    db.data.groups.push({ id: 'g1', name: '班', assessmentId: 'ai-competency', coachId: 'c', memberIds: [], joinCode: 'JOIN1234', startDate: new Date(Date.now() - 864e5).toISOString() });
    // 帶報到碼：同意前不入班；同意後建立帳號並入班（不是試用），會員資料可以在同一步一起送
    assert.equal((await request(app).post('/api/auth/google').send({ credential: idToken(), joinCode: 'JOIN1234' })).body.signupRequired, true);
    assert.deepEqual(db.data.groups[0].memberIds, []);
    const r = await request(app).post('/api/auth/google').send({ credential: idToken(), joinCode: 'JOIN1234', acceptPolicy: true, name: '王大明', profile: { company: '範例商行', title: '總經理' } });
    assert.equal(r.body.joinedGroup.id, 'g1');
    assert.equal(r.body.user.needsProfile, false);
    assert.equal(r.body.user.name, '王大明');
    assert.notEqual(db.data.users.find((u) => u.email === 'boss@gmail.com').trial, true);
    db.data.memberInvites = [{ id: 'i1', code: 'INVITE0001', email: 'staff@company.com', groupId: 'g1', status: 'pending', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 864e6).toISOString() }];
    const mismatch = await request(app).post('/api/auth/google').send({ credential: idToken({ sub: 'g-999', email: 'personal@gmail.com' }), inviteCode: 'INVITE0001', acceptPolicy: true });
    assert.equal(mismatch.status, 409);
    assert.equal(mismatch.body.code, 'INVITE_EMAIL_MISMATCH');
    assert.match(mismatch.body.error, /st\*+@company\.com|s.*@company\.com/);
    assert.equal(db.data.users.some((u) => u.email === 'personal@gmail.com'), false);
    // 用邀請上的 Email 的 Google 帳號：同意後建立帳號並依邀請入班
    const okInvite = await request(app).post('/api/auth/google').send({ credential: idToken({ sub: 'g-777', email: 'staff@company.com' }), inviteCode: 'INVITE0001', acceptPolicy: true });
    assert.equal(okInvite.status, 201);
    assert.equal(okInvite.body.joinedGroup.id, 'g1');
  });

  test('B3：新的 Google 使用者帶著已使用／過期／不存在的邀請碼：直接擋下、不建帳號（與 Email 註冊一致）；已有帳號的人照常登入並附上原因', async () => {
    const { app, db } = await setup();
    const past = new Date(Date.now() - 864e5).toISOString();
    const future = new Date(Date.now() + 864e6).toISOString();
    db.data.groups.push({ id: 'g1', name: '班', assessmentId: 'ai-competency', coachId: 'c', memberIds: [], startDate: past });
    db.data.memberInvites = [
      { id: 'u1', code: 'USEDCODE01', email: 'new@x.co', groupId: 'g1', status: 'joined', createdAt: past, expiresAt: future },
      { id: 'u2', code: 'EXPIREDC01', email: 'new@x.co', groupId: 'g1', status: 'pending', createdAt: past, expiresAt: past },
    ];
    const post = (inviteCode, claims = {}) => request(app).post('/api/auth/google').send({ credential: idToken({ sub: 'g-b3', email: 'new@x.co', ...claims }), inviteCode, acceptPolicy: true, profile: { company: 'c', title: 't' } });
    for (const [code, expected] of [['USEDCODE01', 'INVITE_USED'], ['EXPIREDC01', 'INVITE_EXPIRED'], ['NOSUCHCODE', 'INVITE_NOT_FOUND']]) {
      const r = await post(code);
      assert.ok(r.status >= 400, `${code} → ${r.status}`);
      assert.equal(r.body.code, expected);
      assert.equal(db.data.users.length, 0, `${code} 不該建立帳號`);
      assert.equal((await request(app).get('/api/auth/me')).status, 401);
    }
    // Email 註冊對同樣的邀請碼也是擋下（行為一致）
    const em = await request(app).post('/api/auth/register').send({ acceptPolicy: true, name: '甲', email: 'new@x.co', password: 'abcdef12', inviteCode: 'USEDCODE01' });
    assert.ok(em.status >= 400);
    // 已有帳號的人：照常登入，原因放在 inviteError（與 Email 登入相同）
    db.data.users.push({ id: randomUUID(), name: '舊', email: 'old@x.co', role: 'user', passwordHash: null, googleSub: 'g-old', emailVerifiedAt: past, createdAt: past, consent: { version: POLICY_VERSION }, profile: { company: 'c', title: 't' } });
    const old = await post('USEDCODE01', { sub: 'g-old', email: 'old@x.co' });
    assert.equal(old.status, 200);
    assert.equal(old.body.inviteError.code, 'INVITE_USED');
  });

  test('停用帳號、Google 未設定', async () => {
    const { app, db } = await setup();
    db.data.users.push({ id: randomUUID(), name: 'x', email: 'boss@gmail.com', role: 'user', disabled: true, createdAt: new Date().toISOString() });
    assert.equal((await request(app).post('/api/auth/google').send({ credential: idToken() })).body.code, 'ACCOUNT_DISABLED');
    delete process.env.GOOGLE_CLIENT_ID;
    assert.equal((await request(app).post('/api/auth/google').send({ credential: idToken() })).status, 404);
    assert.equal((await request(app).get('/api/auth/providers')).body.googleClientId, null);
  });
});

describe('會員資料', () => {
  test('Email 註冊時一起填就不會被擋；舊帳號（沒有資料）登入後被要求補填；管理員不用', async () => {
    const { app, db } = await setup();
    const a = request.agent(app);
    await a.post('/api/auth/register').send({ acceptPolicy: true, name: '甲', email: 'a@b.co', password: 'abcdef12', company: '公司', title: '專員' });
    assert.notEqual((await a.get('/api/goals')).status, 428);
    const pw = await hashPassword('abcdef12');
    db.data.users.push({ id: randomUUID(), name: '舊學員', email: 'old@b.co', role: 'user', passwordHash: pw, createdAt: '2026-01-01T00:00:00Z', consent: { version: POLICY_VERSION } });
    db.data.users.push({ id: randomUUID(), name: '管理員', email: 'admin@b.co', role: 'admin', passwordHash: pw, createdAt: '2026-01-01T00:00:00Z' });
    const old = request.agent(app);
    const login = await old.post('/api/auth/login').send({ email: 'old@b.co', password: 'abcdef12' });
    assert.equal(login.body.user.needsProfile, true);
    assert.equal((await old.get('/api/goals')).status, 428);
    // 已同意現行政策：補資料不需要再勾同意
    assert.equal((await old.post('/api/auth/onboarding').send({ profile: { company: 'c', title: 't' } })).status, 200);
    const admin = request.agent(app);
    await admin.post('/api/auth/login').send({ email: 'admin@b.co', password: 'abcdef12' });
    assert.notEqual((await admin.get('/api/admin/users')).status, 428);
  });

  test('個人設定可以改資料，但不能清空必填欄位；只有本人與管理員看得到', async () => {
    const { app } = await setup();
    const a = request.agent(app);
    await a.post('/api/auth/register').send({ acceptPolicy: true, name: '甲', email: 'a@b.co', password: 'abcdef12', company: '公司', title: '專員', phone: '0912' });
    const p = await a.patch('/api/auth/profile').send({ profile: { department: '業務部' } });
    assert.equal(p.body.user.profile.department, '業務部');
    assert.equal(p.body.user.profile.phone, '0912');
    assert.equal((await a.patch('/api/auth/profile').send({ profile: { company: '' } })).body.code, 'PROFILE_INCOMPLETE');
  });

  test('Google 帳號沒有密碼：改密碼請走忘記密碼；刪除帳號改用 Email 確認', async () => {
    const { app } = await setup();
    const a = request.agent(app);
    await a.post('/api/auth/google').send({ credential: idToken(), acceptPolicy: true });
    await a.post('/api/auth/onboarding').send({ profile: { company: 'c', title: 't' } });
    assert.equal((await a.post('/api/auth/password').send({ currentPassword: '', newPassword: 'NewPass987' })).body.code, 'NO_PASSWORD');
    assert.equal((await a.post('/api/me/deletion').send({ confirmEmail: 'wrong@gmail.com' })).body.code, 'WRONG_CONFIRM');
    const del = await a.post('/api/me/deletion').send({ confirmEmail: 'Boss@Gmail.com' });
    assert.ok(del.body.user.deletionScheduledFor);
  });
});
