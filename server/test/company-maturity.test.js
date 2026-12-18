import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { itemsOf, defaultSettings } from '../src/lib/companyMaturity.js';
import { requestDeletion, cancelDeletion, exportUserData } from '../src/lib/accountDeletion.js';
import { sweepStaleRecords } from '../src/lib/retention.js';

// 企業 AI 成熟度評測：路由、權限與資料生命週期（計分細節見 company-maturity-logic.test.js）。

const JWT_SECRET = 'test-secret-please-change';
async function setup() {
  const db = createDb(':memory:');
  const app = createApp({ db, jwtSecret: JWT_SECRET });
  const pw = await hashPassword('abcdef12');
  const mkUser = (name, extra = {}) => ({ id: randomUUID(), name, email: `${name}@b.co`, role: 'user', passwordHash: pw, createdAt: new Date().toISOString(), profile: { company: `${name}公司`, title: '總經理' }, ...extra });
  const admin = mkUser('admin', { role: 'admin' });
  const coach = mkUser('coach', { role: 'coach' });
  const boss = mkUser('boss', { trial: true });
  const other = mkUser('other');
  db.data.users.push(admin, coach, boss, other);
  const login = async (u) => { const a = request.agent(app); await a.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }); return a; };
  return { db, app, admin, coach, boss, other, login };
}
const body = (version, fn, n = {}) => ({
  version,
  g1: version === 'starter' ? '完全沒有，公司裡沒人用在工作上' : '部分部門或流程有在用', p1: '11–30', p2: '製造',
  answers: Object.fromEntries(itemsOf(version).map((i) => [i.id, fn(i)])),
  n: { n1: ['業務報價與開發', '財務會計與報表'], n2: ['省時間少加班'], n3: ['資安與機密外洩'], n4a: '3 個月', n4b: '未編列', n5: '報價常出錯，客戶很不滿意', n6: false, ...n },
  sx: version === 'starter' ? '有' : null,
});
async function submit(agent, version, fn = () => 3, n = {}) {
  const put = await agent.put('/api/company-maturity/draft').send(body(version, fn, n));
  assert.equal(put.status, 200, JSON.stringify(put.body));
  return agent.post('/api/company-maturity/submit').send({ version });
}

