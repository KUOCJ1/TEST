import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { itemsOf } from '../src/lib/companyMaturity.js';
import { sendEntryLinkMail, issueEntryLink, consumeEntryLink, ENTRY_LINK_TTL_MS } from '../src/lib/entryLink.js';
import { sweepStaleRecords } from '../src/lib/retention.js';
import { requestDeletion, purgeUser } from '../src/lib/accountDeletion.js';
import { POLICY_VERSION } from '../src/lib/policy.js';

// 專用入口 /company-check：Email 登入連結、只開放企業 AI 成熟度評測、公司職稱延到送出前補。

const JWT_SECRET = 'test-secret-please-change';
const consent = () => ({ version: POLICY_VERSION, acceptedAt: new Date().toISOString() });
async function setup() {
  const db = createDb(':memory:');
  const app = createApp({ db, jwtSecret: JWT_SECRET });
  const pw = await hashPassword('abcdef12');
  const mk = (name, extra = {}) => ({ id: randomUUID(), name, email: `${name}@b.co`, role: 'user', passwordHash: pw, createdAt: new Date().toISOString(), consent: { version: POLICY_VERSION, acceptedAt: new Date().toISOString() }, ...extra });
  return { db, app, mk };
}
const verify = (app, token) => request(app).post('/api/auth/entry-link/verify').send({ token });

describe('Email 登入連結（寄信）', () => {
  const saved = {};
  beforeEach(() => { for (const k of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'SMTP_PORT']) saved[k] = process.env[k]; });
  afterEach(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

  test('必須勾同意、Email 要正確、入口要認得；沒設定寄信回 503 並說明', async () => {
    const { app } = await setup();
    delete process.env.SMTP_HOST;
    const post = (b) => request(app).post('/api/auth/entry-link').send(b);
    assert.equal((await post({ email: 'x@y.co', entry: 'nope', acceptPolicy: true })).status, 400);
    assert.equal((await post({ email: 'not-an-email', entry: 'company-check', acceptPolicy: true })).status, 400);
    const noConsent = await post({ email: 'x@y.co', entry: 'company-check' });
    assert.equal(noConsent.status, 400);
    assert.equal(noConsent.body.code, 'CONSENT_REQUIRED');
    const noMail = await post({ email: 'x@y.co', entry: 'company-check', acceptPolicy: true });
    assert.equal(noMail.status, 503);
    assert.equal(noMail.body.code, 'MAIL_NOT_CONFIGURED');
  });

  test('寄出後回成功，同一個 Email 60 秒內不重寄；有帳號與沒帳號的回應一樣', async () => {
    const { app, db, mk } = await setup();
    db.data.users.push(mk('old', { emailVerifiedAt: new Date().toISOString() }));
    process.env.SMTP_HOST = '127.0.0.1'; process.env.SMTP_PORT = '1'; process.env.SMTP_USER = 'u'; process.env.SMTP_PASS = 'p';
    const post = (email) => request(app).post('/api/auth/entry-link').send({ email, entry: 'company-check', acceptPolicy: true });
    const fresh = await post('new@x.co');
    const existing = await post('old@b.co');
    assert.equal(fresh.status, 200);
    assert.deepEqual(fresh.body, existing.body);
    assert.equal((await post('new@x.co')).body.code, 'ENTRY_LINK_COOLDOWN');
  });

  test('冷卻對所有 Email 一樣：不能用「第二次回什麼」分辨誰是教練／管理員帳號', async () => {
    const { app, db, mk } = await setup();
    db.data.users.push(mk('coachy', { role: 'coach', emailVerifiedAt: 'x' }), mk('pwonly'));
    process.env.SMTP_HOST = '127.0.0.1'; process.env.SMTP_PORT = '1'; process.env.SMTP_USER = 'u'; process.env.SMTP_PASS = 'p';
    for (const email of ['coachy@b.co', 'pwonly@b.co', 'nobody@x.co']) {
      const post = () => request(app).post('/api/auth/entry-link').send({ email, entry: 'company-check', acceptPolicy: true });
      assert.equal((await post()).status, 200, email);
      const again = await post();
      assert.equal(again.status, 429, email);
      assert.equal(again.body.code, 'ENTRY_LINK_COOLDOWN', email);
    }
  });

  test('信裡的連結：新 Email 寄登入連結（只存雜湊）；不能用連結登入的帳號只寄「請從登入頁登入」', async () => {
    const { db, mk } = await setup();
    db.data.users.push(mk('coachy', { role: 'coach', emailVerifiedAt: 'x' }), mk('pwonly')); // pwonly：密碼註冊、信箱沒驗證
    const sent = [];
    const send = async (m) => { sent.push(m); return { ok: true }; };
    await sendEntryLinkMail(db, { email: 'new@x.co', name: '王大明', entry: 'company-check', consent: consent() }, { send, configured: true });
    assert.equal(sent.length, 1);
    const token = /\?link=([0-9a-f]+)/.exec(sent[0].text)[1];
    assert.match(sent[0].text, /company-check\?link=/);
    assert.ok(!JSON.stringify(db.data.entryLinks).includes(token), '資料庫只存雜湊');
    for (const email of ['coachy@b.co', 'pwonly@b.co']) {
      await sendEntryLinkMail(db, { email, name: '', entry: 'company-check', consent: consent() }, { send, configured: true });
      const m = sent[sent.length - 1];
      assert.equal(m.to, email);
      assert.ok(!/\?link=/.test(m.text), `${email} 不該收到登入連結`);
      assert.match(m.text, /登入頁/);
    }
    assert.equal(db.data.entryLinks.length, 1, '只有新 Email 建立了連結');
    assert.doesNotMatch(sent[0].text, /再從這個連結回來/); // 連結只能用一次，信裡不能叫人重複點
  });
});

