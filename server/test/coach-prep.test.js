import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { parsePrep, prepPayload, topicProblem } from '../src/lib/coachPrep.js';

const realFetch = globalThis.fetch;
let calls; let reply;
const GOOD = { focus: [{ dimension: '提示溝通', advice: '每週練一次' }, { dimension: '不存在', advice: 'x' }], grow: ['G', 'R', 'O', 'W'].map((step) => ({ step, minutes: 9, guide: `帶${step}` })), questions: ['你想達成什麼？', '現在卡在哪？'], avoid: ['不要說「你都不會」'] };
const ai = (j) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: typeof j === 'string' ? j : JSON.stringify(j) } }] }) });
beforeEach(() => {
  calls = []; reply = () => ai(GOOD);
  process.env.COACH_PREP_ENABLED = 'true'; process.env.OPENROUTER_API_KEY = randomUUID();
  globalThis.fetch = async (url, o) => { calls.push(JSON.parse(o.body)); return reply(calls.length); };
});
afterEach(() => { globalThis.fetch = realFetch; delete process.env.COACH_PREP_ENABLED; delete process.env.OPENROUTER_API_KEY; delete process.env.CHAT_DAILY_LIMIT; });

const dims = [{ id: 'communication', name: '提示溝通', score: 20, max: 40, rating: { label: '發展中' }, secretNote: 'SECRET' }, { id: 'succession-readiness', name: '接班', score: 1, max: 5 }];
async function setup() {
  const db = createDb(':memory:'); const pw = await hashPassword('abcdef12');
  const mk = (name, email, role = 'user') => ({ id: randomUUID(), name, email, role, passwordHash: pw, createdAt: new Date().toISOString(), profile: { company: 'X', title: 'Y' } });
  const coach = mk('教練', 'coach@b.co', 'coach'); const other = mk('別班教練', 'other@b.co', 'coach'); const admin = mk('管理', 'admin@b.co', 'admin'); const amy = mk('王小美', 'amy@b.co');
  db.data.users.push(coach, other, admin, amy);
  db.data.groups = [{ id: 'g1', name: '班', assessmentId: 'ai-competency', coachId: coach.id, memberIds: [amy.id] }];
  const sub = (id, over = {}) => ({ id, userId: amy.id, rateeId: amy.id, assessmentId: 'ai-competency', groupId: 'g1', raterType: 'self', result: { total: 20, dimensions: dims, level: { badge: '應用者' } }, answers: { A1: 'ANSWER' }, comments: [{ text: 'COMMENT' }], createdAt: new Date().toISOString(), ...over });
  db.data.submissions.push(sub('s1'), sub('peer', { userId: other.id, raterType: 'peer' }), sub('succ', { assessmentId: 'succession-intent' }), sub('elsewhere', { groupId: 'g9' }), sub('disc', { assessmentId: 'disc' }));
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const login = async (u) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }).expect(200); return ag; };
  return { db, coach, other, admin, amy, login };
}
const prep = (ag, body) => ag.post('/api/coach/groups/g1/prep').send({ submissionId: 's1', topic: '', ...body });