describe('企業 AI 成熟度評測：作答流程', () => {
  test('試用帳號可以作答；送出後取得受測者版報告', async () => {
    const { boss, login } = await setup();
    const a = await login(boss);
    const res = await submit(a, 'full', () => 3);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.report.total, 72);
    assert.equal(res.body.report.level.label, 'AI 流程整合期');
    assert.equal(res.body.report.dims.length, 6);
  });

  test('未登入不能用；沒填完不能送出並列出缺的題', async () => {
    const { boss, login, app } = await setup();
    assert.equal((await request(app).get('/api/company-maturity/config')).status, 401);
    const a = await login(boss);
    const b = body('full', () => 3); delete b.answers.A1; b.n.n1 = [];
    await a.put('/api/company-maturity/draft').send(b);
    const res = await a.post('/api/company-maturity/submit').send({ version: 'full' });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'INCOMPLETE');
    assert.ok(res.body.missing.some((m) => m.includes('A1')) && res.body.missing.includes('N1'));
  });

  test('自動儲存：同一版本只有一份草稿，GET /me 可續填；兩版分數各自獨立保存', async () => {
    const { boss, login, db } = await setup();
    const a = await login(boss);
    await a.put('/api/company-maturity/draft').send({ ...body('full', () => 2), answers: { A1: 4 } });
    await a.put('/api/company-maturity/draft').send({ ...body('full', () => 2), answers: { A1: 5, A2: 3 } });
    await a.put('/api/company-maturity/draft').send({ ...body('starter', () => 4), answers: { S1: 2 } });
    const me = (await a.get('/api/company-maturity/me')).body;
    assert.deepEqual(me.drafts.full.answers, { A1: 5, A2: 3 });
    assert.deepEqual(me.drafts.starter.answers, { S1: 2 });
    assert.equal(db.data.companyMaturityResponses.filter((r) => r.status === 'draft').length, 2);
  });

  test('可重複作答：每次送出留一筆（含逐題原始分數與時間），清單依時間排序', async () => {
    const { boss, login, db } = await setup();
    const a = await login(boss);
    const r1 = await submit(a, 'full', () => 1);
    const r2 = await submit(a, 'full', () => 5);
    assert.equal(r1.body.report.total, 48);
    assert.equal(r2.body.report.total, 96);
    const subs = db.data.companyMaturityResponses.filter((r) => r.status === 'submitted');
    assert.equal(subs.length, 2);
    assert.equal(subs[0].answers.A3, 1); // 原始分數，不是換算後
    assert.ok(subs.every((r) => r.submittedAt && r.startedAt && r.profileSnapshot.company === 'boss公司'));
    assert.equal((await a.get('/api/company-maturity/me')).body.submissions.length, 2);
  });

  test('受測者只能看自己的報告；別人的 id 回 404', async () => {
    const { boss, other, login } = await setup();
    const a = await login(boss); const b = await login(other);
    const id = (await submit(a, 'full')).body.report.id;
    assert.equal((await a.get(`/api/company-maturity/results/${id}`)).status, 200);
    assert.equal((await b.get(`/api/company-maturity/results/${id}`)).status, 404);
  });

  test('驗收：N6 未勾選 → 看得到報告、沒有預約按鈕、不在顧問聯繫名單；勾選後才有', async () => {
    const { boss, other, admin, login } = await setup();
    process.env.CAMPAIGN_BOOKING_URL = 'https://calendar.app.google/abc';
    try {
      const a = await login(boss); const b = await login(other); const adm = await login(admin);
      const off = await submit(a, 'full', () => 3, { n6: false });
      assert.equal(off.body.report.booking, null);
      const on = await submit(b, 'full', () => 3, { n6: true });
      assert.equal(on.body.report.booking.url, 'https://calendar.app.google/abc');
      const contacts = (await adm.get('/api/admin/company-maturity/contacts')).body.contacts;
      assert.equal(contacts.length, 1);
      assert.equal(contacts[0].email, 'other@b.co');
    } finally { delete process.env.CAMPAIGN_BOOKING_URL; }
  });

  test('受測者報告的回應不含一致性旗標、承受度燈號、追問或 N5 全文', async () => {
    const { boss, login } = await setup();
    const a = await login(boss);
    const res = await submit(a, 'full', (i) => (i.reverse ? 5 : 5)); // E3=5 → 與 E1 矛盾
    const t = JSON.stringify(res.body);
    for (const banned of ['flag', 'light', 'tolerance', 'followUps', '矛盾', '報價常出錯']) assert.ok(!t.includes(banned), banned);
    const cfg = JSON.stringify((await a.get('/api/company-maturity/config')).body);
    for (const banned of ['"reverse"', 'tolerance', '"pair"']) assert.ok(!cfg.includes(banned), banned);
  });

  test('草稿驗證：不屬於版本的題號、超過勾選上限都回 400', async () => {
    const { boss, login } = await setup();
    const a = await login(boss);
    assert.equal((await a.put('/api/company-maturity/draft').send({ ...body('full', () => 3), answers: { S1: 3 } })).status, 400);
    assert.equal((await a.put('/api/company-maturity/draft').send(body('full', () => 3, { n1: ['業務報價與開發', '行銷內容', '研發設計', '其他'] }))).status, 400);
  });

  test('首次進入說明：記下看過的政策版本', async () => {
    const { boss, login } = await setup();
    const a = await login(boss);
    assert.equal((await a.get('/api/company-maturity/me')).body.noticeAccepted, false);
    await a.post('/api/company-maturity/notice');
    assert.equal((await a.get('/api/company-maturity/me')).body.noticeAccepted, true);
  });
});

