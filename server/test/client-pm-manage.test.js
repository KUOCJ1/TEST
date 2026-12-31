import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { POLICY_VERSION } from '../src/lib/policy.js';
import { purgeUser, exportUserData } from '../src/lib/accountDeletion.js';
import { archiveGroup, purgeGroup } from '../src/lib/groupArchive.js';

const PW = 'abcdef12';
const DAY = 86400000;
let saved; let smtp; let mails;
/** 收信用的假 SMTP：記下每一封（收件人與解碼後內容）；收件人含 bounce 的一律退回。 */
function fakeSmtp() {
  return new Promise((done) => {
    const server = net.createServer((sock) => {
      let data = null; let to = ''; let buf = '';
      sock.write('220 test\r\n');
      sock.on('error', () => {});
      sock.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        for (;;) {
          if (data !== null) {
            const end = buf.indexOf('\r\n.\r\n'); if (end < 0) return;
            const raw = buf.slice(0, end); buf = buf.slice(end + 5); data = null;
            const at = raw.indexOf('\r\n\r\n'); const head = raw.slice(0, at); const body = raw.slice(at + 4);
            const qp = (t) => Buffer.from(t.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
            mails.push({ to, text: /base64/i.test(head) ? Buffer.from(body, 'base64').toString('utf8') : qp(body) });
            sock.write('250 ok\r\n'); continue;
          }
          const i = buf.indexOf('\r\n'); if (i < 0) return;
          const line = buf.slice(0, i); buf = buf.slice(i + 2);
          if (/^RCPT/i.test(line)) { to = line.match(/<(.+)>/)[1]; sock.write(to.includes('bounce') ? '550 no such user\r\n' : '250 ok\r\n'); }
          else if (/^DATA/i.test(line)) { data = ''; sock.write('354 go\r\n'); }
          else if (/^QUIT/i.test(line)) { sock.end('221 bye\r\n'); }
          else if (/^AUTH/i.test(line)) sock.write('235 ok\r\n');
          else if (/^EHLO/i.test(line)) sock.write('250-test\r\n250 AUTH PLAIN LOGIN\r\n');
          else sock.write('250 ok\r\n');
        }
      });
    });
    server.listen(0, '127.0.0.1', () => done(server));
  });
}
beforeEach(async () => {
  saved = { ...process.env }; mails = []; smtp = await fakeSmtp();
  Object.assign(process.env, { CLIENT_PM_ENABLED: 'true', CLIENT_PM_MANAGE_ENABLED: 'true', MANAGER_ROLE_ENABLED: 'true', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.address().port), SMTP_USER: 'u', SMTP_PASS: randomUUID() });
});
afterEach(() => { process.env = saved; smtp.close(); });