describe('點連結：建立帳號與登入', () => {
  test('新 Email：建立試用帳號（entry、信箱已驗證、同意紀錄用請求當時的）、沒有密碼、發登入 cookie', async () => {
    const { app, db } = await setup();
    const c = { version: POLICY_VERSION, acceptedAt: '2026-12-22T01:00:00.000Z' };
    const token = issueEntryLink(db, { email: 'boss@x.co', name: '王老闆', entry: 'company-check', consent: c });
    const res = await verify(app, token);
    assert.equal(res.status, 201);
    assert.equal(res.body.created, true);
    const u = db.data.users.find((x) => x.email === 'boss@x.co');
    assert.equal(u.trial, true);
    assert.equal(u.entry, 'company-check');
    assert.equal(u.passwordHash, null);
    assert.ok(u.emailVerifiedAt);
    assert.equal(u.name, '王老闆');
    assert.deepEqual(u.consent, c);
    assert.equal(res.body.user.entry, 'company-check');
    assert.ok(res.headers['set-cookie']?.some((x) => x.startsWith('token=') || x.includes('HttpOnly')));
  });

  test('連結只能用一次、過期無效、亂填無效', async () => {
    const { app, db } = await setup();
    const token = issueEntryLink(db, { email: 'a@x.co', name: '', entry: 'company-check', consent: consent() });
    assert.equal((await verify(app, token)).status, 201);
    assert.equal((await verify(app, token)).body.code, 'LINK_INVALID');
    assert.equal((await verify(app, 'f'.repeat(48))).body.code, 'LINK_INVALID');
    assert.equal((await verify(app, undefined)).status, 400);
    const t2 = issueEntryLink(db, { email: 'b@x.co', name: '', entry: 'company-check', consent: consent(), now: Date.now() - ENTRY_LINK_TTL_MS - 1000 });
    assert.equal(consumeEntryLink(db, t2), null);
  });

  test('同一個 Email 重寄後，舊連結失效', async () => {
    const { app, db } = await setup();
    const t1 = issueEntryLink(db, { email: 'a@x.co', name: '', entry: 'company-check', consent: consent() });
    const t2 = issueEntryLink(db, { email: 'a@x.co', name: '', entry: 'company-check', consent: consent() });
    assert.equal((await verify(app, t1)).body.code, 'LINK_INVALID');
    assert.equal((await verify(app, t2)).status, 201);
  });

  test('已有帳號（一般學員、信箱已驗證、沒兩步驟驗證）可以用連結登入，不改成入口帳號', async () => {
    const { app, db, mk } = await setup();
    db.data.users.push(mk('member', { emailVerifiedAt: new Date().toISOString() }));
    const token = issueEntryLink(db, { email: 'member@b.co', name: '', entry: 'company-check', consent: consent() });
    const res = await verify(app, token);
    assert.equal(res.status, 200);
    assert.equal(res.body.created, false);
    assert.equal(db.data.users.find((u) => u.email === 'member@b.co').entry, undefined);
  });

  test('教練、管理員、兩步驟驗證、停用、信箱未驗證的既有帳號：就算連結有效也不能用它登入', async () => {
    const { app, db, mk } = await setup();
    const v = new Date().toISOString();
    db.data.users.push(
      mk('c', { role: 'coach', emailVerifiedAt: v }), mk('ad', { role: 'admin', emailVerifiedAt: v }),
      mk('tf', { emailVerifiedAt: v, totp: { enc: 'x' } }), mk('off', { emailVerifiedAt: v, disabled: true }), mk('unv'),
    );
    for (const name of ['c', 'ad', 'tf', 'off', 'unv']) {
      const token = issueEntryLink(db, { email: `${name}@b.co`, name: '', entry: 'company-check', consent: consent() });
      const res = await verify(app, token);
      assert.equal(res.status, 403, name);
      assert.equal(res.body.code, 'LINK_NOT_ALLOWED');
      assert.ok(!res.headers['set-cookie'], `${name} 不該拿到登入 cookie`);
    }
  });
});

