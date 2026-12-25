import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { storageGroups, maskTree, maskParts, buildReport, sendBatch, sendReminders, submitAnswer, IMPROVE_DELTA } from '../src/lib/engagement.js';
import { currentBank, ITEMS } from '../src/lib/engagementBank.js';
import { sweepStaleRecords } from '../src/lib/retention.js';
import { requestDeletion, cancelDeletion, purgeUser, exportUserData } from '../src/lib/accountDeletion.js';

const DAY = 86400000; const day = (n) => new Date(Date.now() + 8 * 3600000 + n * DAY).toISOString().slice(0, 10);
beforeEach(() => { process.env.ENGAGEMENT_ENABLED = 'true'; }); afterEach(() => { delete process.env.ENGAGEMENT_ENABLED; });
const U = '/api/engagement';
const people = (n, dept, team = '', level = '同仁', tag = dept + team) => Array.from({ length: n }, (_, i) => ({ name: `${tag}員工${i}`, email: `${encodeURIComponent(tag).replace(/%/g, '').toLowerCase()}${i}@corp.example`, dept, team, level }));
const answers = (v) => Object.fromEntries(ITEMS.map((q) => [q.id, typeof v === 'function' ? v(q) : v]));

async function setup() {
  const db = createDb(':memory:'); const pw = await hashPassword('abcdef12');
  const mk = (name, email, role = 'user') => { const u = { id: randomUUID(), name, email, role, emailVerifiedAt: '2026-01-01T00:00:00Z', passwordHash: pw, createdAt: new Date().toISOString(), profile: { company: 'X', title: 'Y' } }; db.data.users.push(u); return u; };
  const admin = mk('管', 'admin@b.co', 'admin'); const coach = mk('教', 'coach@b.co', 'coach'); const coach2 = mk('別教', 'coach2@b.co', 'coach'); const user = mk('員', 'user@b.co');
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const login = async (u) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }).expect(200); return ag; };
  const ad = await login(admin);
  const create = async (o = {}) => (await ad.post(U).send({ orgName: '示範公司', title: '第一次', startDate: day(0), endDate: day(14), coachId: coach.id, ...o }).expect(201)).body.survey;
  const approve = () => ad.post(`${U}/bank/approve`).send({ version: currentBank().version }).expect(200);
  /** 發出並取得每位受邀者的連結（攔截寄信）。 */
  const launch = async (id, rows) => {
    await ad.put(`${U}/${id}/roster`).send({ rows }).expect(200); await ad.post(`${U}/${id}/launch`).send({ rosterRev: 1 }).expect(200);
    const links = new Map(); const s = db.data.engagementSurveys.find((x) => x.id === id);
    while ((await sendBatch(db, s, { send: async (m) => { links.set(m.to, m.text.match(/\/engage#(\S+)/)[1]); return { ok: true }; } })).remaining);
    return links;
  };
  const answer = (code, v = 4, comments = {}) => request(app).post(`${U}/answer`).send({ code, answers: answers(v), comments });
  return { db, app, admin, coach, coach2, user, login, ad, create, approve, launch, answer };
}

describe('門檻與互補遮蔽（純函式）', () => {
  const tree = (n, children = {}, direct = 0) => ({ n, direct, children });
  const vis = (node, name = 'root', out = new Set()) => { if (node.visible) out.add(name); for (const [k, c] of Object.entries(node.children)) vis(c, k, out); return out; };
  const sum = (direct, kids) => tree(direct + Object.values(kids).reduce((a, k) => a + k.n, 0), kids, direct);
  test('4 人不顯示、5 人顯示', () => { assert.deepEqual([...vis(maskTree(tree(4, {}, 4)))], []); assert.deepEqual([...vis(maskTree(tree(5, {}, 5)))], ['root']); });
  test('減法反推：20 人公司、16 人單位可見會露出剩下 4 人，所以兩個都遮', () => { assert.deepEqual([...vis(maskTree(sum(0, { A: tree(16, {}, 16), B: tree(4, {}, 4) })))], ['root']); });
  test('遮一個不夠就再遮最小的；兩個小單位合計滿 5 人就不用', () => {
    assert.deepEqual([...vis(maskTree(sum(0, { A: tree(10, {}, 10), B: tree(7, {}, 7), C: tree(3, {}, 3) })))].sort(), ['A', 'root']);
    assert.deepEqual([...vis(maskTree(sum(0, { A: tree(10, {}, 10), B: tree(3, {}, 3), C: tree(3, {}, 3) })))].sort(), ['A', 'root']);
    assert.deepEqual([...vis(maskTree(sum(2, { A: tree(10, {}, 10), B: tree(6, {}, 6) })))].sort(), ['A', 'root'], '直屬 2 人也不能被減出來');
  });
  test('任何一種結構：看得到的數字互減，永遠不會得到 1–4 人；被遮的單位，下層也看不到', () => {
    let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (let t = 0; t < 500; t += 1) {
      const kids = Object.fromEntries(Array.from({ length: 1 + rnd(5) }, (_, i) => [`d${i}`, sum(rnd(8), Object.fromEntries(Array.from({ length: rnd(4) }, (_x, j) => [`d${i}t${j}`, tree(rnd(9), {}, 0)])))]));
      const walk = (node, parentVisible) => { if (node.visible) { assert.ok(parentVisible && node.n >= 5); const rest = node.n - Object.values(node.children).filter((c) => c.visible).reduce((a, c) => a + c.n, 0); assert.ok(rest === 0 || rest >= 5, JSON.stringify(node)); } for (const c of Object.values(node.children)) walk(c, Boolean(node.visible)); };
      walk(maskTree(sum(rnd(8), kids)), true);
    }
  });
  test('層級同一套規則', () => { assert.deepEqual([...maskParts({ a: 10, b: 6, c: 3 })], ['a']); assert.deepEqual([...maskParts({ a: 10, b: 0 })], ['a']); assert.deepEqual([...maskParts({ a: 2, b: 2 })], []); });
  test('儲存分組：每一組受邀都滿 5 人', () => {
    const rows = [...people(1, '', '', '總經理', 'gm'), ...people(1, '營運', '', '主管', 'om'), ...people(8, '營運', '一課'), ...people(3, '營運', '二課'), ...people(6, '業務', '', '同仁')];
    const g = storageGroups(rows); assert.ok(g.units.every((x) => x.invited >= 5) && g.levels.every((x) => x.invited >= 5));
    assert.equal(g.units.reduce((a, x) => a + x.invited, 0), 19); assert.equal(g.levels.reduce((a, x) => a + x.invited, 0), 19); assert.equal(g.unitOf.length, 19);
  });
});

describe('題庫', () => {
  test('24 題、兩軸各 12、2 題開放題；題目不重複', () => { const b = currentBank(); assert.equal(b.items.length, 24); assert.equal(b.items.filter((i) => i.axis === 'support').length, 12); assert.equal(b.open.length, 2); assert.equal(new Set(b.items.map((i) => i.text)).size, 24); });
});

describe('匿名施測', () => {
  test('沒核可題庫不能發出；受邀不足 5 人不能開始；教練不能核可', async () => {
    const { ad, coach, login, create, approve } = await setup(); const s = await create(); const c = await login(coach);
    await ad.put(`${U}/${s.id}/roster`).send({ rows: people(6, '營運') }).expect(200); assert.equal((await ad.post(`${U}/${s.id}/launch`).expect(409)).body.code, 'BANK_NOT_APPROVED');
    await c.post(`${U}/bank/approve`).send({ version: currentBank().version }).expect(403); await ad.post(`${U}/bank/approve`).send({ version: 'old' }).expect(409); await approve();
    await ad.put(`${U}/${s.id}/roster`).send({ rows: people(4, '營運') }).expect(200); assert.equal((await ad.post(`${U}/${s.id}/launch`).expect(409)).body.code, 'TOO_FEW');
  });

  test('資料庫查不到誰填了什麼：答案、連結、名單之間沒有任何共同值；不存時間、IP、代碼、單位×層級', async () => {
    const { db, create, approve, launch, answer } = await setup(); await approve(); const s = await create();
    const links = await launch(s.id, [...people(6, '營運', '', '同仁'), ...people(1, '營運', '', '主管', 'mgr'), ...people(5, '業務', '', '主管')]); assert.equal(links.size, 12);
    const [who, code] = [...links][0]; const before = JSON.stringify(db.data.engagementInvitees); const audits = db.data.auditLog.length;
    await answer(code, 2, { O1: 'COMMENT-X' }).expect(200);
    assert.equal(JSON.stringify(db.data.engagementInvitees), before, '名單不記誰填了'); assert.equal(db.data.auditLog.length, audits, '作答不寫稽核');
    const all = JSON.stringify([db.data.engagementTokens, db.data.engagementTallies, db.data.engagementComments]);
    assert.ok(!all.includes(code) && !all.includes(who) && !/127\.0\.0\.1|\d{4}-\d{2}-\d{2}T|usedAt|createdAt/.test(all));
    for (const t of db.data.engagementTokens) assert.deepEqual(Object.keys(t).sort(), ['id', 'surveyId', 'used']);
    for (const c of db.data.engagementComments) assert.deepEqual(Object.keys(c).sort(), ['id', 'questionId', 'surveyId', 'text']);
    for (const t of db.data.engagementTallies) assert.deepEqual(Object.keys(t).sort(), ['counts', 'groupId', 'id', 'kind', 'n', 'surveyId']);
    const ids = new Set(db.data.engagementInvitees.map((i) => i.id)); for (const id of ids) assert.ok(!all.includes(id));
  });

  test('連結只能用一次；亂填、過期、偽造不行；登入者的 cookie 不影響', async () => {
    const { db, app, user, login, create, approve, launch, answer } = await setup(); await approve(); const s = await create(); const [code, code2] = [...(await launch(s.id, people(6, '營運'))).values()];
    assert.equal((await request(app).post(`${U}/answer/open`).send({ code }).expect(200)).body.items.length, 24);
    await request(app).post(`${U}/answer`).send({ code, answers: { E1: 5 } }).expect(400); await request(app).post(`${U}/answer`).send({ code, answers: answers(6) }).expect(400);
    await answer(code).expect(200); assert.equal((await answer(code).expect(410)).body.code, 'LINK_USED'); assert.equal((await request(app).post(`${U}/answer/open`).send({ code }).expect(410)).body.code, 'LINK_USED');
    await answer(code2.replace(/\.\d+\.(\d+)$/, '.7.$1')).expect(404); await answer('x').expect(404); await request(app).post(`${U}/answer`).send({ code: { a: 1 } }).expect(404);
    await (await login(user)).post(`${U}/answer`).send({ code: code2, answers: answers(3) }).expect(200); assert.ok(!JSON.stringify([db.data.engagementTallies, db.data.engagementTokens]).includes(user.id));
    const code3 = [...(await launch((await create({ title: '二' })).id, people(6, '營運'))).values()][0]; db.data.engagementSurveys[1].endDate = day(-1); assert.equal((await answer(code3).expect(410)).body.code, 'SURVEY_CLOSED');
  });

  test('寄信失敗會留到下次重寄，不留下無主的連結', async () => {
    const { db, ad, create, approve } = await setup(); await approve(); const s = await create(); await ad.put(`${U}/${s.id}/roster`).send({ rows: people(6, '營運') }); await ad.post(`${U}/${s.id}/launch`).send({ rosterRev: 1 }).expect(200);
    const sv = db.data.engagementSurveys[0]; let r = await sendBatch(db, sv, { send: async () => ({ ok: false }) }); assert.deepEqual([r.sent, r.failed, r.remaining, db.data.engagementTokens.length], [0, 6, 6, 0]);
    r = await sendBatch(db, sv, { send: async () => ({ ok: true }) }); assert.deepEqual([r.sent, r.remaining, db.data.engagementTokens.length], [6, 0, 6]);
  });

  test('全體提醒（D-21）：每個收到邀請信的人一封、只有一次；沒有連結、不看誰填了；沒收到邀請或沒有 Email 的人不寄', async () => {
    const x = await setup(); await x.approve(); const s = await x.create(); const rows = [...people(6, '營運'), { ...people(1, '營運', '', '同仁', 'np')[0], email: '' }];
    const links = await x.launch(s.id, rows); const sv = x.db.data.engagementSurveys[0]; const [[who, code]] = links; await x.answer(code).expect(200);
    const late = x.db.data.engagementInvitees.find((i) => i.email && i.email !== who); late.sent = false;
    assert.deepEqual((await x.ad.get(`${U}/${s.id}`)).body.sending.toRemind, 5);
    const before = JSON.stringify([x.db.data.engagementTokens, x.db.data.engagementTallies]); const mails = []; let fail = 1;
    const send = async (m) => { if (fail) { fail -= 1; return { ok: false }; } mails.push(m); return { ok: true }; };
    assert.deepEqual(await sendReminders(x.db, sv, { send }), { sent: 4, failed: 1, remaining: 1 });
    assert.deepEqual(await sendReminders(x.db, sv, { send }), { sent: 1, failed: 0, remaining: 0 });
    assert.deepEqual(await sendReminders(x.db, sv, { send }), { sent: 0, failed: 0, remaining: 0 });
    const to = mails.map((m) => m.to); assert.equal(new Set(to).size, 5); assert.ok(to.includes(who), '已經填過的人也會收到'); assert.ok(!to.includes(late.email));
    for (const m of mails) { assert.ok(!/https?:|\/engage/.test(m.text)); assert.match(m.text, /每一位受邀的人都會收到/); assert.ok(m.text.includes(s.endDate)); }
    assert.equal(JSON.stringify([x.db.data.engagementTokens, x.db.data.engagementTallies]), before, '連結與答案不變');
  });
  test('全體提醒的權限與時機：填答中才能寄；別的教練 404；留稽核、不含對象', async () => {
    const x = await setup(); await x.approve(); const s = await x.create({ startDate: day(1) }); await x.launch(s.id, people(6, '營運'));
    assert.equal((await x.ad.post(`${U}/${s.id}/remind`).expect(409)).body.code, 'NOT_OPEN');
    x.db.data.engagementSurveys[0].startDate = day(0); await (await x.login(x.coach2)).post(`${U}/${s.id}/remind`).expect(404);
    assert.equal((await x.ad.post(`${U}/${s.id}/remind`).expect(503)).body.code, 'MAIL_NOT_CONFIGURED');
    process.env.SMTP_HOST = '127.0.0.1'; process.env.SMTP_PORT = '1'; process.env.SMTP_USER = 'u'; process.env.SMTP_PASS = 'p';
    try {
      const r = await (await x.login(x.coach)).post(`${U}/${s.id}/remind`).expect(200); assert.equal(r.body.failed, 6); assert.equal(r.body.detail.sending.toRemind, 6);
      const log = x.db.data.auditLog.find((l) => l.action === 'send_engagement_reminder'); assert.ok(log && !JSON.stringify(log).includes('corp.example'));
      for (const i of x.db.data.engagementInvitees) i.reminded = true; assert.equal((await x.ad.post(`${U}/${s.id}/remind`).expect(409)).body.code, 'NONE_LEFT');
    } finally { for (const k of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS']) delete process.env[k]; }
    await x.ad.post(`${U}/${s.id}/close`).expect(200); await x.ad.post(`${U}/${s.id}/remind`).expect(409);
  });
  test('改善門檻隨資料一起給前端（D-22）', async () => { const x = await setup(); const s = await x.create(); assert.equal((await x.ad.get(`${U}/${s.id}`)).body.improveDelta, IMPROVE_DELTA); });

  test('沒有 Email 的人：匿名連結只給一次，不對應姓名', async () => {
    const { ad, create, approve } = await setup(); await approve(); const s = await create(); await ad.put(`${U}/${s.id}/roster`).send({ rows: people(6, '廠務').map((p) => ({ ...p, email: '' })) }).expect(200); await ad.post(`${U}/${s.id}/launch`).send({ rosterRev: 1 }).expect(200);
    const r = await ad.post(`${U}/${s.id}/paper-links`).expect(200); assert.equal(r.body.links.length, 6); assert.ok(!JSON.stringify(r.body).includes('員工')); await ad.post(`${U}/${s.id}/paper-links`).expect(409);
  });
});

describe('報表', () => {
  test('截止前沒有結果；4 人不顯示、5 人顯示；互補遮蔽；回收率', async () => {
    const { ad, create, approve, launch, answer } = await setup(); await approve(); const s = await create();
    const links = [...(await launch(s.id, [...people(8, '營運'), ...people(8, '業務')])).entries()]; const of = (t) => links.filter(([e]) => e.startsWith(encodeURIComponent(t).replace(/%/g, '').toLowerCase())).map(([, c]) => c);
    for (const c of of('營運').slice(0, 6)) await answer(c, 4).expect(200); for (const c of of('業務').slice(0, 4)) await answer(c, 1, { O1: `意見${c.slice(0, 5)}` }).expect(200);
    assert.equal((await ad.get(`${U}/${s.id}/report`).expect(409)).body.code, 'NOT_CLOSED'); await ad.post(`${U}/${s.id}/close`).expect(200); await answer(of('業務')[5]).expect(410);
    let r = (await ad.get(`${U}/${s.id}/report`).expect(200)).body.report; const unit = (n) => r.units.find((u) => u.name === n);
    assert.equal(r.total.n, 10); assert.equal(r.total.items[0].avg, 2.8); assert.equal(r.total.items[0].positive, 60); assert.equal(r.total.axes.engage.avg, 2.8);
    for (const n of ['營運', '業務']) { assert.equal(unit(n).visible, false); assert.ok(!('items' in unit(n)) && !('n' in unit(n))); }
    assert.equal((await ad.get(`${U}/${s.id}/comments`).expect(200)).body.questions[0].hidden, true, '4 則不顯示');
  });
  test('5 人以上的單位看得到；開放題給管理員與負責的教練，別的教練與一般使用者不行', async () => {
    const { ad, coach, coach2, user, login, create, approve, launch, answer } = await setup(); await approve(); const s = await create(); const c = await login(coach);
    for (const code of (await launch(s.id, [...people(5, '營運'), ...people(5, '業務')])).values()) await answer(code, 5, { O1: `T${Math.random()}` }).expect(200);
    await c.post(`${U}/${s.id}/close`).expect(200); const r = (await c.get(`${U}/${s.id}/report`).expect(200)).body.report; assert.deepEqual(r.units.filter((u) => u.depth === 1).map((u) => [u.visible, u.n, u.invited]), [[true, 5, 5], [true, 5, 5]]);
    assert.equal((await c.get(`${U}/${s.id}/comments`).expect(200)).body.questions[0].texts.length, 10); await (await login(coach2)).get(`${U}/${s.id}/comments`).expect(404); await (await login(user)).get(`${U}/${s.id}/comments`).expect(403); assert.equal((await ad.get(`${U}/${s.id}/comments`).expect(200)).body.questions[0].texts.length, 10);
  });
});

describe('權限與開關', () => {
  test('別的教練、一般使用者 404；未登入 401；教練不能建立、刪除、改指派；開關關閉全部 404', async () => {
    const { app, ad, coach, coach2, user, login, create, launch, approve, answer } = await setup(); await approve(); const s = await create(); const [code] = [...(await launch(s.id, people(6, '營運'))).values()];
    const c = await login(coach); const others = [await login(coach2), await login(user)];
    const calls = [['get', ''], ['patch', ''], ['put', '/roster'], ['post', '/launch'], ['post', '/return'], ['post', '/send'], ['post', '/paper-links'], ['post', '/close'], ['get', '/report'], ['get', '/comments'], ['get', '/invitees/x/export'], ['delete', '/invitees/x'], ['post', '/notes'], ['post', '/actions'], ['delete', '']];
    for (const o of others) { for (const [m, p] of calls) assert.ok([403, 404].includes((await o[m](`${U}/${s.id}${p}`).send({})).status), `${m} ${p}`); }
    assert.deepEqual((await others[0].get(U).expect(200)).body.surveys, []); await others[1].get(U).expect(403); await request(app).get(U).expect(401);
    assert.equal((await c.get(U).expect(200)).body.surveys.length, 1); await c.delete(`${U}/${s.id}`).expect(403);
    await c.patch(`${U}/${s.id}`).send({ coachId: coach2.id }).expect(403);
    delete process.env.ENGAGEMENT_ENABLED; await ad.get(U).expect(404); await answer(code).expect(404); await request(app).post(`${U}/answer/open`).send({ code }).expect(404);
  });
  test('教練可以自己建立：只能由自己負責，不能指派別人、不能接別人的場次；一般使用者不行', async () => {
    const { db, coach, coach2, user, login, create, approve, launch } = await setup(); await approve(); const other = await create({ coachId: coach2.id }); await launch(other.id, people(6, '營運'));
    const c = await login(coach); const body = { orgName: '示範公司', title: '教練場', startDate: day(0), endDate: day(7) };
    const s = (await c.post(U).send({ ...body, coachId: coach2.id }).expect(201)).body.survey; assert.equal(s.coachId, coach.id); await c.put(`${U}/${s.id}/roster`).send({ rows: people(6, '業務') }).expect(200); assert.equal((await c.post(`${U}/${s.id}/launch`).expect(200)).body.survey.status, 'pending');
    await c.post(U).send({ ...body, previousId: other.id }).expect(400); await (await login(user)).post(U).send(body).expect(403); await (await login(coach2)).get(`${U}/${s.id}`).expect(404);
    await c.get(`${U}/${s.id}/comments`).expect(409); assert.ok(!('coaches' in (await c.get(U)).body)); assert.equal(db.data.engagementSurveys.length, 2);
  });
  test('發出後名單鎖定；整場可刪除且不留任何資料', async () => {
    const { db, ad, create, approve, launch, answer } = await setup(); await approve(); const s = await create(); const [code] = [...(await launch(s.id, people(6, '營運'))).values()]; await answer(code, 3, { O1: 'x' });
    await ad.put(`${U}/${s.id}/roster`).send({ rows: people(9, '營運') }).expect(409); await ad.post(`${U}/${s.id}/launch`).expect(409); await ad.delete(`${U}/${s.id}`).expect(200);
    for (const k of ['engagementSurveys', 'engagementInvitees', 'engagementTokens', 'engagementTallies', 'engagementComments', 'engagementNotes', 'engagementActions']) assert.equal((db.data[k] ?? []).length, 0, k);
  });
  test('名單錯誤逐列說明', async () => {
    const { ad, create } = await setup(); const s = await create(); const r = await ad.put(`${U}/${s.id}/roster`).send({ rows: [...people(5, '營運'), { name: '甲', email: 'bad', dept: 'A' }, people(1, '營運')[0], { name: '', email: '' }] }).expect(400);
    assert.deepEqual(r.body.errors.map((e) => e.line), [6, 7, 8]);
  });
});

describe('資料期限與個資請求', () => {
  test('截止 30 天清名單與連結；1 年清作答；草稿 90 天清名單', async () => {
    const { db, ad, create, approve, launch, answer } = await setup(); await approve(); const s = await create(); for (const c of (await launch(s.id, people(6, '營運'))).values()) await answer(c, 3, { O1: 'x' });
    const d = await create({ title: '草稿' }); await ad.put(`${U}/${d.id}/roster`).send({ rows: people(6, '業務') }); const t = Date.now(); const count = () => [db.data.engagementInvitees.length, db.data.engagementTokens.length, db.data.engagementTallies.length > 0, db.data.engagementComments.length];
    sweepStaleRecords(db, { now: t + 43 * DAY }); assert.deepEqual(count(), [12, 6, true, 6]); sweepStaleRecords(db, { now: t + 46 * DAY }); assert.deepEqual(count(), [6, 0, true, 6]);
    sweepStaleRecords(db, { now: t + 92 * DAY }); assert.equal(count()[0], 0); sweepStaleRecords(db, { now: t + 381 * DAY }); assert.deepEqual(count(), [0, 0, false, 0]); assert.equal(db.data.engagementSurveys.length, 2);
    assert.equal((await ad.get(`${U}/${s.id}/report`).expect(410)).body.code, 'EXPIRED');
  });
  test('單一受邀者可下載與刪除；平台帳號刪除、取消、下載涵蓋同一個 Email', async () => {
    const { db, ad, user, create } = await setup(); const s = await create(); await ad.put(`${U}/${s.id}/roster`).send({ rows: [...people(5, '營運'), { name: '員', email: user.email.toUpperCase(), dept: '營運', level: '同仁' }] }).expect(200);
    const i = db.data.engagementInvitees[0]; assert.equal((await ad.get(`${U}/${s.id}/invitees/${i.id}/export`).expect(200)).body.invitee.email, i.email); await ad.delete(`${U}/${s.id}/invitees/${i.id}`).expect(200); assert.equal(db.data.engagementInvitees.length, 5);
    assert.equal(exportUserData(db, user).engagementInvitations.length, 1); requestDeletion(db, user); assert.equal(db.data.engagementInvitees.length, 4); cancelDeletion(db, user); assert.equal(db.data.engagementInvitees.length, 5); purgeUser(db, user); assert.equal(db.data.engagementInvitees.length, 4);
  });
});

describe('截止收斂與自審', () => {
  test('截止後資料庫沒有少於 5 人的次數；名為「其他」的層級不會被混進遮蔽的人；總數不變', async () => {
    for (const [groupBy, want] of [['unit', '廠務'], ['level', '同仁']]) {
      const x = await setup(); await x.approve(); const s = await x.create({ groupBy });
      const links = [...(await x.launch(s.id, [...people(8, '營運', '', '其他'), ...people(8, '業務', '', '主管'), ...people(12, '廠務', '', '同仁')]))]; const count = {};
      for (const [mail, c] of links) { const d = x.db.data.engagementInvitees.find((i) => i.email === mail).dept; count[d] = (count[d] ?? 0) + 1; if (count[d] <= { 營運: 6, 業務: 3, 廠務: 12 }[d]) await x.answer(c, d === '業務' ? 1 : 4, { O2: d === '業務' ? 'few' : '' }).expect(200); }
      const r = (await x.ad.post(`${U}/${s.id}/close`).expect(200)) && (await x.ad.get(`${U}/${s.id}/report`).expect(200)).body.report;
      assert.ok(x.db.data.engagementTallies.every((t) => t.n >= 5)); assert.equal(x.db.data.engagementComments.length, 0); assert.equal(r.total.n, 21);
      assert.deepEqual(r.units.filter((u) => u.visible && u.depth).map((u) => u.name), [want]); assert.ok(!JSON.stringify(r).includes('__rest__'));
    }
  });
  test('場次刪除後才搬回來的邀請，定期清理會清掉', async () => {
    const x = await setup(); const s = await x.create(); await x.ad.put(`${U}/${s.id}/roster`).send({ rows: [...people(5, '營運'), { name: '員', email: x.user.email }] }).expect(200);
    requestDeletion(x.db, x.user); await x.ad.delete(`${U}/${s.id}`).expect(200); cancelDeletion(x.db, x.user); assert.equal(x.db.data.engagementInvitees.length, 1); sweepStaleRecords(x.db); assert.equal(x.db.data.engagementInvitees.length, 0);
  });
});

describe('S6b 焦點團體、行動方案、複測', () => {
  const run = async (x, v, o = {}, counts = [6, 6]) => { const s = await x.create(o); const links = [...(await x.launch(s.id, [...people(8, '營運'), ...people(8, '業務')]))]; const key = (t) => encodeURIComponent(t).replace(/%/g, '').toLowerCase();
    for (const [i, t] of ['營運', '業務'].entries()) for (const [, c] of links.filter(([e]) => e.startsWith(key(t))).slice(0, counts[i])) await x.answer(c, v[i]).expect(200); await x.ad.post(`${U}/${s.id}/close`).expect(200); return s; };
  test('紀錄與行動方案的新增、修改、刪除與驗證', async () => {
    const x = await setup(); await x.approve(); const s = await run(x, [3, 3]); const c = await x.login(x.coach); const N = `${U}/${s.id}`;
    let r = await c.post(`${N}/notes`).send({ unitId: '營運', date: day(0), text: '主題：排程' }).expect(201); await c.post(`${N}/notes`).send({ unitId: '沒有', text: 'x' }).expect(400); assert.equal(r.body.notes.length, 1);
    await c.post(`${N}/actions`).send({ unitId: '營運', target: 'zz', action: 'x', ownerRole: '廠長', dueDate: day(30) }).expect(400);
    r = await c.post(`${N}/actions`).send({ unitId: '營運', target: 'support', action: '每週一公布優先順序', ownerRole: '營運主管', dueDate: day(30) }).expect(201); const a = r.body.actions[0]; assert.equal(a.status, 'todo');
    r = await c.patch(`${N}/actions/${a.id}`).send({ status: 'done' }).expect(200); assert.equal(r.body.actions[0].status, 'done'); await c.patch(`${N}/actions/${a.id}`).send({ status: 'zz' }).expect(400);
    await c.delete(`${N}/notes/${(await c.get(N)).body.notes[0].id}`).expect(200); await c.delete(`${N}/actions/${a.id}`).expect(200); const d = (await c.get(N)).body; assert.deepEqual([d.notes, d.actions], [[], []]);
  });
  test('複測：沿用題目、標出是否改善；任一次少於 5 人不比較；版本不同不比較', async () => {
    const x = await setup(); await x.approve(); const s = await run(x, [3, 3]); const act = (unitId, target) => x.ad.post(`${U}/${s.id}/actions`).send({ unitId, target, action: 'x', ownerRole: '主管', dueDate: day(30) }).expect(201);
    await act('營運', 'support'); await act('業務', 'S1'); await act('root', 'engage');
    const s2 = await run(x, [(q) => (q.axis === 'support' ? 4 : 3), 2], { title: '複測', previousId: s.id }); assert.equal(x.db.data.engagementSurveys[1].bank.version, x.db.data.engagementSurveys[0].bank.version);
    const outcome = async () => (await x.ad.get(`${U}/${s.id}`).expect(200)).body.actions.map((a) => a.outcome.result); assert.deepEqual(await outcome(), ['better', 'worse', 'worse']);
    const cmp = (await x.ad.get(`${U}/${s2.id}/report`).expect(200)).body.report.compare; assert.equal(cmp.units.find((u) => u.id === '營運').axes.support, 1); assert.equal(cmp.previousTitle, '第一次');
    x.db.data.engagementSurveys[1].bank.version = 'other'; assert.deepEqual(await outcome(), [null, null, null]); assert.equal((await x.ad.get(`${U}/${s2.id}/report`)).body.report.compare.reason, 'VERSION');
    x.db.data.engagementSurveys.splice(1, 1); await run(x, [4, 4], { title: '複測二', previousId: s.id }, [6, 4]); assert.deepEqual(await outcome(), [null, null, 'better'], '業務 4 人、營運被互補遮蔽，都不比較');
  });
  test('報表函式不回傳被遮單位的任何數字', async () => {
    const x = await setup(); await x.approve(); const s = await run(x, [3, 5], {}, [6, 4]); const r = JSON.stringify(buildReport(x.db, x.db.data.engagementSurveys.find((q) => q.id === s.id)).units.filter((u) => !u.visible)); assert.ok(!/"n"|avg|positive/.test(r)); assert.equal(typeof submitAnswer, 'function');
  });
});

describe('F1 單位與層級只能擇一（相減反推）', () => {
  // 營運部 5 位專員＋1 位主管；專員只在營運部，主管層級還有別部門的人。
  const roster = [...people(5, '營運', '', '專員', 'spec'), ...people(1, '營運', '', '主管', 'boss'), ...people(6, '業務', '', '主管', 'sales')];
  const run = async (o) => { const x = await setup(); await x.approve(); const s = await x.create(o); for (const [mail, c] of await x.launch(s.id, roster)) await x.answer(c, mail.startsWith('boss') ? 1 : 5).expect(200); await x.ad.post(`${U}/${s.id}/close`).expect(200); return { ...x, s, r: (await x.ad.get(`${U}/${s.id}/report`).expect(200)).body.report }; };
  test('分單位：報表、資料庫都沒有層級', async () => {
    const { db, s, r } = await run({ groupBy: 'unit' }); assert.equal(s.groupBy, 'unit'); assert.equal(r.groupBy, 'unit');
    assert.deepEqual(r.units.map((u) => [u.name, u.n]), [['示範公司', 12], ['營運', 6], ['業務', 6]]); assert.ok(!('levels' in r)); assert.ok(!/專員|主管/.test(JSON.stringify(r.units)));
    assert.ok(!/專員|主管/.test(JSON.stringify([db.data.engagementTallies, db.data.engagementSurveys.map((q) => q.groups)]))); assert.ok(db.data.engagementTallies.every((t) => t.kind === 'unit'));
  });
  test('分層級：報表、資料庫都沒有單位', async () => {
    const { db, r } = await run({ groupBy: 'level' }); assert.deepEqual(r.units.map((u) => [u.name, u.n]).sort(), [['主管', 7], ['專員', 5], ['示範公司', 12]].sort());
    assert.ok(!/營運|業務/.test(JSON.stringify([r.units, db.data.engagementTallies, db.data.engagementSurveys.map((q) => q.groups)])));
  });
  test('任何兩個看得到的組互減，不會剩 1–4 人', async () => {
    for (const groupBy of ['unit', 'level']) { const { r } = await run({ groupBy }); const v = r.units.filter((u) => u.visible); for (const a of v) for (const b of v) { const nested = b.parentId === a.id; if (nested) assert.ok(a.n - b.n === 0 || a.n - b.n >= 5); } }
  });
  test('發出前可以改、發出後不行；不合法的值不收；複測沿用上一場', async () => {
    const x = await setup(); await x.approve(); const s = await x.create(); assert.equal(s.groupBy, 'unit'); await x.ad.post(U).send({ orgName: 'x', title: 'y', startDate: day(0), endDate: day(3), groupBy: 'both' }).expect(400);
    await x.ad.patch(`${U}/${s.id}`).send({ groupBy: 'zz' }).expect(400); assert.equal((await x.ad.patch(`${U}/${s.id}`).send({ groupBy: 'level' }).expect(200)).body.survey.groupBy, 'level');
    for (const c of (await x.launch(s.id, roster)).values()) await x.answer(c, 3); await x.ad.patch(`${U}/${s.id}`).send({ groupBy: 'unit' }).expect(409); await x.ad.post(`${U}/${s.id}/close`).expect(200); await x.ad.patch(`${U}/${s.id}`).send({ groupBy: 'unit' }).expect(409);
    const s2 = await x.create({ title: '複測', previousId: s.id, groupBy: 'unit' }); assert.equal(s2.groupBy, 'level'); await x.ad.patch(`${U}/${s2.id}`).send({ groupBy: 'unit' }).expect(409);
    await x.ad.post(`${U}/${s.id}/actions`).send({ unitId: '專員', target: 'engage', action: 'x', ownerRole: '主管', dueDate: day(30) }).expect(201);
    for (const c of (await x.launch(s2.id, roster)).values()) await x.answer(c, 5); await x.ad.post(`${U}/${s2.id}/close`).expect(200);
    const cmp = (await x.ad.get(`${U}/${s2.id}/report`)).body.report.compare; assert.deepEqual(cmp.units.map((u) => u.id).sort(), ['root', '專員', '主管'].sort()); assert.equal((await x.ad.get(`${U}/${s.id}`)).body.actions[0].outcome.result, 'better');
  });
  test('既有場次兩種都存了：只顯示分單位', async () => {
    const x = await run({ groupBy: 'unit' }); const sv = x.db.data.engagementSurveys[0]; delete sv.groupBy; sv.groups.levels = [{ id: '專員', name: '專員', invited: 5 }, { id: '主管', name: '主管', invited: 7 }];
    const root = x.db.data.engagementTallies[0]; x.db.data.engagementTallies.push({ ...root, id: 'l1', kind: 'level', groupId: '專員', n: 5 }, { ...root, id: 'l2', kind: 'level', groupId: '主管', n: 7 });
    const r = (await x.ad.get(`${U}/${x.s.id}/report`).expect(200)).body.report; assert.equal(r.total.n, 12); assert.ok(!/專員|主管/.test(JSON.stringify(r.units)) && !('levels' in r)); assert.ok(!(await x.ad.get(`${U}/${x.s.id}`)).body.units.some((u) => u.name === '專員'));
  });
});

describe('F2 教練的名單要管理員核准', () => {
  const rows = [...people(1, '營運'), ...['a', 'b', 'c', 'd'].map((n) => ({ name: n, email: `${n}@Free.example`, dept: '營運' })), { name: '無', dept: '營運' }];
  const start = async () => { const x = await setup(); await x.approve(); const c = await x.login(x.coach); const s = (await c.post(U).send({ orgName: '示範公司', title: '教練場', startDate: day(0), endDate: day(7) }).expect(201)).body.survey; await c.put(`${U}/${s.id}/roster`).send({ rows }).expect(200); return { ...x, c, s, L: `${U}/${s.id}` }; };
  test('核准前不能寄信、產生連結；教練不能自己核准；管理員看得到人數、網域、無 Email 人數', async () => {
    const { db, ad, c, L } = await start(); await c.post(`${L}/launch`).send({ rosterRev: 1 }).expect(200); await c.post(`${L}/launch`).send({ rosterRev: 1 }).expect(409);
    await c.post(`${L}/send`).expect(409); await c.post(`${L}/paper-links`).expect(409); assert.equal(db.data.engagementTokens?.length ?? 0, 0); assert.ok(!db.data.engagementSurveys[0].launchedAt);
    const d = (await ad.get(L).expect(200)).body; assert.equal(d.survey.status, 'pending'); assert.deepEqual(d.roster, { rev: 1, total: 6, withoutEmail: 1, domains: [{ domain: 'free.example', n: 4 }, { domain: 'corp.example', n: 1 }] });
    assert.equal((await ad.post(`${L}/launch`).send({ rosterRev: d.roster.rev }).expect(200)).body.survey.status, 'open'); assert.equal((await c.post(`${L}/paper-links`).expect(200)).body.links.length, 1);
    assert.deepEqual(db.data.auditLog.map((l) => l.action).filter((a) => /submit_eng|launch_eng/.test(a)), ['submit_engagement_roster', 'launch_engagement_survey']);
  });
  test('改名單要重新核准；管理員看的是舊名單就不能核准', async () => {
    const { db, ad, c, L } = await start(); await c.post(`${L}/launch`).expect(200); await c.put(`${L}/roster`).send({ rows: rows.slice(0, 5) }).expect(200); assert.equal((await c.get(L)).body.survey.status, 'draft');
    await c.post(`${L}/launch`).expect(200); assert.equal((await ad.post(`${L}/launch`).send({ rosterRev: 1 }).expect(409)).body.code, 'ROSTER_CHANGED'); await ad.post(`${L}/launch`).expect(409);
    await c.delete(`${L}/invitees/${db.data.engagementInvitees[0].id}`).expect(200); assert.equal((await c.get(L)).body.survey.status, 'draft', '刪一個人也算改名單');
  });
  test('管理員可以退回；核准後、寄出前，教練不能靠刪人改變名單', async () => {
    const { db, ad, c, L } = await start(); await c.post(`${L}/launch`).expect(200); assert.equal((await ad.post(`${L}/return`).expect(200)).body.survey.status, 'draft'); await ad.post(`${L}/return`).expect(409);
    await c.post(`${L}/launch`).expect(200); await ad.post(`${L}/launch`).send({ rosterRev: 1 }).expect(200); const id = db.data.engagementInvitees[0].id; assert.equal((await c.delete(`${L}/invitees/${id}`).expect(403)).body.code, 'NOT_SENT');
    await ad.delete(`${L}/invitees/${id}`).expect(200); await c.post(`${L}/return`).expect(409); const sent = db.data.engagementInvitees[0]; sent.sent = true; await c.delete(`${L}/invitees/${sent.id}`).expect(200);
  });
  test('管理員建立、交給教練放名單的場次也要核准', async () => { const x = await setup(); await x.approve(); const s = await x.create(); const c = await x.login(x.coach); await c.put(`${U}/${s.id}/roster`).send({ rows }).expect(200); assert.equal((await c.post(`${U}/${s.id}/launch`).expect(200)).body.survey.status, 'pending'); });
});