describe('企業 AI 成熟度評測：權限（伺服器端）', () => {
  test('驗收：一般受測者與教練請求預備單、清單、設定一律被擋', async () => {
    const { boss, coach, other, admin, login } = await setup();
    const a = await login(boss);
    const id = (await submit(a, 'full')).body.report.id;
    for (const who of [boss, coach, other]) {
      const ag = await login(who);
      for (const [m, url] of [['get', `/api/admin/company-maturity/responses/${id}`], ['get', '/api/admin/company-maturity/responses'], ['get', '/api/admin/company-maturity/contacts'], ['get', '/api/admin/company-maturity/config'], ['delete', `/api/admin/company-maturity/responses/${id}`]]) {
        const res = await ag[m](url);
        assert.equal(res.status, 403, `${who.name} ${m} ${url}`);
      }
      assert.equal((await ag.put('/api/admin/company-maturity/config').send({ settings: defaultSettings() })).status, 403);
    }
    assert.equal((await login(admin).then((g) => g.get(`/api/admin/company-maturity/responses/${id}`))).status, 200);
  });

  test('管理員的預備單：公司資料、承受度燈號、一致性旗標、N5 全文、追問；受測者看不到的都在這裡', async () => {
    const { boss, admin, login } = await setup();
    const a = await login(boss); const adm = await login(admin);
    const sub = await submit(a, 'full', (i) => (i.reverse ? 5 : 5)); // 反向題答 5 → 換算 1
    const sheet = (await adm.get(`/api/admin/company-maturity/responses/${sub.body.report.id}`)).body.sheet;
    assert.equal(sheet.respondent.company, 'boss公司');
    assert.equal(sheet.respondent.title, '總經理');
    assert.equal(sheet.respondent.headcount, '11–30');
    assert.equal(sheet.respondent.industry, '製造');
    assert.equal(sheet.flags.length, 3);
    assert.ok(['red', 'yellow', 'green'].includes(sheet.tolerance.risk.light));
    assert.deepEqual(sheet.riskWorries, ['資安與機密外洩']);
    assert.equal(sheet.needs.n5, '報價常出錯，客戶很不滿意');
    assert.ok(sheet.followUps.length > 0 && sheet.followUps.length <= 6);
    assert.ok(sheet.best && sheet.worst);
    const list = (await adm.get('/api/admin/company-maturity/responses')).body.responses;
    assert.equal(list[0].flagCount, 3);
    assert.ok(!JSON.stringify(list).includes('報價常出錯')); // 清單不帶 N5 全文
  });

  test('管理員改設定不需重新部署：儲存後立刻影響新的結果；不合法的設定被擋且不儲存', async () => {
    const { boss, admin, login } = await setup();
    const a = await login(boss); const adm = await login(admin);
    const cfg = (await adm.get('/api/admin/company-maturity/config')).body;
    assert.ok(cfg.adminGuide.length === 6);
    const bad = structuredClone(cfg.settings); bad.full.levels[1].min = 55;
    const rej = await adm.put('/api/admin/company-maturity/config').send({ settings: bad });
    assert.equal(rej.status, 400);
    assert.ok(rej.body.errors.length > 0);
    const custom = structuredClone(cfg.settings);
    custom.full.levels[0].max = 59; custom.full.levels[1].min = 60; custom.full.levels[1].max = 71;
    assert.equal((await adm.put('/api/admin/company-maturity/config').send({ settings: custom })).status, 200);
    assert.equal((await submit(a, 'full', () => 1)).body.report.level.label, 'AI 觀望期'); // 48 分
    await adm.post('/api/admin/company-maturity/config/reset');
    assert.equal((await submit(a, 'full', () => 1)).body.report.level.label, 'AI 試用探索期');
  });

  test('enabled=false 時受測者端點回 404', async () => {
    const { boss, admin, login } = await setup();
    const adm = await login(admin); const a = await login(boss);
    const cfg = (await adm.get('/api/admin/company-maturity/config')).body.settings;
    await adm.put('/api/admin/company-maturity/config').send({ settings: { ...cfg, enabled: false } });
    assert.equal((await a.get('/api/company-maturity/me')).status, 404);
    assert.equal((await a.get('/api/company-maturity/config')).body.enabled, false);
  });
});

describe('企業 AI 成熟度評測：資料生命週期', () => {
  test('申請刪除搬走作答、取消搬回；下載資料含自己填的內容但不含預備單', async () => {
    const { db, boss, login } = await setup();
    const a = await login(boss);
    await submit(a, 'full', () => 3, { n6: true });
    const user = db.data.users.find((u) => u.id === boss.id);
    const exp = exportUserData(db, user);
    assert.equal(exp.companyMaturity.length, 1);
    assert.equal(exp.companyMaturity[0].consentContact, true);
    const text = JSON.stringify(exp.companyMaturity);
    for (const banned of ['flag', 'followUps', 'tolerance']) assert.ok(!text.includes(banned));
    requestDeletion(db, user);
    assert.equal(db.data.companyMaturityResponses.length, 0);
    assert.equal(user.deletionHold.companyMaturityResponses.length, 1);
    cancelDeletion(db, user);
    assert.equal(db.data.companyMaturityResponses.length, 1);
  });

  test('保存期限：草稿 90 天沒更新刪除、已送出 2 年後刪除', async () => {
    const { db } = await setup();
    const day = 86400000; const now = Date.now();
    const iso = (d) => new Date(now - d * day).toISOString();
    db.data.companyMaturityResponses.push(
      { id: 'd1', status: 'draft', updatedAt: iso(100) }, { id: 'd2', status: 'draft', updatedAt: iso(10) },
      { id: 's1', status: 'submitted', submittedAt: iso(800) }, { id: 's2', status: 'submitted', submittedAt: iso(400) },
    );
    sweepStaleRecords(db, { now });
    assert.deepEqual(db.data.companyMaturityResponses.map((r) => r.id).sort(), ['d2', 's2']);
  });
});
