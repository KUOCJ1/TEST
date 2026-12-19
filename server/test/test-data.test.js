import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { looksLikeTestEmail, looksLikeTestName, testKeyOk, markTestData, possibleDuplicates } from '../src/lib/testData.js';
import { itemsOf } from '../src/lib/companyMaturity.js';

// A5：測試資料隔離。只標記、不刪資料；預設排除在名單與統計之外。
describe('判斷規則', () => {
  test('email：placeholder／example 網域、.invalid、含 e2e；真實信箱不算', () => {
    for (const e of ['morinaga-01@placeholder.invalid', 'dummy01@example.com', 'x@example.org', 'a@foo.invalid', 'e2e-learner-1@x.co', 'admin@e2e.test']) assert.equal(looksLikeTestEmail(e), true, e);
    for (const e of ['boss@company.com.tw', 'kuocj1@gmail.com', 'real@example.co', 'x@e2elabs-not.com'.replace('e2e', 'abc')]) assert.equal(looksLikeTestEmail(e), false, e);
  });
  test('名稱：[測試]／（測試）／含 E2E', () => {
    for (const n of ['王小明（測試）', '[測試] 老闆', '小賀 E2E', '【測試】甲']) assert.equal(looksLikeTestName(n), true, n);
    for (const n of ['王小明', '測試工程師公司']) assert.equal(looksLikeTestName(n), false, n);
  });
  test('testKey：沒設環境變數一律不認；有設要完全相同', () => {
    assert.equal(testKeyOk('abc', {}), false);
    assert.equal(testKeyOk('abc', { TEST_DATA_KEY: 'abc' }), true);
    assert.equal(testKeyOk('abd', { TEST_DATA_KEY: 'abc' }), false);
    assert.equal(testKeyOk(undefined, { TEST_DATA_KEY: 'abc' }), false);
  });
  test('重複帳號提示：同名且其中一個是 placeholder 網域；不是 placeholder 的同名不算', () => {
    const users = [{ id: '1', name: '陳經理', email: 'morinaga-01@placeholder.invalid' }, { id: '2', name: '陳經理', email: 'chen@client.com' }, { id: '3', name: '李四', email: 'a@b.com' }, { id: '4', name: '李四', email: 'c@d.com' }];
    assert.deepEqual([...possibleDuplicates(users)].sort(), ['1', '2']);
  });
});

describe('啟動回填與註冊／名單標記', () => {
  afterEach(() => { delete process.env.TEST_DATA_KEY; });

  test('markTestData：只補沒有標記的；人工標成 false 的不覆蓋；不刪任何資料', () => {
    const db = createDb(':memory:');
    db.data.users.push({ id: 'a', name: 'A', email: 'a@placeholder.invalid' }, { id: 'b', name: 'B', email: 'b@example.com', isTest: false }, { id: 'c', name: 'C', email: 'real@corp.com' });
    db.data.campaignLeads.push({ id: 'l1', contact: { name: '小賀 E2E', email: 'x@corp.com', company: '某公司' } }, { id: 'l2', contact: { name: '客戶', email: 'c@corp.com', company: '真公司' } });
    db.data.companyMaturityResponses.push({ id: 'r1', userId: 'a', status: 'submitted' }, { id: 'r2', userId: 'c', status: 'submitted' });
    const out = markTestData(db);
    assert.deepEqual(out, { users: 1, leads: 1, responses: 1 });
    assert.equal(db.data.users.find((u) => u.id === 'a').isTest, true);
    assert.equal(db.data.users.find((u) => u.id === 'b').isTest, false);
    assert.equal(db.data.users.find((u) => u.id === 'c').isTest, undefined);
    assert.equal(db.data.campaignLeads.find((l) => l.id === 'l1').isTest, true);
    assert.equal(db.data.campaignLeads.find((l) => l.id === 'l2').isTest, undefined);
    assert.equal(db.data.companyMaturityResponses.find((r) => r.id === 'r1').isTest, true);
    assert.equal(db.data.users.length, 3); assert.equal(db.data.campaignLeads.length, 2);
  });

  test('註冊：規則符合自動標記；一般信箱不標；testKey 對才標，錯的不標', async () => {
    process.env.TEST_DATA_KEY = 'secret-test-key';
    const db = createDb(':memory:');
    const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
    const reg = (email, extra = {}) => request(app).post('/api/auth/register').send({ name: '某人', email, password: 'abcdef12', acceptPolicy: true, company: 'X', title: 'Y', ...extra });
    assert.equal((await reg('t1@example.com')).status, 201);
    assert.equal((await reg('boss@corp.com.tw')).status, 201);
    assert.equal((await reg('keyed@corp.com.tw', { testKey: 'secret-test-key' })).status, 201);
    assert.equal((await reg('forged@corp.com.tw', { testKey: 'guess' })).status, 201);
    const by = (e) => db.data.users.find((u) => u.email === e);
    assert.equal(by('t1@example.com').isTest, true);
    assert.equal(by('boss@corp.com.tw').isTest, undefined);
    assert.equal(by('keyed@corp.com.tw').isTest, true);
    assert.equal(by('forged@corp.com.tw').isTest, undefined);
  });

  test('活動名單：測試名單自動標記、真名單不標；管理員可手動切換', async () => {
    const db = createDb(':memory:');
    const pw = await hashPassword('abcdef12');
    const admin = { id: randomUUID(), name: 'adm', email: 'adm@corp.com', role: 'admin', passwordHash: pw, createdAt: new Date().toISOString() };
    db.data.users.push(admin);
    const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
    const answers = Object.fromEntries('s1 s2 s3 u1 u2 u3 d1 d2 d3 p1 p2 p3 t1 t2 t3 g1 g2 g3'.split(' ').map((k) => [k, 3]));
    const lead = (c) => request(app).post('/api/public/ai-maturity/leads').send({ answers, contact: { name: '王', company: '甲公司', title: '總經理', size: '10–50人', email: 'w@corp.com', phone: '0912000000', ...c }, consent: { privacy: true } });
    const r1 = await lead({ email: 'w1@example.com' }); const r2 = await lead({ email: 'real@corp.com', name: '小賀 E2E' }); const r3 = await lead({ email: 'real2@corp.com' });
    for (const r of [r1, r2, r3]) assert.equal(r.status, 201, JSON.stringify(r.body));
    const flags = db.data.campaignLeads.map((l) => l.isTest);
    assert.deepEqual(flags, [true, true, undefined]);
    const a = request.agent(app); await a.post('/api/auth/login').send({ email: admin.email, password: 'abcdef12' });
    const real = db.data.campaignLeads[2];
    assert.equal((await a.patch(`/api/admin/campaign-leads/${real.id}`).send({ isTest: true })).body.lead.isTest, true);
    assert.equal((await a.patch(`/api/admin/campaign-leads/${real.id}`).send({ isTest: false })).body.lead.isTest, false);
  });
});

