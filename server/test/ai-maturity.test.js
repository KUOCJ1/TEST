import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { scoreAiMaturity, ITEM_IDS, notifyNewLead, sendLeadReport, postLeadWebhook, createLead } from '../src/lib/aiMaturity.js';
import { sweepStaleRecords } from '../src/lib/retention.js';

// 行銷活動：中小企業 AI 成熟度快速評估（免註冊作答、留資料拿報告）。

const JWT_SECRET = 'test-secret-please-change';
const all = (v) => Object.fromEntries(ITEM_IDS.map((id) => [id, v]));
const contact = { name: '王老闆', company: '範例商行', title: '總經理', size: '10–50人', email: 'Boss@Example.com', phone: '0912-000-000', industry: '零售', painPoint: '客服回覆太慢' };

async function setup() {
  const db = createDb(':memory:');
  const app = createApp({ db, jwtSecret: JWT_SECRET });
  const pw = await hashPassword('abcdef12');
  const admin = { id: randomUUID(), name: '管理員', email: 'admin@b.co', role: 'admin', passwordHash: pw, createdAt: new Date().toISOString() };
  const user = { id: randomUUID(), name: '學員', email: 'u@b.co', role: 'user', passwordHash: pw, createdAt: new Date().toISOString() };
  db.data.users.push(admin, user);
  const login = async (u) => { const a = request.agent(app); await a.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }); return a; };
  return { db, app, admin, user, login };
}

describe('AI 成熟度評估：計分', () => {
  test('四級與分數；最弱兩個面向；不完整回 null', () => {
    assert.equal(scoreAiMaturity(all(1)).level.name, '觀望期');
    assert.equal(scoreAiMaturity(all(1)).score, 0);
    assert.equal(scoreAiMaturity(all(5)).score, 100);
    assert.equal(scoreAiMaturity(all(5)).level.name, '擴展期');
    const a = { ...all(4), d1: 1, d2: 1, d3: 2, g1: 2, g2: 2, g3: 2 };
    const r = scoreAiMaturity(a);
    assert.deepEqual(r.weakest, ['data', 'governance']);
    assert.equal(r.level.name, '導入期');
    assert.equal(scoreAiMaturity({ ...all(3), s1: 6 }), null);
    assert.equal(scoreAiMaturity({ s1: 3 }), null);
  });
});