async function setup() {
  const db = createDb(':memory:'); const pw = await hashPassword(PW);
  const mk = (name, email, role = 'user') => { const u = { id: randomUUID(), name, email, role, passwordHash: pw, createdAt: new Date().toISOString(), consent: { version: POLICY_VERSION, acceptedAt: new Date().toISOString() }, profile: { company: 'X', title: 'Y', phone: 'PHONESECRET' } }; db.data.users.push(u); return u; };
  const u = {
    coach: mk('教練', 'coach@b.co', 'coach'), coach2: mk('教練二', 'coach2@b.co', 'coach'), other: mk('外部教練', 'coach3@b.co', 'coach'), admin: mk('管理', 'admin@b.co', 'admin'),
    amy: mk('學員甲', 'amy@b.co'), bob: mk('學員乙', 'bob@b.co'), cat: mk('學員丙', 'cat@b.co'), out: mk('被排除者', 'out@b.co'), pm: mk('窗口', 'pm@b.co'), pm2: mk('窗口二', 'pm2@b.co'),
  };
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  db.data.projects = [{ id: 'p1', name: '專案一', clientName: '客戶甲', coachIds: [u.coach.id, u.coach2.id] }, { id: 'p2', name: '專案二', clientName: '', coachIds: [u.coach.id] }];
  db.data.groups = [
    { id: 'g1', projectId: 'p1', name: '一班', startDate: '2026-01-01', assessmentId: 'ai-competency', coachId: u.coach.id, coachName: '教練', joinCode: 'JOINSECR', memberIds: [u.amy.id, u.bob.id, u.cat.id, u.out.id, u.admin.id, u.coach2.id], excludedUserIds: [u.out.id] },
    { id: 'g2', projectId: 'p1', name: '二班', startDate: '2026-01-01', assessmentId: 'ai-competency', coachId: u.coach2.id, memberIds: [u.bob.id] },
    { id: 'g3', projectId: 'p2', name: '三班', startDate: '2026-01-01', assessmentId: 'ai-competency', coachId: u.coach.id, memberIds: [u.cat.id] },
  ];
  const sub = (o = {}) => { const s = { id: randomUUID(), userId: u.amy.id, rateeId: u.amy.id, raterType: 'self', assessmentId: 'ai-competency', groupId: 'g1', phase: 'pre', createdAt: '2026-01-02T03:04:05.000Z', answers: { q: 'ANSWERSECRET' }, result: { total: 98765, max: 100 }, ...o }; db.data.submissions.push(s); return s; };
  const login = async (who) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: who.email, password: PW }).expect(200); return ag; };
  const invite = async (ag, o = {}) => ag.post('/api/coach/projects/p1/client-pms').send({ name: '王窗口', email: 'pm@b.co', groupIds: ['g1'], sameCompany: true, ...o });
  const row = (email = 'pm@b.co') => db.data.clientPms.find((p) => p.email === email && p.status !== 'ended');
  const pass = (days = 4) => { for (const r of db.data.clientPmGroups) r.visibleFrom = new Date(Date.parse(r.visibleFrom) - days * DAY).toISOString(); };
  /** 邀請、接受、過了 3 天。 */
  const ready = async () => {
    const c = await login(u.coach); assert.equal((await invite(c)).status, 201);
    const w = await login(u.pm); await w.post(`/api/client-pm/invite/${row().code}/accept`).send({ acceptPledge: true }).expect(200);
    pass(); mails.length = 0; return { c, w };
  };
  return { db, app, u, sub, login, invite, row, pass, ready };
}
const people = async (w, g = 'g1') => (await w.get(`/api/client-pm/groups/${g}`).expect(200)).body;
const find = (d, email) => d.people.find((p) => p.email === email);


const DIMS = ['a', 'b', 'c', 'd'];
const result = (v, o = {}) => ({ total: v * 20, maxScore: 100, percent: v * 20, itemVersion: 'v1', level: { id: v >= 4 ? 'leader' : 'explorer', badge: 'B' }, dimensions: DIMS.map((id) => ({ id, name: id, average: v, percent: v * 20, subs: [{ id: `${id}1`, average: v }] })), ...o });
async function managed() {
  const x = await setup(); const { c, w } = await x.ready();
  x.db.data.clientPmGroups[0].canManage = true;
  const g = (ref) => `/api/client-pm/groups/g1/${ref}`;
  const refFor = async (email) => find(await people(w), email).ref;
  return { ...x, c, w, g, refFor, group: x.db.data.groups[0] };
}

