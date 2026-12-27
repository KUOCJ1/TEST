import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { sendBatch, sweepEngagement } from '../src/lib/engagement.js';
import { currentBank } from '../src/lib/psysafeBank.js';
import { DEFAULT_PSYSAFE_SETTINGS, ratingOf, validatePsysafeSettings } from '../src/lib/psysafe.js';
import { notifyLeaders } from '../src/lib/psysafeLeaders.js';
import { requestDeletion, cancelDeletion, exportUserData } from '../src/lib/accountDeletion.js';

const DAY = 86400000; const day = (n) => new Date(Date.now() + 8 * 3600000 + n * DAY).toISOString().slice(0, 10);
const KEYS = ['ENGAGEMENT_ENABLED', 'WPV_ENABLED', 'PSYSAFE_ENABLED'];
beforeEach(() => { process.env.PSYSAFE_ENABLED = 'true'; }); afterEach(() => { for (const k of KEYS) delete process.env[k]; });
const U = '/api/engagement'; const L = '/api/psysafe'; const BANK = currentBank(); const AX = BANK.axes.map((a) => a.id);
const people = (n, dept) => Array.from({ length: n }, (_, i) => ({ name: `${dept}員${i}`, email: `${dept.charCodeAt(0)}-${i}@corp.example`, dept }));
/** score：每一題換算後都是這個分數；byAxis 可以個別指定構面。 */
const answers = (score = 4, byAxis = {}) => Object.fromEntries(BANK.items.map((q) => { const v = byAxis[q.axis] ?? score; return [q.id, q.reverse ? 6 - v : v]; }));

