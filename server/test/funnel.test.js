import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { companyKey, emailDomain, keysOf, buildFunnel, marketingRecipients, pruneFunnelStates } from '../src/lib/funnel.js';
import { sweepStaleRecords } from '../src/lib/retention.js';
import { purgeUser } from '../src/lib/accountDeletion.js';

// D3：活動名單＋企業成熟度聯繫名單，合併成一家公司一列；狀態、備註、下次聯繫日在帳戶層級；行銷寄送名單只含同意者。
const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();
const NOW = Date.parse('2027-01-15T04:00:00Z');

const lead = (id, company, email, over = {}) => ({
  id, createdAt: iso(NOW - 3 * DAY), status: 'new', note: '',
  contact: { company, name: `聯絡人${id}`, title: '總經理', size: '10–50人', email, phone: '0912', industry: '製造', painPoint: '' },
  result: { score: 40, level: { name: '試用期' }, dimensions: [] }, consent: { privacy: true, marketing: false }, ...over,
});

async function setup() {
  const db = createDb(':memory:');
  const pw = await hashPassword('abcdef12');
  const mk = (name, role) => ({ id: randomUUID(), name, email: `${name}@own.co`, role, passwordHash: pw, createdAt: iso(NOW), profile: { company: '', title: '' } });
  const admin = mk('admin', 'admin'); const coach = mk('coach', 'coach'); const boss = { ...mk('boss', 'user'), email: 'boss@acme-tw.com', profile: { company: 'ACME 股份有限公司', title: '董事長' } };
  db.data.users.push(admin, coach, boss);
  db.data.campaignLeads = [];
  db.data.companyMaturityResponses = [];
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const login = async (u) => { const a = request.agent(app); await a.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }); return a; };
  const resp = (id, userId, over = {}) => ({ id, userId, status: 'submitted', version: 'full', startedAt: iso(NOW - DAY), submittedAt: iso(NOW - DAY), p1: '10–50人', p2: '製造', answers: {}, n: { n6: true }, profileSnapshot: { company: 'ACME 股份有限公司', title: '董事長' }, ...over });
  return { db, app, admin, coach, boss, login, resp };
}

describe('合併鍵', () => {
  test('公司名稱正規化：全形半形、空白標點、股份有限公司之類的尾巴都不影響；太短不拿來合併', () => {
    assert.equal(companyKey('ACME 股份有限公司'), companyKey('Acme Co., Ltd.'));
    assert.equal(companyKey('榕耀管理顧問（股）有限公司'), companyKey('榕耀 管理顧問 有限公司'));
    assert.equal(companyKey('Ａｃｍｅ　Ｉｎｃ'), 'acme');
    assert.equal(companyKey('A'), '');
    assert.equal(companyKey(''), '');
    assert.notEqual(companyKey('甲乙科技公司'), companyKey('丙丁科技公司'));
    assert.equal(companyKey('甲公司'), '', '去掉尾巴只剩 1 個字：不拿公司名稱合併（改看信箱網域）');
  });
  test('Email 網域：公司信箱用網域合併，Gmail 這類通用信箱不拿來合併，只有個人信箱又沒公司名就自己一家（雜湊、不存明文）', () => {
    assert.equal(emailDomain('A@Acme-TW.com'), 'acme-tw.com');
    assert.deepEqual(keysOf({ company: '', email: 'x@acme-tw.com' }), ['d:acme-tw.com']);
    assert.deepEqual(keysOf({ company: 'ACME', email: 'x@gmail.com' }), ['c:acme']);
    const solo = keysOf({ company: '', email: 'someone@gmail.com' });
    assert.equal(solo.length, 1);
    assert.match(solo[0], /^e:[0-9a-f]{16}$/);
    assert.ok(!solo[0].includes('someone'));
  });
});

