import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { sendBatch } from '../src/lib/engagement.js';
import { currentBank } from '../src/lib/wpvBank.js';
import { currentBank as engagementBank } from '../src/lib/engagementBank.js';
import { DEFAULT_WPV_SETTINGS } from '../src/lib/wpv.js';

const DAY = 86400000; const day = (n) => new Date(Date.now() + 8 * 3600000 + n * DAY).toISOString().slice(0, 10);
const KEYS = ['ENGAGEMENT_ENABLED', 'WPV_ENABLED', 'CAMPAIGN_BOOKING_URL'];
beforeEach(() => { process.env.WPV_ENABLED = 'true'; }); afterEach(() => { for (const k of KEYS) delete process.env[k]; });
const U = '/api/engagement';
const CONTACT = '人資窗口 分機 100';
const BANK = currentBank();
const people = (n, dept = '甲') => Array.from({ length: n }, (_, i) => ({ name: `${dept}員工${i}`, email: `${dept === '甲' ? 'a' : 'b'}${i}@corp.example`, dept, team: '', level: '同仁' }));
const answers = (score = 4, over = {}) => ({ ...Object.fromEntries(BANK.items.map((q) => [q.id, q.reverse ? 6 - score : score])), ...Object.fromEntries(BANK.experience.map((q) => [q.id, 0])), ...over });