describe('AI 成熟度評估：免登入送出名單', () => {
  test('送出後回結果（伺服器自己算）；名單存下來；Email 轉小寫', async () => {
    const { app, db } = await setup();
    const res = await request(app).post('/api/public/ai-maturity/leads').send({
      answers: all(3), contact, consent: { privacy: true, marketing: false }, source: { utm_source: 'fb', junk: 'x' },
      result: { level: { name: '假的' } },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.result.level.name, '導入期');
    const lead = db.data.campaignLeads[0];
    assert.equal(lead.contact.email, 'boss@example.com');
    assert.deepEqual(lead.source, { utm_source: 'fb' });
    assert.equal(lead.consent.marketing, false);
    assert.ok(lead.consent.policyVersion);
  });

  test('缺必填、沒勾同意、作答不完整都擋；機器人陷阱不存', async () => {
    const { app, db } = await setup();
    const post = (body) => request(app).post('/api/public/ai-maturity/leads').send(body);
    assert.equal((await post({ answers: all(3), contact: { ...contact, phone: '' }, consent: { privacy: true } })).body.code, 'INVALID_CONTACT');
    assert.equal((await post({ answers: all(3), contact: { ...contact, size: '1000人' }, consent: { privacy: true } })).body.code, 'INVALID_CONTACT');
    assert.equal((await post({ answers: all(3), contact: { ...contact, email: 'x' }, consent: { privacy: true } })).body.code, 'INVALID_CONTACT');
    assert.equal((await post({ answers: all(3), contact, consent: {} })).body.code, 'CONSENT_REQUIRED');
    assert.equal((await post({ answers: { s1: 3 }, contact, consent: { privacy: true } })).body.code, 'INVALID_ANSWERS');
    assert.equal((await post({ answers: all(3), contact, consent: { privacy: true }, website: 'spam.example' })).status, 201);
    assert.equal(db.data.campaignLeads.length, 0);
  });

  test('報告連結只回公司名稱與結果，不回聯絡資料', async () => {
    const { app } = await setup();
    const { id } = (await request(app).post('/api/public/ai-maturity/leads').send({ answers: all(2), contact, consent: { privacy: true } })).body;
    const rep = await request(app).get(`/api/public/ai-maturity/report/${id}`);
    assert.equal(rep.status, 200);
    assert.equal(rep.body.company, '範例商行');
    assert.equal(JSON.stringify(rep.body).includes('0912'), false);
    assert.equal(JSON.stringify(rep.body).includes('boss@'), false);
    assert.equal((await request(app).get(`/api/public/ai-maturity/report/${randomUUID()}`)).status, 404);
  });

  test('預約連結只接受 https', async () => {
    const { app } = await setup();
    process.env.CAMPAIGN_BOOKING_URL = 'javascript:alert(1)';
    assert.equal((await request(app).get('/api/public/ai-maturity/config')).body.bookingUrl, '');
    process.env.CAMPAIGN_BOOKING_URL = 'https://calendar.app.google/abc';
    assert.equal((await request(app).get('/api/public/ai-maturity/config')).body.bookingUrl, 'https://calendar.app.google/abc');
    delete process.env.CAMPAIGN_BOOKING_URL;
    // 嵌入網址：只接受 Google 日曆預約時間表，並補上 gv=true
    process.env.CAMPAIGN_BOOKING_EMBED_URL = 'https://calendar.google.com/calendar/appointments/schedules/XYZ';
    assert.equal((await request(app).get('/api/public/ai-maturity/config')).body.bookingEmbedUrl, 'https://calendar.google.com/calendar/appointments/schedules/XYZ?gv=true');
    process.env.CAMPAIGN_BOOKING_EMBED_URL = 'https://evil.example/calendar/appointments/x';
    assert.equal((await request(app).get('/api/public/ai-maturity/config')).body.bookingEmbedUrl, '');
    delete process.env.CAMPAIGN_BOOKING_EMBED_URL;
  });
});

describe('AI 成熟度評估：通知與串接', () => {
  test('通知信寄給活動窗口、含所有欄位；報告信寄給填答者；webhook 送出結構化欄位', async () => {
    const db = createDb(':memory:');
    const { lead } = createLead(db, { answers: all(4), contact, consent: { privacy: true, marketing: true } }, { policyVersion: 'v' });
    const sent = [];
    const send = async (m) => { sent.push(m); return { ok: true }; };
    process.env.CAMPAIGN_NOTIFY_EMAIL = 'campaign@example.com';
    await notifyNewLead(lead, { send, configured: true });
    await sendLeadReport(lead, { send, configured: true });
    delete process.env.CAMPAIGN_NOTIFY_EMAIL;
    assert.equal(sent[0].to, 'campaign@example.com');
    for (const v of ['王老闆', '範例商行', '總經理', '10–50人', 'boss@example.com', '0912-000-000', '零售', '客服回覆太慢', '擴展期']) assert.ok(sent[0].text.includes(v), v);
    assert.equal(sent[1].to, 'boss@example.com');
    assert.match(sent[1].text, new RegExp(`report=${lead.id}`));
    // 先深度版、再預約（M01）；有沒有預約連結都一樣。
    assert.match(sent[1].text, /\/company-check\n/); process.env.CAMPAIGN_BOOKING_URL = 'https://calendar.app.google/abc'; await sendLeadReport(lead, { send, configured: true }); delete process.env.CAMPAIGN_BOOKING_URL;
    const t = sent.pop().text; assert.match(t, /2\. 預約 30 分鐘免費線上診斷：/); assert.ok(t.indexOf('/company-check') > 0 && t.indexOf('/company-check') < t.indexOf('https://calendar.app.google/abc'));
    let posted;
    const fetchImpl = async (url, opts) => { posted = { url, body: JSON.parse(opts.body) }; return { ok: true, status: 200 }; };
    assert.equal((await postLeadWebhook(lead, { url: 'https://script.google.com/x', fetchImpl })).ok, true);
    assert.equal(posted.body.company, '範例商行');
    assert.equal(posted.body.dim_strategy, 4);
    assert.equal((await postLeadWebhook(lead, { url: '', fetchImpl })).code, 'NOT_CONFIGURED');
  });

  test('名單保存 2 年後自動清除', () => {
    const db = createDb(':memory:');
    createLead(db, { answers: all(3), contact, consent: { privacy: true } }, { policyVersion: 'v', now: Date.now() - 731 * 864e5 });
    createLead(db, { answers: all(3), contact, consent: { privacy: true } }, { policyVersion: 'v' });
    sweepStaleRecords(db);
    assert.equal(db.data.campaignLeads.length, 1);
  });
});

describe('AI 成熟度評估：管理端', () => {
  test('只有管理員看得到名單、改狀態、刪除（留稽核）', async () => {
    const { app, admin, user, login, db } = await setup();
    await request(app).post('/api/public/ai-maturity/leads').send({ answers: all(3), contact, consent: { privacy: true } });
    assert.equal((await (await login(user)).get('/api/admin/campaign-leads')).status, 403);
    assert.equal((await request(app).get('/api/admin/campaign-leads')).status, 401);
    const a = await login(admin);
    const { leads } = (await a.get('/api/admin/campaign-leads')).body;
    assert.equal(leads.length, 1);
    assert.equal((await a.patch(`/api/admin/campaign-leads/${leads[0].id}`).send({ status: 'booked', note: '週三下午' })).body.lead.status, 'booked');
    assert.equal((await a.patch(`/api/admin/campaign-leads/${leads[0].id}`).send({ status: 'x' })).status, 400);
    assert.equal((await a.delete(`/api/admin/campaign-leads/${leads[0].id}`)).status, 200);
    assert.equal(db.data.campaignLeads.length, 0);
    assert.ok(db.data.auditLog.some((e) => e.action === 'delete_campaign_lead'));
  });
});