describe('漏斗合併', () => {
  test('同一家公司做過快評又做完整評測 → 一列；人、來源、等級都在裡面', async () => {
    const { db, resp, boss } = await setup();
    db.data.campaignLeads.push(lead('l1', 'Acme Co., Ltd.', 'ceo@acme-tw.com', { consent: { privacy: true, marketing: true } }));
    db.data.companyMaturityResponses.push(resp('r1', boss.id));
    db.data.campaignLeads.push(lead('l2', '另一家公司', 'x@other.com'));
    const { accounts, summary } = buildFunnel(db, { now: NOW });
    assert.equal(accounts.length, 2);
    assert.equal(summary.total, 2);
    const acme = accounts.find((a) => a.entries.length === 2);
    assert.deepEqual(acme.entries.map((e) => e.source).sort(), ['campaign', 'company']);
    assert.equal(acme.people.length, 2);
    assert.ok(acme.keys.includes('c:acme') && acme.keys.includes('d:acme-tw.com'));
  });

  test('同網域的兩個人（公司名寫法不同）也併成一家；通用信箱不會把不相干的人併在一起', async () => {
    const { db } = await setup();
    db.data.campaignLeads.push(lead('l1', '甲科技', 'a@jia-tech.com'), lead('l2', 'Jia Tech', 'b@jia-tech.com'), lead('l3', '路人公司一', 'p@gmail.com'), lead('l4', '路人公司二', 'q@gmail.com'));
    const { accounts } = buildFunnel(db, { now: NOW });
    assert.equal(accounts.length, 3);
    assert.equal(accounts.find((a) => a.entries.length === 2).company.length > 0, true);
  });

  test('企業評測只有「勾了同意顧問聯繫（N6）」的才進名單；草稿不進', async () => {
    const { db, resp, boss } = await setup();
    db.data.companyMaturityResponses.push(resp('r1', boss.id, { n: { n6: false } }), resp('r2', boss.id, { status: 'draft' }));
    assert.equal(buildFunnel(db, { now: NOW }).accounts.length, 0);
  });

  test('測試資料預設不列出（整組都是測試才算）；includeTest 才列出', async () => {
    const { db } = await setup();
    db.data.campaignLeads.push(lead('t1', '測試公司', 'e2e@example.com', { isTest: true }), lead('t2', '真公司', 'r@real-co.com'));
    assert.equal(buildFunnel(db, { now: NOW }).accounts.length, 1);
    assert.equal(buildFunnel(db, { includeTest: true, now: NOW }).accounts.length, 2);
    db.data.campaignLeads.push(lead('t3', '測試公司', 'real-person@example.com'));
    assert.equal(buildFunnel(db, { now: NOW }).accounts.length, 2, '同公司只要有一筆真資料，這家就不算測試');
  });

  test('預設狀態由活動名單推導（最進階者）；沒有備註就用活動名單最近的備註', async () => {
    const { db } = await setup();
    db.data.campaignLeads.push(lead('l1', '甲', 'a@jia.co', { status: 'contacted', note: '已打過電話' }), lead('l2', '甲', 'b@jia.co', { status: 'booked' }));
    const a = buildFunnel(db, { now: NOW }).accounts[0];
    assert.equal(a.status, 'booked');
    assert.equal(a.note, '已打過電話');
  });
});