describe('M2 名單與指派主管', () => {
  test('開關關閉、或教練沒有授權：一律 404，回應也沒有管理欄位；授權只能動自己的班', async () => {
    const { db, w, c, g, row, u, login } = await managed(); const ref = (await people(w)).people[0].ref;
    const calls = async (code) => { for (const [p, b] of [['roster/preview', { rows: [] }], ['roster', { rows: [] }], ['remove', { ref }], ['restore', { ref }], ['manager', { ref }]]) await w.post(g(p)).send(b).expect(code); };
    process.env.CLIENT_PM_MANAGE_ENABLED = 'false'; await calls(404); assert.equal((await people(w)).manage, undefined);
    await w.get(g('report')).expect(404); await c.get('/api/coach/groups/g1/client-report').expect(404);
    process.env.CLIENT_PM_MANAGE_ENABLED = 'true'; process.env.CLIENT_PM_ENABLED = 'false'; await calls(404); process.env.CLIENT_PM_ENABLED = 'true';
    db.data.clientPmGroups[0].canManage = false; await calls(404); assert.equal((await people(w)).manage, undefined);
    const url = `/api/coach/projects/p1/client-pms/${row().id}`;
    const r = await c.patch(url).send({ groupIds: ['g1'], manageIds: ['g1'] }).expect(200); assert.equal(r.body.clientPms[0].groups[0].canManage, true);
    await (await login(u.coach2)).patch(url).send({ groupIds: [], manageIds: [] }).expect(200); assert.equal(db.data.clientPmGroups[0].canManage, true, '別的教練動不到');
    assert.ok((await people(w)).manage); await c.patch(url).send({ groupIds: ['g1'], manageIds: [] }).expect(200); assert.equal((await people(w)).manage, undefined);
  });
  test('匯入：預覽不寄信不建資料；有沒有帳號看起來一樣；本人點連結才加入；信裡有告知', async () => {
    const { db, w, g, u, login, group } = await managed();
    const rows = [{ name: '新人', email: 'New@b.co' }, { name: '已有帳號', email: 'pm2@b.co' }, { name: '在班上', email: 'amy@b.co' }, { name: 'x', email: 'bad' }, { name: '', email: 'n@b.co' }, { name: '重複', email: 'new@b.co' }, { name: '管理', email: 'admin@b.co' }, { name: '教練', email: 'coach3@b.co' }, { name: '排除', email: 'out@b.co' }];
    const pv = (await w.post(g('roster/preview')).send({ rows }).expect(200)).body.rows;
    assert.deepEqual(pv.map((r) => r.action), ['new', 'new', 'same', 'error', 'error', 'error', 'error', 'error', 'error']);
    assert.deepEqual(Object.keys(pv[0]).sort(), Object.keys(pv[1]).sort()); assert.equal(new Set(pv.slice(6).map((r) => r.error)).size, 1);
    assert.equal(mails.length, 0); assert.equal(db.data.memberInvites.length, 0);
    const r = (await w.post(g('roster')).send({ rows }).expect(200)).body; assert.equal(r.invited, 2); assert.equal(r.sent, 2); assert.equal(r.errors.length, 6);
    assert.ok(mails.every((m) => m.text.includes('看得到你是否完成'))); assert.ok(!group.memberIds.includes(u.pm2.id), '不能直接把有帳號的人加進班級');
    assert.ok(!JSON.stringify(r).includes(db.data.memberInvites[0].code), '不給窗口別人的專屬連結');
    assert.equal(find(r, 'pm2@b.co').joined, false); assert.equal((await w.post(g('roster')).send({ rows: rows.slice(0, 2) }).expect(200)).body.invited, 0); assert.equal(mails.length, 2);
    const inv = db.data.memberInvites.find((v) => v.email === 'pm2@b.co'); const p = await login(u.pm2);
    await p.post('/api/invites/redeem').send({ code: inv.code }).expect(200); assert.ok(group.memberIds.includes(u.pm2.id));
  });
  test('匯入限制：一次 200 列、一天 300 人、施測結束後不能新增', async () => {
    const { db, w, g, u, group } = await managed(); const mk = (n) => Array.from({ length: n }, (_, i) => ({ name: 'n', email: `n${i}@b.co` }));
    await w.post(g('roster')).send({ rows: mk(201) }).expect(400);
    db.data.memberInvites = mk(299).map((r, i) => ({ id: `x${i}`, groupId: 'gx', createdBy: u.pm.id, createdAt: new Date().toISOString(), expiresAt: new Date().toISOString() }));
    await w.post(g('roster')).send({ rows: mk(2) }).expect(429); assert.equal(mails.length, 0);
    group.endDate = '2026-02-01'; assert.equal((await w.post(g('roster')).send({ rows: mk(1) })).body.code, 'NOT_OPEN');
  });
  test('移出可恢復、不刪資料；教練排除的人窗口恢復不了；教練改過就以教練為準；未加入的人是撤銷邀請', async () => {
    const { db, w, c, g, u, sub, refFor, group } = await managed(); sub();
    const n = (await people(w)).group.total; const r = (await w.post(g('remove')).send({ ref: await refFor('amy@b.co') }).expect(200)).body;
    assert.equal(r.group.total, n - 1); assert.deepEqual(r.manage.removed.map((x) => x.email), ['amy@b.co']); assert.ok(!r.manage.removed.some((x) => x.email === 'out@b.co'));
    assert.ok(group.memberIds.includes(u.amy.id)); assert.equal(db.data.submissions.length, 1);
    const ref = r.manage.removed[0].ref; assert.equal((await w.post(g('restore')).send({ ref }).expect(200)).body.group.total, n); await w.post(g('restore')).send({ ref }).expect(404);
    await w.post(g('remove')).send({ ref }).expect(200); await c.put('/api/coach/groups/g1/exclusions').send({ userId: u.amy.id, excluded: true }).expect(200);
    await w.post(g('restore')).send({ ref }).expect(404); assert.equal((await people(w)).manage.removed.length, 0);
    await w.post(g('roster')).send({ rows: [{ name: 'z', email: 'z@b.co' }] }).expect(200); await w.post(g('remove')).send({ ref: await refFor('z@b.co') }).expect(200); assert.equal(db.data.memberInvites[0].status, 'revoked');
    await w.post(g('remove')).send({ ref: u.bob.id }).expect(404);
  });
  test('指派主管：不能指自己、更換要確認、只寄一封邀請；窗口看不到計畫；主管開關關閉時 404', async () => {
    const { db, w, g, u, refFor } = await managed(); const ref = await refFor('amy@b.co'); const go = (o) => w.post(g('manager')).send({ ref, managerName: '林主管', managerEmail: 'boss@b.co', ...o });
    assert.equal((await go({ managerEmail: 'PM@b.co' })).status, 400); assert.equal((await go({ managerEmail: 'admin@b.co' })).body.error, '這個 Email 不能設為主管，請聯絡教練。'); assert.equal((await go({ managerEmail: 'amy@b.co' })).status, 400);
    const r = await go(); assert.equal(r.status, 200); assert.equal(r.body.mailed, true); assert.deepEqual(find(r.body, 'amy@b.co').manager, { name: '林主管', email: 'boss@b.co', accepted: false });
    await go({ ref: await refFor('bob@b.co') }).expect(200); assert.equal(mails.length, 1);
    assert.equal((await go({ managerEmail: 'b2@b.co', managerName: '新' })).body.code, 'REASSIGN_CONFIRM'); await go({ managerEmail: 'b2@b.co', managerName: '新', confirmReassign: true }).expect(200); assert.equal(mails.length, 2);
    assert.ok(db.data.auditLog.some((e) => e.action === 'manager_reassign' && e.by === 'client')); await w.get(`/api/team/${u.amy.id}`).expect(404);
    process.env.MANAGER_ROLE_ENABLED = 'false'; await go().expect(404); assert.equal('manager' in (await people(w)).people[0], false);
  });
  test('學員看得到窗口能管理名單；帳號刪除與資料下載；班級真刪除', async () => {
    const { db, w, g, u, login, refFor } = await managed();
    assert.equal((await (await login(u.bob)).get('/api/client-pm/mine')).body.viewers[0].manages, true);
    await w.post(g('remove')).send({ ref: await refFor('amy@b.co') }).expect(200); assert.equal(exportUserData(db, u.amy).clientRosterRemovals.length, 1);
    await w.post(g('remove')).send({ ref: await refFor('cat@b.co') }).expect(200); purgeUser(db, u.amy); assert.equal(db.data.clientRosterRemovals.length, 1);
    archiveGroup(db, db.data.groups[0], { reason: 'closed' }); await w.post(g('remove')).send({ ref: 'x' }).expect(404); purgeGroup(db, 'g1'); assert.equal(db.data.clientRosterRemovals.length, 0);
  });
});