async function setup() {
  const db = createDb(':memory:'); const pw = await hashPassword('abcdef12');
  const mk = (name, email, role = 'user', extra = {}) => { const u = { id: randomUUID(), name, email, role, emailVerifiedAt: '2026-01-01T00:00:00Z', passwordHash: pw, createdAt: new Date().toISOString(), profile: { company: 'X', title: 'Y' }, ...extra }; db.data.users.push(u); return u; };
  const admin = mk('管', 'admin@b.co', 'admin'); const coach = mk('教', 'coach@b.co', 'coach'); const coach2 = mk('別教', 'coach2@b.co', 'coach');
  const lead = mk('甲主管', 'lead-a@corp.example'); const lead2 = mk('乙主管', 'lead-b@corp.example'); const user = mk('員', 'user@b.co');
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const login = async (u) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }).expect(200); return ag; };
  const ad = await login(admin); await ad.post(`${U}/bank/approve`).send({ surveyType: 'psysafe', version: BANK.version }).expect(200);
  const body = (o = {}) => ({ surveyType: 'psysafe', orgName: '示範公司', title: '第一次', startDate: day(0), endDate: day(14), coachId: coach.id, ...o });
  const create = async (o) => (await ad.post(U).send(body(o)).expect(201)).body.survey;
  const LEADERS = [{ team: '甲隊', email: lead.email }, { team: '乙隊', email: lead2.email }];
  const setLeaders = (id, rows = LEADERS) => ad.put(`${U}/${id}/leaders`).send({ rows });
  const launch = async (id, rows, leaders = LEADERS) => {
    await ad.put(`${U}/${id}/roster`).send({ rows }).expect(200); if (leaders) await setLeaders(id, leaders).expect(200);
    const { roster } = (await ad.get(`${U}/${id}`)).body; await ad.post(`${U}/${id}/launch`).send({ rosterRev: roster.rev }).expect(200);
    const links = {}; const s = db.data.engagementSurveys.find((x) => x.id === id);
    while ((await sendBatch(db, s, { send: async (m) => { links[m.to] = m.text.match(/\/engage#(\S+)/)[1]; return { ok: true }; } })).remaining);
    return links;
  };
  const answer = (code, a = answers(), comments = {}) => request(app).post(`${U}/answer`).send({ code, answers: a, comments });
  const fill = async (links, rows, a, comments) => { for (const r of rows) await answer(links[r.email], a, comments).expect(200); };
  const close = (id) => ad.post(`${U}/${id}/close`).expect(200);
  const report = async (id) => (await ad.get(`${U}/${id}/report`).expect(200)).body.report;
  return { db, app, admin, coach, coach2, lead, lead2, user, login, ad, body, create, setLeaders, launch, answer, fill, close, report, LEADERS };
}
const A = people(6, '甲隊'); const B = people(6, '乙隊');

describe('題庫、設定與開關', () => {
  test('24 題、每構面第 4 題反向、兩題開放題；沒有引用既有量表的字樣', () => {
    assert.equal(BANK.items.length, 24); assert.deepEqual(BANK.items.filter((q) => q.reverse).map((q) => q.id), AX.map((a) => `${a}-4`)); assert.deepEqual(BANK.open.map((q) => q.id), ['O1', 'O2']); assert.ok(!/Edmondson|Google|Aristotle/i.test(JSON.stringify(BANK)));
  });
  test('切點：待建立 <3.0、部分建立 3.0–3.7、穩固 ≥3.8；設定要合理', () => {
    const r = (v) => ratingOf(v, DEFAULT_PSYSAFE_SETTINGS); assert.deepEqual([2.9, 3, 3.7, 3.8].map(r), ['low', 'mid', 'mid', 'high']); assert.equal(DEFAULT_PSYSAFE_SETTINGS.provisional, true);
    assert.equal(validatePsysafeSettings({ midFrom: 3.8, highFrom: 3, gapFlag: 0.5 }).ok, false); assert.equal(validatePsysafeSettings({ midFrom: 3, highFrom: 3.8, gapFlag: 0 }).ok, false); assert.equal(validatePsysafeSettings(undefined).ok, false);
  });
  test('沒開：場次、負責人端點全部 404；只開別的種類也一樣', async () => {
    const { ad, lead, login, create } = await setup(); const s = await create(); const le = await login(lead); process.env.ENGAGEMENT_ENABLED = 'true'; delete process.env.PSYSAFE_ENABLED;
    await ad.get(`${U}?surveyType=psysafe`).expect(404); await ad.get(`${U}/${s.id}`).expect(404); await le.get(`${L}/mine`).expect(404); await le.get(`${L}/${s.id}`).expect(404); await ad.get(`${U}/settings/psysafe`).expect(404);
  });
  test('切點可由管理員調整、教練不行', async () => {
    const { ad, coach, login } = await setup(); assert.equal((await ad.get(`${U}/settings/psysafe`).expect(200)).body.settings.highFrom, 3.8); await ad.put(`${U}/settings/psysafe`).send({ settings: { midFrom: 3.1, highFrom: 4, gapFlag: 0.6, provisional: false } }).expect(200); await ad.put(`${U}/settings/psysafe`).send({ settings: { midFrom: 9 } }).expect(400);
    assert.equal((await ad.get(`${U}/settings/psysafe`)).body.settings.midFrom, 3.1); await (await login(coach)).get(`${U}/settings/psysafe`).expect(403);
  });
});

describe('分組與名單', () => {
  test('固定分團隊：不能選層級；名單要有團隊，多的欄位不留', async () => {
    const { ad, body, create, db } = await setup(); await ad.post(U).send(body({ groupBy: 'level' })).expect(400); const s = await create(); assert.equal(s.groupBy, 'unit'); await ad.patch(`${U}/${s.id}`).send({ groupBy: 'level' }).expect(400);
    const bad = await ad.put(`${U}/${s.id}/roster`).send({ rows: [{ name: '甲', email: 'x@y.co' }] }).expect(400); assert.match(bad.body.errors[0].error, /團隊/);
    await ad.put(`${U}/${s.id}/roster`).send({ rows: A.map((r) => ({ ...r, team: '某課', level: '主任' })) }).expect(200); assert.ok(db.data.engagementInvitees.every((i) => i.dept === '甲隊' && !i.team && !i.level));
  });
  test('4 人的團隊不併入別隊、只計入全公司；相減推得出來時，別隊也跟著不顯示', async () => {
    const x = await setup(); const small = people(4, '丙隊'); const s = await x.create(); const links = await x.launch(s.id, [...A, ...B, ...small]); await x.fill(links, A, answers(4)); await x.fill(links, B, answers(4)); await x.fill(links, small, answers(1)); await x.close(s.id);
    const r = await x.report(s.id); const by = Object.fromEntries(r.units.map((u) => [u.name, u])); assert.equal(r.total.n, 16); assert.equal(by['丙隊'].visible, false); assert.equal(by['丙隊'].n, undefined); assert.equal(by['丙隊'].code, undefined); assert.deepEqual(r.units.filter((u) => u.code).map((u) => u.code), ['團隊 1']);
    const shown = r.units.filter((u) => u.visible && u.id !== 'root'); const rest = r.total.n - shown.reduce((a, u) => a + u.n, 0); assert.ok(rest === 0 || rest >= 5, `相減剩 ${rest} 人`);
  });
});

describe('團隊負責人：設定', () => {
  test('負責人不能同時在成員名單（兩個方向都擋）；團隊要存在；一隊一位、一人一隊', async () => {
    const { ad, create, setLeaders, lead, coach2, login } = await setup(); const s = await create(); await ad.put(`${U}/${s.id}/roster`).send({ rows: [...A, ...B] }).expect(200);
    assert.equal((await setLeaders(s.id, [{ team: '甲隊', email: A[0].email.toUpperCase() }]).expect(409)).body.code, 'LEADER_IN_ROSTER');
    await setLeaders(s.id, [{ team: '沒這隊', email: lead.email }]).expect(400); await setLeaders(s.id, [{ team: '甲隊', email: 'bad' }]).expect(400); await setLeaders(s.id, [{ team: '甲隊', email: 'a@b.co' }, { team: '甲隊', email: 'c@b.co' }]).expect(400); await setLeaders(s.id, [{ team: '甲隊', email: 'a@b.co' }, { team: '乙隊', email: 'A@b.co' }]).expect(400);
    await setLeaders(s.id).expect(200); assert.equal((await ad.put(`${U}/${s.id}/roster`).send({ rows: [...A, { name: '主管', email: lead.email, dept: '甲隊' }] }).expect(409)).body.code, 'LEADER_IN_ROSTER');
    await (await login(coach2)).put(`${U}/${s.id}/leaders`).send({ rows: [] }).expect(404);
  });
  test('改負責人算名單變動：版次加一、送審要重來；團隊從名單消失就不能發出；發出後不能改', async () => {
    const { ad, create, setLeaders, coach, login } = await setup(); const s = await create(); const co = await login(coach); await ad.put(`${U}/${s.id}/roster`).send({ rows: [...A, ...B] }).expect(200); await co.post(`${U}/${s.id}/launch`).send({}).expect(200);
    const d = (await setLeaders(s.id).expect(200)).body; assert.equal(d.survey.status, 'draft'); assert.equal(d.roster.rev, 2); assert.equal(d.leaders.length, 2);
    const gone = (await ad.put(`${U}/${s.id}/roster`).send({ rows: A }).expect(200)).body; assert.match(gone.survey.launchable, /乙隊/); assert.equal((await ad.post(`${U}/${s.id}/launch`).send({ rosterRev: gone.roster.rev }).expect(409)).body.code, 'LEADER_TEAM_MISSING');
    const back = (await ad.put(`${U}/${s.id}/roster`).send({ rows: [...A, ...B] }).expect(200)).body; await ad.post(`${U}/${s.id}/launch`).send({ rosterRev: back.roster.rev }).expect(200); await setLeaders(s.id).expect(409);
  });
  test('負責的教練不能同時是負責人（設定、改派教練都擋）', async () => {
    const { ad, create, setLeaders, coach, coach2 } = await setup(); const s = await create(); await ad.put(`${U}/${s.id}/roster`).send({ rows: A }).expect(200);
    assert.equal((await setLeaders(s.id, [{ team: '甲隊', email: coach.email }]).expect(409)).body.code, 'LEADER_IS_COACH');
    await setLeaders(s.id, [{ team: '甲隊', email: coach2.email }]).expect(200); assert.equal((await ad.patch(`${U}/${s.id}`).send({ coachId: coach2.id }).expect(409)).body.code, 'LEADER_IS_COACH');
  });
  test('其他種類的調查沒有負責人；通知信只寄一次、連到登入頁、不含團隊回覆狀況', async () => {
    process.env.ENGAGEMENT_ENABLED = 'true'; const x = await setup(); const e = (await x.ad.post(U).send({ ...x.body(), surveyType: 'engagement' }).expect(201)).body.survey; await x.setLeaders(e.id).expect(404);
    const s = await x.create(); await x.launch(s.id, [...A, ...B]); const mails = []; const survey = x.db.data.engagementSurveys.find((y) => y.id === s.id); const send = async (m) => { mails.push(m); return { ok: true }; };
    assert.equal((await notifyLeaders(x.db, survey, { send })).sent, 2); assert.equal((await notifyLeaders(x.db, survey, { send })).sent, 0); assert.deepEqual(mails.map((m) => m.to).sort(), [x.lead.email, x.lead2.email].sort()); assert.match(mails[0].text, /\/team-safety/); assert.ok(!/engage#/.test(mails[0].text));
  });
});

describe('團隊負責人：看得到什麼', () => {
  const run = async (x, { nA = 6, leader = answers(4), a = answers(3), b = answers(5) } = {}) => {
    const s = await x.create(); const links = await x.launch(s.id, [...A, ...B]); const le = await x.login(x.lead);
    if (leader) await le.put(`${L}/${s.id}/answers`).send({ answers: leader }).expect(200);
    await x.fill(links, A.slice(0, nA), a, { O1: '團隊原文祕密' }); await x.fill(links, B, b); return { s, le };
  };
  test('填答期間：只有題目與自己的作答，沒有回覆數、受邀數、任何分數', async () => {
    const x = await setup(); const { s, le } = await run(x); const { body } = await le.get(`${L}/${s.id}`).expect(200);
    assert.equal(body.status, 'open'); assert.equal(body.items.length, 24); assert.deepEqual(body.answers, answers(4)); assert.equal(body.result, undefined); assert.equal(body.open, undefined);
    assert.ok(!/answered|invited|"n":|乙隊|原文|bank/.test(JSON.stringify(body))); const mine = (await le.get(`${L}/mine`).expect(200)).body.surveys; assert.equal(mine.length, 1); assert.deepEqual(Object.keys(mine[0]).sort(), ['endDate', 'id', 'orgName', 'startDate', 'status', 'submitted', 'team', 'title']);
  });
  test('截止後：自己團隊各構面平均、自己的分數、落差；沒有逐題、人數、別隊、全公司、開放題', async () => {
    const x = await setup(); const { s, le } = await run(x); await x.close(s.id); const { result } = (await le.get(`${L}/${s.id}`).expect(200)).body;
    assert.equal(result.hidden, undefined); assert.deepEqual(result.axes.P1, { avg: 3, positive: 0, rating: 'mid', mine: 4, gap: 1, flagged: true }); assert.equal(result.index.avg, 3);
    const s1 = JSON.stringify((await le.get(`${L}/${s.id}`)).body); assert.ok(!/乙隊|原文|"n":|invited|total|units|comments/.test(s1)); assert.ok(!('itemScores' in result)); assert.ok(x.db.data.auditLog.some((e) => e.action === 'view_psysafe_team_result'));
  });
  test('團隊 4 人回覆時，負責人看不到任何分數', async () => {
    const x = await setup(); const { s, le } = await run(x, { nA: 4 }); await x.close(s.id); const { body } = await le.get(`${L}/${s.id}`).expect(200);
    assert.deepEqual(body.result, { hidden: true, min: 5 }); assert.ok(!/avg|positive|gap|index/.test(JSON.stringify(body)));
  });
  test('自己沒填：仍看得到團隊，沒有落差；截止後不能再填', async () => {
    const x = await setup(); const { s, le } = await run(x, { leader: null }); await x.close(s.id); const { result } = (await le.get(`${L}/${s.id}`)).body; assert.equal(result.axes.P1.avg, 3); assert.equal(result.axes.P1.gap, null); assert.equal(result.axes.P1.mine, null); await le.put(`${L}/${s.id}/answers`).send({ answers: answers() }).expect(409);
  });
  test('其他人一律 404：別隊負責人看到的是自己的團隊；成員、教練、管理員、沒驗證 Email 的同名帳號都 404；未登入 401', async () => {
    const x = await setup(); const { s } = await run(x); await x.close(s.id); const other = (await (await x.login(x.lead2)).get(`${L}/${s.id}`).expect(200)).body; assert.equal(other.team, '乙隊'); assert.ok(!JSON.stringify(other).includes('甲隊'));
    for (const u of [x.user, x.coach, x.coach2, x.admin]) { const ag = await x.login(u); await ag.get(`${L}/${s.id}`).expect(404); await ag.put(`${L}/${s.id}/answers`).send({ answers: answers() }).expect(404); assert.deepEqual((await ag.get(`${L}/mine`)).body.surveys, []); }
    delete x.lead.emailVerifiedAt; await (await x.login(x.lead)).get(`${L}/${s.id}`).expect(404); await request(x.app).get(`${L}/mine`).expect(401);
    const c2 = await x.login(x.lead2); await c2.get(`${U}/${s.id}`).expect(403); await c2.get(`${U}/${s.id}/report`).expect(403); await c2.get(`${U}/${s.id}/comments`).expect(403);
  });
  test('草稿階段看不到；作答要填完、值要對；截止前可以改', async () => {
    const x = await setup(); const s0 = await x.create({ title: '草稿' }); await x.ad.put(`${U}/${s0.id}/roster`).send({ rows: A }); await x.setLeaders(s0.id, [{ team: '甲隊', email: x.lead.email }]).expect(200); const le = await x.login(x.lead); await le.get(`${L}/${s0.id}`).expect(404); assert.deepEqual((await le.get(`${L}/mine`)).body.surveys, []);
    const s = await x.create(); await x.launch(s.id, [...A, ...B]); const bad = answers(); delete bad['P1-1']; await le.put(`${L}/${s.id}/answers`).send({ answers: bad }).expect(400); await le.put(`${L}/${s.id}/answers`).send({ answers: { ...answers(), 'P1-1': 6 } }).expect(400);
    await le.put(`${L}/${s.id}/answers`).send({ answers: { ...answers(2), x: 1 } }).expect(200); await le.put(`${L}/${s.id}/answers`).send({ answers: answers(5) }).expect(200); const row = x.db.data.psysafeLeaders.find((r) => r.surveyId === s.id && r.email === x.lead.email); assert.deepEqual(row.answers, answers(5));
  });
});

describe('教練報告', () => {
  test('反向題換算、整體指數、判讀、主管落差排序；看不到的團隊不給主管落差', async () => {
    const x = await setup(); const C = people(5, '丙隊'); const s = await x.create(); const links = await x.launch(s.id, [...A, ...B, ...C]); const l1 = await x.login(x.lead); const l2 = await x.login(x.lead2);
    await l1.put(`${L}/${s.id}/answers`).send({ answers: answers(4) }); await l2.put(`${L}/${s.id}/answers`).send({ answers: answers(5) });
    await x.fill(links, A, answers(4, { P6: 2 })); await x.fill(links, B, answers(3)); await x.fill(links, C, answers(4)); await x.close(s.id); const r = await x.report(s.id);
    const a = r.units.find((u) => u.name === '甲隊'); assert.equal(a.axes.P6.avg, 2); assert.equal(a.axes.P6.rating, 'low'); assert.equal(a.axes.P1.rating, 'high'); assert.equal(a.index.avg, 3.7); assert.equal(a.index.rating, 'mid'); assert.equal(r.surveyType, 'psysafe');
    assert.deepEqual(r.leaders.map((y) => y.team), ['乙隊', '甲隊']); assert.equal(r.leaders[0].gaps.P1, 2); assert.equal(r.leaders[1].maxGap, 2); assert.deepEqual(r.leaders[1].flagged, ['P6']); assert.equal(new Set(r.units.filter((u) => u.code).map((u) => u.code)).size, 3); assert.ok(!('code' in r.units[0]));
    assert.equal(r.settings.gapFlag, 0.5);
  });
  test('4 人回覆的團隊：主管落差只說人數不足', async () => {
    const x = await setup(); const s = await x.create(); const links = await x.launch(s.id, [...A, ...B]); await (await x.login(x.lead)).put(`${L}/${s.id}/answers`).send({ answers: answers(5) }); await x.fill(links, A.slice(0, 4), answers(1)); await x.fill(links, B, answers(4)); await x.close(s.id);
    const r = await x.report(s.id); assert.deepEqual(r.leaders.find((y) => y.team === '甲隊'), { team: '甲隊', answered: true, hidden: true });
  });
  test('開放題滿 5 則才給，負責人看不到', async () => {
    const x = await setup(); const s = await x.create(); const links = await x.launch(s.id, [...A, ...B]); await x.fill(links, A.slice(0, 5), answers(), { O1: '多一點提問' }); await x.fill(links, [A[5]], answers(), { O2: '流程' }); await x.close(s.id);
    const { questions } = (await x.ad.get(`${U}/${s.id}/comments`).expect(200)).body; assert.equal(questions[0].texts.length, 5); assert.equal(questions[1].hidden, true); assert.equal((await x.answer('x', answers(), {})).status, 404);
  });
  test('複測：只比兩次都 5 人以上的團隊；沿用上一場的團隊代號', async () => {
    const x = await setup(); const C = people(5, '丙隊'); const s = await x.create(); let links = await x.launch(s.id, [...A, ...B, ...C]); await x.fill(links, A, answers(3)); await x.fill(links, B.slice(0, 4), answers(3)); await x.fill(links, C, answers(3)); await x.close(s.id);
    const t = await x.create({ title: '第二次', previousId: s.id }); links = await x.launch(t.id, [...A, ...B, ...C]); for (const r of [A, B, C]) await x.fill(links, r, answers(4)); await x.close(t.id);
    const code = (r, n) => r.units.find((u) => u.name === n).code; assert.equal(code(await x.report(s.id), '甲隊'), '團隊 1'); const again = await x.report(t.id); assert.equal(code(again, '甲隊'), '團隊 1'); assert.deepEqual([code(again, '乙隊'), code(again, '丙隊')].sort(), ['團隊 2', '團隊 3']);
    assert.deepEqual(again.compare.units.map((u) => u.name), ['示範公司', '甲隊']); assert.equal(again.compare.units[0].index, 1); assert.equal(again.compare.units[1].axes.P1, 1);
  });
});

describe('成員填答頁與資料生命週期', () => {
  test('送出頁有三個靜態建議；說明負責人看得到什麼；文字題 100 字', async () => {
    const x = await setup(); const s = await x.create(); const links = await x.launch(s.id, [...A, ...B]); const form = (await request(x.app).post(`${U}/answer/open`).send({ code: links[A[0].email] }).expect(200)).body;
    assert.equal(form.surveyType, 'psysafe'); assert.equal(form.tips.length, 3); assert.equal(form.commentMax, 100); assert.match(form.leaderNote, /5 人/); assert.ok(!/lead-a|reverse/.test(JSON.stringify(form))); await x.answer(links[A[0].email], answers(), { O1: '字'.repeat(101) }).expect(400);
  });
  test('刪除帳號連同主管版作答搬走、可取消；本人可下載；刪場次一併清掉；滿 1 年清除', async () => {
    const x = await setup(); const s = await x.create(); await x.launch(s.id, [...A, ...B]); await (await x.login(x.lead)).put(`${L}/${s.id}/answers`).send({ answers: answers(4) }).expect(200); const mine = () => x.db.data.psysafeLeaders.filter((r) => r.email === x.lead.email).length;
    const out = exportUserData(x.db, x.lead); assert.deepEqual(out.psysafeLeadership[0].answers, answers(4)); assert.equal(out.psysafeLeadership[0].team, '甲隊');
    requestDeletion(x.db, x.lead); assert.equal(mine(), 0); cancelDeletion(x.db, x.lead); assert.equal(mine(), 1);
    await x.close(s.id); sweepEngagement(x.db, Date.now() + 31 * DAY); assert.equal(mine(), 1); sweepEngagement(x.db, Date.now() + 366 * DAY); assert.equal(mine(), 0);
    const t = await x.create({ title: '二' }); await x.ad.put(`${U}/${t.id}/roster`).send({ rows: A }); await x.setLeaders(t.id, [{ team: '甲隊', email: x.lead.email }]).expect(200); await x.ad.delete(`${U}/${t.id}`).expect(200); assert.equal(mine(), 0);
  });
});