describe('漏斗 API（只有管理員）', () => {
  test('教練與一般用戶 403、未登入 401', async () => {
    const { coach, boss, app, login } = await setup();
    for (const u of [coach, boss]) {
      const ag = await login(u);
      assert.equal((await ag.get('/api/admin/funnel')).status, 403);
      assert.equal((await ag.patch('/api/admin/funnel/accounts').send({ keys: ['c:x'], status: 'booked' })).status, 403);
      assert.equal((await ag.get('/api/admin/funnel/marketing-recipients')).status, 403);
    }
    assert.equal((await request(app).get('/api/admin/funnel')).status, 401);
  });

  test('改狀態、備註、下次聯繫日：存在帳戶層級；同公司的活動名單一起改狀態；稽核不記備註內容', async () => {
    const { db, admin, login, resp, boss } = await setup();
    db.data.campaignLeads.push(lead('l1', 'ACME', 'a@acme-tw.com'), lead('l2', 'Acme Ltd', 'b@acme-tw.com'));
    db.data.companyMaturityResponses.push(resp('r1', boss.id));
    const ag = await login(admin);
    const { accounts } = (await ag.get('/api/admin/funnel')).body;
    assert.equal(accounts.length, 1);
    const r = await ag.patch('/api/admin/funnel/accounts').send({ keys: accounts[0].keys, status: 'contacted', note: '  老闆想先看報價（機密備註）  ', nextContactAt: '2027-02-01' }).expect(200);
    assert.equal(r.body.account.status, 'contacted');
    assert.equal(r.body.account.note, '老闆想先看報價（機密備註）');
    assert.equal(r.body.account.nextContactAt, '2027-02-01');
    assert.deepEqual(db.data.campaignLeads.map((l) => l.status), ['contacted', 'contacted']);
    const again = (await ag.get('/api/admin/funnel')).body.accounts[0];
    assert.equal(again.status, 'contacted');
    assert.equal(db.data.funnelAccounts.length, 1, '同一家公司只會有一筆狀態');
    assert.ok(!JSON.stringify(db.data.auditLog).includes('機密備註'));
    assert.ok(db.data.auditLog.some((e) => e.action === 'funnel.update'));
  });

  test('驗證：狀態不在清單、備註太長、日期格式錯、沒有 keys、找不到帳戶', async () => {
    const { db, admin, login } = await setup();
    db.data.campaignLeads.push(lead('l1', 'ACME', 'a@acme-tw.com'));
    const ag = await login(admin);
    const keys = (await ag.get('/api/admin/funnel')).body.accounts[0].keys;
    assert.equal((await ag.patch('/api/admin/funnel/accounts').send({ keys, status: 'won' })).status, 400);
    assert.equal((await ag.patch('/api/admin/funnel/accounts').send({ keys, note: '字'.repeat(501) })).status, 400);
    assert.equal((await ag.patch('/api/admin/funnel/accounts').send({ keys, nextContactAt: '2027/02/01' })).status, 400);
    assert.equal((await ag.patch('/api/admin/funnel/accounts').send({ status: 'booked' })).status, 400);
    assert.equal((await ag.patch('/api/admin/funnel/accounts').send({ keys: ['c:nope'], status: 'booked' })).status, 404);
    assert.equal((await ag.patch('/api/admin/funnel/accounts').send({ keys, nextContactAt: '' })).status, 200, '清空下次聯繫日');
  });

  test('今天到期：下次聯繫日 ≤ 今天（台灣時間）且沒結案才算；結案不算', async () => {
    const { db, admin, login } = await setup();
    db.data.campaignLeads.push(lead('l1', '甲公司', 'a@jia.co'), lead('l2', '乙公司', 'b@yi.co'), lead('l3', '丙公司', 'c@bing.co'));
    const ag = await login(admin);
    const f = (await ag.get('/api/admin/funnel')).body.accounts;
    const by = (name) => f.find((a) => a.company === name).keys;
    await ag.patch('/api/admin/funnel/accounts').send({ keys: by('甲公司'), nextContactAt: '2000-01-01' }).expect(200);
    await ag.patch('/api/admin/funnel/accounts').send({ keys: by('乙公司'), nextContactAt: '2000-01-01', status: 'closed' }).expect(200);
    await ag.patch('/api/admin/funnel/accounts').send({ keys: by('丙公司'), nextContactAt: '2999-01-01' }).expect(200);
    const res = (await ag.get('/api/admin/funnel')).body;
    assert.equal(res.summary.dueToday, 1);
    assert.equal(res.accounts[0].company, '甲公司', '到期的排最前面');
    assert.equal(res.accounts.find((a) => a.company === '乙公司').dueToday, false);
  });
});