describe('入口帳號只能做企業 AI 成熟度評測', () => {
  async function entryUser() {
    const ctx = await setup();
    const agent = request.agent(ctx.app);
    const token = issueEntryLink(ctx.db, { email: 'boss@x.co', name: '王老闆', entry: 'company-check', consent: consent() });
    await agent.post('/api/auth/entry-link/verify').send({ token });
    return { ...ctx, agent };
  }

  test('評量清單是空的；任何通用評量（含 AI 職能、DISC）都不能交', async () => {
    const { agent } = await entryUser();
    assert.deepEqual((await agent.get('/api/assessments')).body.assessments, []);
    for (const assessmentId of ['ai-competency', 'disc']) {
      const res = await agent.post('/api/submissions').send({ assessmentId, answers: {}, result: {} });
      assert.equal(res.status, 403, assessmentId);
      assert.equal(res.body.code, 'TRIAL_LOCKED');
    }
  });

  test('一般試用帳號（非入口）仍可做 AI 職能與 DISC，沒有被影響', async () => {
    const { app, db, mk } = await setup();
    db.data.users.push(mk('plain', { trial: true }));
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ email: 'plain@b.co', password: 'abcdef12' });
    const ids = (await agent.get('/api/assessments')).body.assessments.map((a) => a.id).sort();
    assert.deepEqual(ids, ['ai-competency', 'disc']);
  });

  test('可以作答企業 AI 成熟度評測，但公司與職稱沒補不能送出；補完才能送出，報告上有公司名稱', async () => {
    const { agent, db } = await entryUser();
    const answers = Object.fromEntries(itemsOf('full').map((i) => [i.id, 3]));
    const draft = {
      version: 'full', g1: '部分部門或流程有在用', p1: '11–30', p2: '製造', answers,
      n: { n1: ['業務報價與開發'], n2: ['省時間少加班'], n3: ['資安與機密外洩'], n4a: '3 個月', n4b: '未編列', n5: '', n6: false }, sx: null,
    };
    assert.equal((await agent.put('/api/company-maturity/draft').send(draft)).status, 200, '會員資料還沒補也能作答與自動儲存');
    const early = await agent.post('/api/company-maturity/submit').send({ version: 'full' });
    assert.equal(early.status, 428);
    assert.equal(early.body.code, 'PROFILE_REQUIRED');
    assert.equal((await agent.patch('/api/auth/profile').send({ profile: { company: '某某公司', title: '總經理' } })).status, 200);
    const ok = await agent.post('/api/company-maturity/submit').send({ version: 'full' });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const rec = db.data.companyMaturityResponses.find((r) => r.status === 'submitted');
    assert.deepEqual(rec.profileSnapshot, { name: '王老闆', company: '某某公司', title: '總經理' });
  });

  test('加入班級後不再是試用：恢復一般規則（公司與職稱必填）', async () => {
    const { agent, db } = await entryUser();
    const u = db.data.users.find((x) => x.email === 'boss@x.co');
    db.data.groups.push({ id: 'g1', name: '班', coachId: 'c', memberIds: [u.id], assessmentId: 'ai-competency', createdAt: new Date().toISOString() });
    const me = (await agent.get('/api/auth/me')).body.user;
    assert.equal(me.trial, false);
    assert.equal(me.needsProfile, true);
  });
});