describe('M3 彙總報告', () => {
  async function closed() {
    const x = await managed(); x.group.endDate = '2026-02-01';
    const add = (who, v, o = {}) => x.sub({ userId: who.id, rateeId: who.id, result: result(v), ...o });
    const api = '/api/coach/groups/g1/client-report'; return { ...x, add, api };
  }
  test('教練發布後窗口才看得到；只有彙總，沒有姓名、Email、帳號或作答編號；撤回立即 404', async () => {
    const { w, c, g, u, add, api, db } = await closed(); add(u.amy, 5); add(u.bob, 3); add(u.cat, 4); add(u.admin, 1); add(u.out, 1); add(u.amy, 1, { raterType: 'peer', userId: u.bob.id, rateeId: u.amy.id });
    await w.get(g('report')).expect(404); const pv = (await c.get(api).expect(200)).body; assert.equal(pv.preview.avgTotal, 80); assert.equal(pv.releasedAt, null); await w.get(g('report')).expect(404);
    await c.post(api).expect(201); const r = await w.get(g('report')).expect(200);
    assert.equal(r.body.report.respondents, 3); assert.equal(r.body.report.dimensions[0].percent, 80); assert.equal(r.body.report.prePost, null);
    for (const s of [...['amy', 'bob', 'cat', 'out'].flatMap((k) => [u[k].id, u[k].email, u[k].name]), ...db.data.submissions.map((s) => s.id), 'basis', 'ANSWERSECRET']) assert.ok(!r.text.includes(s), s);
    assert.ok((await w.get('/api/client-pm')).body.projects[0].groups[0].reportReleasedAt);
    u.dan = u.pm2; add(u.amy, 1); assert.equal((await w.get(g('report'))).body.report.avgTotal, 80, '固定版本，不即時計算');
    await c.delete(api).expect(200); await w.get(g('report')).expect(404);
  });
  test('不能發布：少於 3 人、施測中、敏感或專屬評量、沒開放給窗口、別的教練、封存班', async () => {
    const { db, c, u, add, api, group, login } = await closed(); add(u.amy, 5); add(u.bob, 3);
    const no = async (re) => { const r = await c.post(api); assert.equal(r.status, 409); assert.match(r.body.error, re); }; await no(/少於 3 位/); assert.equal((await c.get(api)).body.preview, null);
    add(u.cat, 4); group.endDate = null; await no(/還沒結束/); group.endDate = '2026-02-01'; group.assessmentId = 'ai-individual'; await no(/不能從這裡發布/); group.assessmentId = 'ai-competency';
    await (await login(u.other)).post(api).expect(404); await (await login(u.amy)).post(api).expect(403);
    const rows = db.data.clientPmGroups; db.data.clientPmGroups = []; await no(/還沒有開放/); db.data.clientPmGroups = rows; await c.post(api).expect(201);
    archiveGroup(db, group, { reason: 'closed' }); await c.post(api).expect(409);
  });
  test('兩版相減防護：只差 1、2 人不能重發，撤回後也一樣；差 3 人可以；帳號刪除後仍擋', async () => {
    const { db, c, u, add, api, group } = await closed(); const more = ['x1', 'x2', 'x3'].map((k) => { const v = { ...u.amy, id: `id-${k}`, email: `${k}@b.co` }; db.data.users.push(v); group.memberIds.push(v.id); return v; });
    add(u.amy, 5); add(u.bob, 3); add(u.cat, 4); await c.post(api).expect(201); await c.post(api).expect(201);
    add(more[0], 1); assert.match((await c.post(api).expect(409)).body.error, /只差 1 人/); await c.delete(api).expect(200); await c.post(api).expect(409);
    add(more[1], 1); await c.post(api).expect(409); add(more[2], 1); await c.post(api).expect(201);
    purgeUser(db, u.cat); assert.ok(!JSON.stringify(db.data.clientReports).includes(u.cat.id)); assert.match((await c.post(api).expect(409)).body.error, /只差/);
  });
  test('課前課後：配對滿 3 人才給；只差 1 人沒有配對時不給（全班平均與配對平均會相減）', async () => {
    const { db, c, u, add, api, group } = await closed(); const post = { phase: 'post', createdAt: '2026-01-20T00:00:00.000Z' };
    for (const p of [u.amy, u.bob, u.cat]) { add(p, 3); add(p, 4, post); }
    const ch = (await c.get(api)).body.preview.prePost; assert.deepEqual([ch.n, ch.preTotal, ch.postTotal, ch.delta, ch.improved], [3, 60, 80, 20, null]); assert.equal('pairedIds' in ch, false);
    const v = { ...u.amy, id: 'solo', email: 'solo@b.co' }; db.data.users.push(v); group.memberIds.push(v.id); add(v, 2); const pv = (await c.get(api)).body.preview; assert.equal(pv.respondents, 4); assert.equal(pv.prePost, null);
  });
  test('人數分布：任一格不足 3 人、或所有人同一格時不給（窗口知道誰完成了）', async () => {
    const { db, c, u, add, api, group } = await closed(); const extra = ['e1', 'e2', 'e3'].map((k) => { const v = { ...u.amy, id: k, email: `${k}@b.co` }; db.data.users.push(v); group.memberIds.push(k); return v; });
    const levels = async () => (await c.get(api)).body.preview.levels;
    for (const p of [u.amy, u.bob, u.cat]) add(p, 4); assert.equal(await levels(), null, '三人同一等級，等於知道每個人的等級');
    add(extra[0], 2); assert.equal(await levels(), null, '有一格只有 1 人'); add(extra[1], 2); assert.equal(await levels(), null);
    add(extra[2], 2); assert.deepEqual(await levels(), { leader: 3, explorer: 3 });
  });
  test('改版前的題庫不混算；一班一份報告隨班級刪除', async () => {
    const { db, c, u, add, api } = await closed(); add(u.amy, 5); add(u.bob, 3); add(u.cat, 4, { result: result(4, { itemVersion: 'v0', maxScore: 50 }) });
    assert.match((await c.get(api)).body.blocked, /少於 3 位/); db.data.clientReports = [{ id: 'r', groupId: 'g1', basis: [], data: null }]; purgeGroup(db, 'g1'); assert.equal(db.data.clientReports.length, 0);
  });
});