describe('行銷寄送名單：未勾同意活動資訊的人不得進去', () => {
  test('只有 marketing=true 且有 Email 的人；顧問聯繫同意不等於同意收行銷信；測試資料不含', async () => {
    const { db, admin, login, resp, boss } = await setup();
    db.data.campaignLeads.push(
      lead('l1', '甲', 'yes@jia.co', { consent: { privacy: true, marketing: true } }),
      lead('l2', '乙', 'no@yi.co', { consent: { privacy: true, marketing: false } }),
      lead('l3', '測', 'e2e@example.com', { isTest: true, consent: { privacy: true, marketing: true } }),
    );
    db.data.companyMaturityResponses.push(resp('r1', boss.id)); // 勾了顧問聯繫（n6）但沒有任何行銷同意
    const ag = await login(admin);
    const r = (await ag.get('/api/admin/funnel/marketing-recipients').expect(200)).body.recipients;
    assert.deepEqual(r.map((x) => x.email), ['yes@jia.co']);
    assert.ok(!JSON.stringify(r).includes('boss@acme-tw.com'));
    assert.equal(db.data.auditLog.find((e) => e.action === 'funnel.exportMarketing').count, 1);
    assert.deepEqual(marketingRecipients(buildFunnel(db, { now: NOW }).accounts).map((x) => x.email), ['yes@jia.co']);
  });
});

describe('刪除連動：備註可能含個人資料，沒有聯絡資料的帳戶狀態不能留著', () => {
  const withState = async () => {
    const s = await setup();
    s.db.data.campaignLeads.push(lead('l1', '甲公司', 'a@jia.co'));
    const ag = await s.login(s.admin);
    const keys = (await ag.get('/api/admin/funnel')).body.accounts[0].keys;
    await ag.patch('/api/admin/funnel/accounts').send({ keys, note: '個人電話 0912345678' }).expect(200);
    return { ...s, ag };
  };
  test('管理員刪掉活動名單：帳戶狀態（含備註）一起刪；同公司還有別的名單就保留', async () => {
    const { db, ag } = await withState();
    db.data.campaignLeads.push(lead('l2', '甲公司', 'b@jia.co'));
    await ag.delete('/api/admin/campaign-leads/l1').expect(200);
    assert.equal(db.data.funnelAccounts.length, 1, '同公司還有 l2，保留');
    await ag.delete('/api/admin/campaign-leads/l2').expect(200);
    assert.equal(db.data.funnelAccounts.length, 0);
    assert.ok(!JSON.stringify(db.data).includes('0912345678'));
  });
  test('名單到期被定期清理：帳戶狀態一起清', async () => {
    const { db } = await withState();
    db.data.campaignLeads[0].createdAt = iso(NOW - 800 * DAY);
    const removed = sweepStaleRecords(db, { now: NOW });
    assert.equal(removed.campaignLeads, 1);
    assert.equal(removed.funnelAccounts, 1);
    assert.equal(db.data.funnelAccounts.length, 0);
  });
  test('填答者永久刪除帳號：他的企業作答不在了，只剩他的名單帳戶也清掉', async () => {
    const { db, resp, boss, admin, login } = await setup();
    db.data.companyMaturityResponses.push(resp('r1', boss.id));
    const ag = await login(admin);
    const keys = (await ag.get('/api/admin/funnel')).body.accounts[0].keys;
    await ag.patch('/api/admin/funnel/accounts').send({ keys, note: '關於董事長的備註' }).expect(200);
    purgeUser(db, db.data.users.find((u) => u.id === boss.id));
    assert.equal(db.data.funnelAccounts.length, 0);
  });
  test('pruneFunnelStates 本身：沒有任何聯絡資料對應的狀態才刪', async () => {
    const { db } = await setup();
    db.data.campaignLeads.push(lead('l1', '甲公司', 'a@jia.co'));
    // 「甲公司」去掉尾巴只剩 1 個字，不拿來合併，所以這家的鍵是信箱網域 d:jia.co。
    db.data.funnelAccounts = [{ id: 'a', keys: ['d:jia.co'], status: 'new', updatedAt: iso(NOW) }, { id: 'b', keys: ['c:ghost'], status: 'new', updatedAt: iso(NOW) }];
    assert.equal(pruneFunnelStates(db), 1);
    assert.deepEqual(db.data.funnelAccounts.map((s) => s.id), ['a']);
  });
});