describe('刪除帳號與下載資料', () => {
  async function withLink() {
    const ctx = await setup();
    const c = consent();
    const t1 = issueEntryLink(ctx.db, { email: 'boss@x.co', name: '王老闆', entry: 'company-check', consent: c });
    const agent = request.agent(ctx.app);
    await agent.post('/api/auth/entry-link/verify').send({ token: t1 });
    return { ...ctx, agent, user: ctx.db.data.users.find((u) => u.email === 'boss@x.co') };
  }

  test('下載我的資料：有入口代號與登入連結紀錄（時間與同意版本），沒有權杖雜湊', async () => {
    const { agent, db } = await withLink();
    const data = (await agent.get('/api/me/export')).body;
    assert.equal(data.account.entry, 'company-check');
    assert.equal(data.loginLinks.length, 1);
    assert.equal(data.loginLinks[0].consent.version, POLICY_VERSION);
    assert.ok(data.loginLinks[0].usedAt);
    assert.ok(!JSON.stringify(data).includes(db.data.entryLinks[0].tokenHash));
  });

  test('申請刪除帳號：登入連結當場刪掉', async () => {
    const { db, user } = await withLink();
    issueEntryLink(db, { email: 'boss@x.co', name: '', entry: 'company-check', consent: consent() });
    requestDeletion(db, user);
    assert.equal(db.data.entryLinks.length, 0);
  });

  test('申請刪除後 7 天內：可以再用登入連結進來取消（沒有密碼的帳號唯一的路），進來後只能取消或下載', async () => {
    const { app, db, user } = await withLink();
    requestDeletion(db, user);
    const token = issueEntryLink(db, { email: 'boss@x.co', name: '', entry: 'company-check', consent: consent() });
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/entry-link/verify').send({ token });
    assert.equal(res.status, 200);
    assert.ok(res.body.user.deletionScheduledFor);
    assert.equal((await agent.get('/api/company-maturity/me')).body.code, 'DELETION_PENDING');
    assert.equal((await agent.post('/api/me/deletion/cancel')).body.user.deletionScheduledFor, null);
    assert.equal((await agent.get('/api/company-maturity/me')).status, 200);
  });

  test('永久刪除帳號：登入連結也不留', async () => {
    const { db, user } = await withLink();
    purgeUser(db, user);
    assert.equal(db.data.entryLinks.length, 0);
  });
});

describe('保存期限', () => {
  test('登入連結過期或用過一天後清掉；還有效的不動', async () => {
    const { db } = await setup();
    const now = Date.now();
    issueEntryLink(db, { email: 'live@x.co', name: '', entry: 'company-check', consent: consent(), now });
    const stale = issueEntryLink(db, { email: 'stale@x.co', name: '', entry: 'company-check', consent: consent(), now: now - 3 * 86400000 });
    void stale;
    const used = issueEntryLink(db, { email: 'used@x.co', name: '', entry: 'company-check', consent: consent(), now: now - 2 * 3600000 });
    consumeEntryLink(db, used, now - 3 * 86400000);
    const removed = sweepStaleRecords(db, { now });
    assert.equal(removed.entryLinks, 2);
    assert.deepEqual(db.data.entryLinks.map((l) => l.email), ['live@x.co']);
  });
});