describe('管理後台', () => {
  test('用戶總覽帶 isTest 與「可能重複」；管理員可切換測試標記（連動企業評測作答）；非管理員 403', async () => {
    const db = createDb(':memory:');
    const pw = await hashPassword('abcdef12');
    const mk = (name, email, role = 'user') => ({ id: randomUUID(), name, email, role, passwordHash: pw, createdAt: new Date().toISOString() });
    const admin = mk('adm', 'adm@corp.com', 'admin'); const stu = mk('學員', 's@corp.com'); const ph = mk('陳經理', 'm1@placeholder.invalid'); const real = mk('陳經理', 'chen@client.com');
    db.data.users.push(admin, stu, ph, real);
    db.data.companyMaturityResponses.push({ id: 'r1', userId: real.id, status: 'submitted' });
    const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
    const login = async (u) => { const a = request.agent(app); await a.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }); return a; };
    const a = await login(admin);
    const users = (await a.get('/api/admin/overview')).body.users;
    const get = (id) => users.find((u) => u.id === id);
    assert.equal(get(ph.id).isTest, true); assert.equal(get(ph.id).possibleDuplicate, true); assert.equal(get(real.id).possibleDuplicate, true);
    assert.equal(get(stu.id).isTest, false); assert.equal(get(stu.id).possibleDuplicate, false);
    assert.equal((await (await login(stu)).patch(`/api/admin/users/${stu.id}/test`).send({ isTest: true })).status, 403);
    assert.equal((await a.patch(`/api/admin/users/${real.id}/test`).send({ isTest: 'x' })).status, 400);
    assert.equal((await a.patch(`/api/admin/users/${real.id}/test`).send({ isTest: true })).status, 200);
    assert.equal(db.data.companyMaturityResponses[0].isTest, true);
    assert.ok(db.data.users.length === 4, '不刪資料');
  });

  test('企業評測名單：預設不含測試作答；?includeTest=1 才含；每列帶 isTest', async () => {
    const db = createDb(':memory:');
    const pw = await hashPassword('abcdef12');
    const mk = (name, email, role = 'user') => ({ id: randomUUID(), name, email, role, passwordHash: pw, createdAt: new Date().toISOString(), profile: { company: 'X', title: 'Y' } });
    const admin = mk('adm', 'adm@corp.com', 'admin'); const boss = mk('老闆', 'boss@corp.com'); const tester = mk('測試員', 'tester@example.com');
    db.data.users.push(admin, boss, tester);
    const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
    const login = async (u) => { const a = request.agent(app); await a.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }); return a; };
    const body = { version: 'starter', g1: '完全沒有，公司裡沒人用在工作上', p1: '11–30', p2: '製造', answers: Object.fromEntries(itemsOf('starter').map((i) => [i.id, 3])), n: { n1: ['行銷內容'], n2: ['降成本'], n3: ['缺人才'], n4a: '半年', n4b: '未編列', n5: '', n6: true }, sx: '沒有' };
    for (const u of [boss, tester]) { const ag = await login(u); await ag.put('/api/company-maturity/draft').send(body); assert.equal((await ag.post('/api/company-maturity/submit').send({ version: 'starter' })).status, 201); }
    const a = await login(admin);
    assert.deepEqual((await a.get('/api/admin/company-maturity/responses')).body.responses.map((r) => r.name), ['老闆']);
    assert.deepEqual((await a.get('/api/admin/company-maturity/contacts')).body.contacts.map((r) => r.name), ['老闆']);
    const all = (await a.get('/api/admin/company-maturity/responses?includeTest=1')).body.responses;
    assert.equal(all.length, 2); assert.equal(all.find((r) => r.name === '測試員').isTest, true); assert.equal(all.find((r) => r.name === '老闆').isTest, false);
  });
});