describe('教練備課助手', () => {
  test('開關關閉：404，不呼叫 AI；/features 顯示關閉', async () => {
    delete process.env.COACH_PREP_ENABLED;
    const { coach, login } = await setup(); const c = await login(coach);
    await prep(c).expect(404); assert.equal(calls.length, 0);
    assert.equal((await c.get('/api/features')).body.features.coachPrep, false);
  });

  test('權限：本班教練與管理員可以；別班教練、學員 403；他評、別班、接班準備度不行；封存 409', async () => {
    const { db, coach, other, admin, amy, login } = await setup();
    const c = await login(coach);
    await prep(c).expect(200); await prep(await login(admin)).expect(200);
    const n = calls.length;
    await prep(await login(other)).expect(403); await prep(await login(amy)).expect(403);
    await prep(c, { submissionId: 'peer' }).expect(404); await prep(c, { submissionId: 'elsewhere' }).expect(404); await prep(c, { submissionId: 'nope' }).expect(404);
    await prep(c, { submissionId: 'succ' }).expect(400);
    db.data.groups[0].archivedAt = new Date().toISOString();
    await prep(c).expect(409);
    assert.equal(calls.length, n);
  });

  test('送給 AI 的內容只有評量名稱、構面分數與等級、主題', async () => {
    const { coach, amy, login } = await setup();
    await prep(await login(coach), { topic: '每週報告' }).expect(200);
    const sent = JSON.stringify(calls[0]);
    assert.match(sent, /提示溝通 20\/40（發展中）/); assert.match(sent, /每週報告/);
    for (const x of [amy.name, amy.email, amy.id, 'SECRET', 'ANSWER', 'COMMENT', '接班', '教練@', 's1', '班級']) assert.ok(!sent.includes(x), x);
  });

  test('草稿：四段、最多 2 個且必須是真的構面、合計 15 分鐘；不存檔、稽核不記主題', async () => {
    const { db, coach, login } = await setup();
    const { draft } = (await prep(await login(coach), { topic: '機密主題' }).expect(200)).body;
    assert.deepEqual(draft.focus.map((f) => f.dimension), ['提示溝通']);
    assert.equal(draft.grow.reduce((n, g) => n + g.minutes, 0), 15);
    const dump = JSON.stringify(db.data);
    assert.ok(!dump.includes('機密主題') && !dump.includes('每週練一次')); assert.ok(dump.includes('coach_prep_generated'));
  });

  test('主題含姓名、Email、電話：400，不呼叫 AI', async () => {
    const { coach, login } = await setup(); const c = await login(coach);
    for (const topic of ['和王 小美談授權', 'a@b.co', '打0912-345-678', 'x'.repeat(101), 5]) await prep(c, { topic }).expect(400);
    assert.equal(calls.length, 0);
    assert.equal(topicProblem('Q1 2027 目標', ['王小美']), null);
  });

  test('學員或教練關閉 AI：不送出；學員關閉時教練看不出原因', async () => {
    const { db, coach, amy, login } = await setup(); const c = await login(coach);
    amy.preferences = { aiAssistant: false };
    const off = (await prep(c).expect(409)).body;
    assert.deepEqual(off, { code: 'PREP_UNAVAILABLE', error: '這位學員目前無法產生備課草稿，請改用上方的帶人指南。' });
    assert.equal(calls.length, 0);
    // 和「結果沒有構面分數」的回應完全一樣，教練無法從代碼、狀態或文字分辨原因。
    amy.preferences = {}; const own = db.data.submissions.find((x) => x.userId === amy.id && x.result?.dimensions); const keep = own.result.dimensions;
    own.result.dimensions = []; assert.deepEqual((await prep(c).expect(409)).body, off); own.result.dimensions = keep;
    amy.preferences = {}; coach.preferences = { aiAssistant: false };
    assert.equal((await prep(c).expect(403)).body.code, 'AI_ASSISTANT_OFF');
    assert.equal(calls.length, 0);
  });

  test('AI 失敗只回白話訊息；格式不合格重試一次', async () => {
    const { coach, login } = await setup(); const c = await login(coach);
    reply = () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'User not found.', code: 401 } }) });
    const r = await prep(c).expect(503); assert.ok(!/401|User|金鑰/.test(JSON.stringify(r.body)));
    calls = []; reply = (n) => ai(n === 1 ? '抱歉' : GOOD);
    await prep(c).expect(200); assert.equal(calls.length, 2);
    calls = []; reply = () => ai('不是 JSON');
    await prep(c).expect(503); assert.equal(calls.length, 2);
  });

  test('和小幫手共用每日上限', async () => {
    process.env.CHAT_DAILY_LIMIT = '1';
    const { coach, login } = await setup(); const c = await login(coach);
    await prep(c).expect(200);
    assert.equal((await prep(c).expect(429)).body.code, 'CHAT_DAILY_LIMIT');
    assert.equal((await c.post('/api/chat').send({ messages: [{ role: 'user', content: 'hi' }] })).status, 429);
  });

  test('沒產生草稿就不扣每日額度', async () => {
    process.env.CHAT_DAILY_LIMIT = '1'; const { coach, login } = await setup(); const c = await login(coach);
    reply = () => ai('不是 JSON'); await prep(c).expect(503); reply = () => ({ ok: false, status: 500, json: async () => ({}) }); await prep(c).expect(503);
    reply = () => ai(GOOD); await prep(c).expect(200); await prep(c).expect(429);
  });

  test('風格類評量：不附等級、寫成能力高低就不採用', async () => {
    const p = prepPayload({ assessmentId: 'disc', assessmentName: 'DISC', result: { dimensions: dims }, topic: '' });
    assert.equal(p.dimensions[0].level, undefined);
    const bad = { ...GOOD, focus: [{ dimension: '提示溝通', advice: '你的能力不足，需要補強' }] };
    assert.equal(parsePrep(JSON.stringify(bad), p), null);
    assert.ok(parsePrep(JSON.stringify(GOOD), p));
    assert.ok(parsePrep(JSON.stringify(bad), { ...p, style: false }));
    const { coach, login } = await setup(); reply = () => ai(bad);
    // disc 的作答掛在本班（groupId 相同）才查得到
    await prep(await login(coach), { submissionId: 'disc' }).expect(503);
  });

  test('備課內容可在建立會談時存成教練筆記；學員端看不到', async () => {
    const { coach, amy, login } = await setup(); const c = await login(coach);
    const body = { type: 'one-on-one', title: '一對一', sessionDate: new Date().toISOString(), participantIds: [amy.id] };
    const r = await c.post('/api/coach/groups/g1/sessions').send({ ...body, coachNotes: '備課筆記XYZ' }).expect(201);
    assert.equal(r.body.session.coachNotes, '備課筆記XYZ');
    await c.post('/api/coach/groups/g1/sessions').send({ ...body, coachNotes: 'x'.repeat(4001) }).expect(400);
    assert.ok(!JSON.stringify((await (await login(amy)).get('/api/reflections')).body).includes('XYZ'));
  });
});