async function setup() {
  const db = createDb(':memory:'); const pw = await hashPassword('abcdef12');
  const mk = (name, email, role = 'user') => { const u = { id: randomUUID(), name, email, role, emailVerifiedAt: '2026-01-01T00:00:00Z', passwordHash: pw, createdAt: new Date().toISOString(), profile: { company: 'X', title: 'Y' } }; db.data.users.push(u); return u; };
  const admin = mk('管', 'admin@b.co', 'admin'); const coach = mk('教', 'coach@b.co', 'coach'); const coach2 = mk('別教', 'coach2@b.co', 'coach'); const user = mk('員', 'user@b.co');
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const login = async (u) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }).expect(200); return ag; };
  const ad = await login(admin);
  const body = (o = {}) => ({ surveyType: 'wpv', orgName: '示範公司', title: '第一次', startDate: day(0), endDate: day(14), coachId: coach.id, companyContact: CONTACT, ...o });
  const create = async (o) => (await ad.post(U).send(body(o)).expect(201)).body.survey;
  const approve = () => ad.post(`${U}/bank/approve`).send({ surveyType: 'wpv', version: BANK.version }).expect(200);
  const launch = async (id, rows) => {
    await ad.put(`${U}/${id}/roster`).send({ rows }).expect(200); await ad.post(`${U}/${id}/launch`).send({ rosterRev: 1 }).expect(200);
    const links = []; const s = db.data.engagementSurveys.find((x) => x.id === id);
    while ((await sendBatch(db, s, { send: async (m) => { links.push(m.text.match(/\/engage#(\S+)/)[1]); return { ok: true }; } })).remaining);
    return links;
  };
  const answer = (code, a = answers(), comments = {}) => request(app).post(`${U}/answer`).send({ code, answers: a, comments });
  return { db, app, coach, coach2, user, login, ad, body, create, approve, launch, answer };
}

describe('功能開關各自獨立', () => {
  test('只開健檢：敬業度的清單、建立、作答都是 404；健檢可以用', async () => {
    const { app, ad, body } = await setup();
    await ad.get(U).expect(404); await ad.get(`${U}?surveyType=engagement`).expect(404);
    await ad.post(U).send(body({ surveyType: undefined })).expect(404);
    assert.equal((await ad.get(`${U}?surveyType=wpv`).expect(200)).body.bank.version, BANK.version);
    assert.equal((await request(app).get('/api/health')).status, 200);
  });
  test('只開敬業度：健檢的場次、作答、題庫都是 404；兩個都關時整組 404', async () => {
    const { app, db, ad, body, create, approve, launch } = await setup(); await approve(); const s = await create(); const [code] = await launch(s.id, people(10));
    process.env.ENGAGEMENT_ENABLED = 'true'; delete process.env.WPV_ENABLED;
    await ad.get(`${U}?surveyType=wpv`).expect(404); await ad.post(U).send(body()).expect(404); await ad.get(`${U}/${s.id}`).expect(404);
    await request(app).post(`${U}/answer/open`).send({ code }).expect(404); await request(app).post(`${U}/answer`).send({ code, answers: answers() }).expect(404);
    assert.equal(db.data.engagementTallies.length, 0);
    assert.deepEqual((await ad.get(U).expect(200)).body.surveys, []);
    delete process.env.ENGAGEMENT_ENABLED; await ad.get(U).expect(404); await request(app).post(`${U}/answer/open`).send({ code: 'x' }).expect(404);
  });
  test('不認得的種類 404；兩種清單互不混在一起；核可各自獨立', async () => {
    process.env.ENGAGEMENT_ENABLED = 'true';
    const { ad, create, approve } = await setup(); await create();
    await ad.get(`${U}?surveyType=constructor`).expect(404);
    assert.equal((await ad.get(U)).body.surveys.length, 0); assert.equal((await ad.get(`${U}?surveyType=wpv`)).body.surveys.length, 1);
    await approve(); assert.equal((await ad.get(U)).body.bank.approved, false); assert.equal((await ad.get(U)).body.bank.version, engagementBank().version);
    assert.equal((await ad.get(`${U}?surveyType=wpv`)).body.bank.approved, true);
  });
  test('預設關閉', async () => { delete process.env.WPV_ENABLED; const { ad } = await setup(); await ad.get(`${U}?surveyType=wpv`).expect(404); });
});

describe('建立與發出', () => {
  test('公司申訴窗口必填、200 字內；開放題預設關閉', async () => {
    const { ad, body, create } = await setup();
    for (const companyContact of [undefined, '  ', '字'.repeat(201)]) await ad.post(U).send(body({ companyContact })).expect(400);
    const s = await create(); assert.equal(s.openEnabled, false); assert.equal(s.companyContact, CONTACT); assert.equal(s.surveyType, 'wpv');
    await ad.patch(`${U}/${s.id}`).send({ companyContact: '' }).expect(400);
    assert.equal((await ad.patch(`${U}/${s.id}`).send({ companyContact: '新窗口' }).expect(200)).body.survey.companyContact, '新窗口');
  });
  test('受邀 9 人不能開始、10 人可以；開放題要 30 人', async () => {
    const { ad, approve, create } = await setup(); await approve(); const s = await create();
    const tryLaunch = async (n) => { await ad.put(`${U}/${s.id}/roster`).send({ rows: people(n) }).expect(200); const rev = (await ad.get(`${U}/${s.id}`)).body.roster.rev; return ad.post(`${U}/${s.id}/launch`).send({ rosterRev: rev }); };
    assert.equal((await tryLaunch(9)).body.code, 'TOO_FEW');
    await ad.patch(`${U}/${s.id}`).send({ openEnabled: true }).expect(200); assert.equal((await tryLaunch(29)).body.code, 'OPEN_NEEDS_MORE');
    await ad.patch(`${U}/${s.id}`).send({ openEnabled: false }).expect(200); assert.equal((await tryLaunch(10)).status, 200);
    assert.equal((await ad.patch(`${U}/${s.id}`).send({ openEnabled: true }).expect(409)).body.code, 'LAUNCHED');
  });
  test('送審後改開放題要重新送審；教練不能自己核准', async () => {
    const { ad, coach, login, approve, create } = await setup(); await approve(); const s = await create(); const c = await login(coach);
    await c.put(`${U}/${s.id}/roster`).send({ rows: people(30) }).expect(200);
    assert.equal((await c.post(`${U}/${s.id}/launch`).expect(200)).body.survey.status, 'pending');
    assert.equal((await c.patch(`${U}/${s.id}`).send({ openEnabled: true }).expect(200)).body.survey.status, 'draft');
    assert.equal((await ad.get(`${U}/${s.id}`)).body.survey.launchable, null);
  });
  test('複測只能接同一種調查', async () => {
    process.env.ENGAGEMENT_ENABLED = 'true'; const { ad, body, approve, create, launch } = await setup(); await approve(); const s = await create(); await launch(s.id, people(10));
    await ad.post(U).send(body({ surveyType: 'engagement', previousId: s.id })).expect(400);
    const next = (await ad.post(U).send(body({ previousId: s.id, title: '第二次' })).expect(201)).body.survey; assert.equal(next.previousId, s.id); assert.equal(next.bankVersion, BANK.version);
  });
});

describe('作答、結果與權限', () => {
  test('整條流程：匿名作答 → 截止 → 報告；回應與資料庫都沒有單位的經歷次數', async () => {
    const { db, app, ad, approve, create, launch, answer } = await setup(); await approve(); const s = await create();
    const codes = await launch(s.id, [...people(8), ...people(8, '乙')]);
    const form = (await request(app).post(`${U}/answer/open`).send({ code: codes[0] }).expect(200)).body;
    assert.match(form.notice, /1955/); assert.match(form.notice, /1925/); assert.ok(form.notice.includes(CONTACT)); assert.deepEqual(form.open, []);
    const audits = db.data.auditLog.length;
    for (const [i, c] of codes.entries()) await answer(c, answers(4, i < 4 ? { X1: 2, X7: ['manager'] } : {})).expect(200);
    assert.equal(db.data.auditLog.length, audits, '作答不寫稽核');
    await ad.get(`${U}/${s.id}/report`).expect(409);
    await ad.post(`${U}/${s.id}/close`).expect(200);
    const { report } = (await ad.get(`${U}/${s.id}/report`).expect(200)).body;
    assert.equal(report.surveyType, 'wpv'); assert.equal(report.overall.id, 'priority'); assert.equal(report.experience.any, '25%–29%');
    assert.ok(!/X[1-7]/.test(JSON.stringify(report.units)));
    assert.ok(db.data.engagementTallies.filter((t) => t.kind !== 'company').every((t) => !Object.keys(t.counts).some((k) => k.startsWith('X') || /any|severe|source/.test(k))));
    assert.ok(!/anyOnce|severeMonthly|sourceAnswered/.test(JSON.stringify(report)));
  });
  test('別的教練、學員、主管 404／403；未登入 401', async () => {
    const { app, coach2, user, login, create } = await setup(); const s = await create();
    const c2 = await login(coach2); for (const p of ['', '/report', '/comments']) await c2.get(`${U}/${s.id}${p}`).expect(404);
    const u = await login(user); assert.ok([403, 404].includes((await u.get(`${U}/${s.id}/report`)).status));
    await request(app).get(`${U}/${s.id}`).expect(401);
  });
  test('主管角色的端點查不到任何調查內容', async () => {
    process.env.MANAGER_ROLE_ENABLED = 'true';
    try { const { user, login, create } = await setup(); const s = await create(); const u = await login(user); const r = await u.get('/api/team').expect(200); assert.ok(!JSON.stringify(r.body).includes(s.id)); await u.get(`/api/team/${s.id}`).expect(404); } finally { delete process.env.MANAGER_ROLE_ENABLED; }
  });
  test('開放題沒開：文字題端點沒有題目；開了滿 5 則才給管理員與負責的教練', async () => {
    const { ad, coach, login, approve, create, launch, answer } = await setup(); await approve();
    const a = await create(); const c1 = await launch(a.id, people(10)); for (const c of c1) await answer(c, answers(), { O1: '不該被存' }).expect(200);
    await ad.post(`${U}/${a.id}/close`).expect(200); assert.deepEqual((await ad.get(`${U}/${a.id}/comments`).expect(200)).body.questions, []);
    const b = await create({ openEnabled: true }); const c2 = await launch(b.id, people(30)); for (const c of c2.slice(0, 5)) await answer(c, answers(), { O1: '多一點尊重' }).expect(200);
    await ad.post(`${U}/${b.id}/close`).expect(200); const ca = await login(coach);
    assert.equal((await ca.get(`${U}/${b.id}/comments`).expect(200)).body.questions[0].texts.length, 5);
  });
  test('需優先處理時才附預約連結', async () => {
    process.env.CAMPAIGN_BOOKING_URL = 'https://calendar.app.google/x';
    const { ad, approve, create, launch, answer } = await setup(); await approve();
    for (const [score, want] of [[1, 'https://calendar.app.google/x'], [5, undefined]]) {
      const s = await create(); for (const c of await launch(s.id, people(10))) await answer(c, answers(score)).expect(200);
      await ad.post(`${U}/${s.id}/close`).expect(200); assert.equal((await ad.get(`${U}/${s.id}/report`)).body.report.bookingUrl, want);
    }
  });
});

describe('切點設定', () => {
  test('只有管理員能改；不合理的值不收；改完報告用新的切點、寫稽核、重啟後還在', async () => {
    const { db, ad, coach, login, approve, create, launch, answer } = await setup(); const c = await login(coach); const P = `${U}/settings/wpv`;
    await c.get(P).expect(403); await c.put(P).send({ settings: DEFAULT_WPV_SETTINGS }).expect(403);
    assert.deepEqual((await ad.get(P).expect(200)).body.settings, DEFAULT_WPV_SETTINGS);
    await ad.put(P).send({ settings: { ...DEFAULT_WPV_SETTINGS, redBelow: 4 } }).expect(400);
    await ad.put(P).send({ settings: { ...DEFAULT_WPV_SETTINGS, greenFrom: 4.5 } }).expect(200);
    assert.equal(db.data.auditLog.at(-1).action, 'update_wpv_settings');
    await approve(); const s = await create(); for (const code of await launch(s.id, people(10))) await answer(code, answers(4)).expect(200);
    await ad.post(`${U}/${s.id}/close`).expect(200); assert.equal((await ad.get(`${U}/${s.id}/report`)).body.report.total.axes.D1.light, 'yellow');
  });
});

describe('其他地方也依種類的開關過濾', () => {
  test('管理工作台的待核准件數、專案頁的調查清單：只算有開的種類', async () => {
    process.env.ENGAGEMENT_ENABLED = 'true';
    const { db, ad, create } = await setup(); const s = await create(); db.data.engagementSurveys.find((x) => x.id === s.id).submittedAt = new Date().toISOString();
    const pending = async () => (await ad.get('/api/admin/workbench').expect(200)).body.engagementPending; const listed = async () => (await ad.get('/api/coach/projects').expect(200)).body.unassigned.surveys;
    assert.equal(await pending(), 1); assert.equal((await listed())[0].surveyType, 'wpv');
    delete process.env.WPV_ENABLED; assert.equal(await pending(), 0); assert.deepEqual(await listed(), []);
  });
});
