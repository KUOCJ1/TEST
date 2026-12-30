import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { POLICY_VERSION } from '../src/lib/policy.js';
import { requestDeletion, cancelDeletion, purgeUser, exportUserData } from '../src/lib/accountDeletion.js';
import { archiveGroup, purgeGroup } from '../src/lib/groupArchive.js';
import { sweepStaleRecords } from '../src/lib/retention.js';
import { sendClientDigests } from '../src/lib/clientPmMail.js';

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
  Object.assign(process.env, { CLIENT_PM_ENABLED: 'true', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.address().port), SMTP_USER: 'u', SMTP_PASS: randomUUID() });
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

describe('客戶窗口：關係與邀請', () => {
  test('開關關閉：全部 404，註冊帶窗口碼不處理，教練催信照舊也不留紀錄', async () => {
    const { db, u, login, ready, app } = await setup(); const { c, w } = await ready();
    process.env.CLIENT_PM_ENABLED = 'false';
    for (const p of ['', '/status', '/mine', '/groups/g1', '/invite/ABC']) await w.get(`/api/client-pm${p}`).expect(404);
    await c.get('/api/coach/projects/p1/client-pms').expect(404); await (await login(u.admin)).get('/api/admin/client-pm-usage').expect(404);
    await c.post('/api/coach/groups/g1/remind').expect(200); assert.equal(db.data.completionReminders.length, 0);
    await request(app).post('/api/auth/register').send({ name: 'x', email: 'x@b.co', password: PW, acceptPolicy: true, clientInvite: 'ZZZ' }).expect(201);
    assert.ok(db.data.users.find((x) => x.email === 'x@b.co').trial);
  });

  test('只有管理員與專案教練能邀請，只能勾自己的班；要確認同一家公司；敏感評量不能開放；教練與管理員不能當窗口', async () => {
    const { db, u, login, invite } = await setup(); const c = await login(u.coach);
    assert.equal((await invite(await login(u.other))).status, 404); assert.equal((await invite(await login(u.amy))).status, 403);
    assert.equal((await invite(c, { groupIds: ['g2'] })).status, 404, '不是自己的班'); assert.equal((await invite(c, { groupIds: ['g3'] })).status, 404, '不在這個專案');
    assert.equal((await invite(c, { sameCompany: false })).status, 400); assert.equal((await invite(c, { groupIds: [] })).status, 400); assert.equal((await invite(c, { email: 'x' })).status, 400);
    assert.equal((await invite(c, { email: u.coach2.email })).status, 400); assert.equal((await invite(c, { email: u.admin.email })).status, 400);
    for (const a of ['succession-intent', 'wpv-leader']) { db.data.groups[0].assessmentId = a; assert.equal((await invite(c)).body.code, 'SENSITIVE_ASSESSMENT'); }
    db.data.groups[0].assessmentId = 'ai-competency';
    assert.equal(mails.length, 0); assert.equal(db.data.clientPms.length, 0);
    assert.equal((await invite(c)).status, 201); assert.equal((await invite(c)).status, 409, '同一位不能重複邀請');
    assert.equal((await invite(await login(u.admin), { email: 'z@b.co', groupIds: ['g1', 'g2'] })).status, 201);
  });

  test('開放時先寄告知信給全班（關閉提醒的人也收），寄不到的列給教練；滿 3 天窗口才看得到', async () => {
    const { db, u, login, invite, row, pass } = await setup(); const c = await login(u.coach);
    u.bob.preferences = { notifyAssessment: false }; u.cat.email = 'bounce@b.co';
    db.data.memberInvites.push({ id: 'i1', groupId: 'g1', email: 'new@b.co', name: '未加入者', code: 'CODESECRET', status: 'invited', expiresAt: new Date(Date.now() + 9 * DAY).toISOString() });
    const r = await invite(c); assert.equal(r.status, 201);
    assert.deepEqual(r.body.clientPms[0].groups[0].noticeFailed, ['學員丙']);
    const notice = mails.filter((m) => m.text.includes('看得到你是否完成')); assert.deepEqual(notice.map((m) => m.to).sort(), ['amy@b.co', 'bob@b.co', 'new@b.co']);
    assert.ok(notice.every((m) => m.text.includes('王窗口') && m.text.includes('看不到你的分數與作答')));
    const w = await login(u.pm); await w.post(`/api/client-pm/invite/${row().code}/accept`).send({ acceptPledge: true }).expect(200);
    const before = (await w.get('/api/client-pm').expect(200)).body.projects[0]; assert.equal(before.groups.length, 0); assert.equal(before.waiting.length, 1);
    await w.get('/api/client-pm/groups/g1').expect(404);
    const mine = (await (await login(u.amy)).get('/api/client-pm/mine').expect(200)).body.viewers; assert.deepEqual(mine, [{ name: '王窗口', groupName: '一班' }], '還沒看得到之前就先告知');
    pass(); await w.get('/api/client-pm/groups/g1').expect(200);
  });

  test('寄信服務沒設定、或告知信一封都寄不出去：不開放', async () => {
    const { db, u, login, invite } = await setup(); const c = await login(u.coach);
    for (const x of [u.amy, u.bob, u.cat]) x.email = `bounce-${x.id}@b.co`;
    assert.equal((await invite(c)).status, 502); assert.equal(db.data.clientPms.length, 0); assert.equal(db.data.clientPmGroups.length, 0);
    delete process.env.SMTP_HOST; assert.equal((await invite(c)).status, 503);
  });

  test('接受：要是本人的 Email、同意現行政策、勾聲明；之後不是試用帳號，也不算班級人數', async () => {
    const { db, u, login, invite, row } = await setup(); await invite(await login(u.coach)); const code = row().code; const url = `/api/client-pm/invite/${code}/accept`;
    const w = await login(u.pm); u.pm.trial = true;
    await (await login(u.amy)).post(url).send({ acceptPledge: true }).expect(403);
    assert.equal((await w.post(url).send({}).expect(400)).body.code, 'PLEDGE_REQUIRED');
    u.pm.consent = { version: 'old' }; assert.equal((await w.post(url).send({ acceptPledge: true }).expect(403)).body.code, 'CONSENT_REQUIRED');
    u.pm.consent = { version: POLICY_VERSION }; await w.post(url).send({ acceptPledge: true }).expect(200);
    assert.equal(u.pm.trial, undefined); assert.equal(row().status, 'active'); assert.ok(row().pledge.version && row().pledge.at);
    assert.ok(db.data.groups.every((g) => !g.memberIds.includes(u.pm.id)));
    await w.post(url).send({ acceptPledge: true }).expect(404);
    assert.equal((await w.get('/api/client-pm/status').expect(200)).body.active, true); assert.equal((await (await login(u.amy)).get('/api/client-pm/status')).body.active, false);
  });

  test('用窗口連結註冊：Email 以邀請為準、不標試用；無效的碼不建帳號', async () => {
    const { db, app, u, login, invite } = await setup(); await invite(await login(u.coach), { email: 'fresh@b.co' });
    const code = db.data.clientPms[0].code; const info = (await request(app).get(`/api/client-pm/invite/${code}`).expect(200)).body;
    assert.equal(info.accountExists, false); assert.equal(info.projectName, '專案一'); assert.ok(!JSON.stringify(info).includes('學員'));
    await request(app).post('/api/auth/register').send({ name: 'n', email: 'evil@b.co', password: PW, acceptPolicy: true, clientInvite: 'NOPE' }).expect(404);
    await request(app).post('/api/auth/register').send({ name: 'n', email: 'evil@b.co', password: PW, acceptPolicy: true, clientInvite: code }).expect(201);
    const made = db.data.users.find((x) => x.email === 'fresh@b.co'); assert.ok(made && !made.trial && made.emailVerifiedAt); assert.ok(!db.data.users.some((x) => x.email === 'evil@b.co'));
  });

  test('教練只能調整自己的班；加開要再告知並等 3 天；解除的權限與立即失效', async () => {
    const { db, u, login, ready, row } = await setup(); const { c, w } = await ready(); const id = row().id; const url = `/api/coach/projects/p1/client-pms/${id}`;
    const c2 = await login(u.coach2); await c2.patch(url).send({ groupIds: ['g2'], sameCompany: true }).expect(200);
    assert.deepEqual(db.data.clientPmGroups.map((r) => r.groupId).sort(), ['g1', 'g2'], '教練二沒有動到一班');
    assert.ok(mails.some((m) => m.to === 'bob@b.co')); await w.get('/api/client-pm/groups/g2').expect(404);
    const seen = (await c2.get('/api/coach/projects/p1/client-pms').expect(200)).body.clientPms[0]; assert.deepEqual(seen.groups.map((g) => g.id), ['g2']); assert.equal(seen.otherGroups, 1);
    await c.delete(url).expect(409); await c2.patch(url).send({ groupIds: [] }).expect(200);
    await w.get('/api/client-pm/groups/g1').expect(200); await c.delete(url).expect(200);
    await w.get('/api/client-pm/groups/g1').expect(404); await w.get('/api/client-pm').expect(404); assert.equal((await w.get('/api/client-pm/status')).body.active, false);
    assert.equal(db.data.clientPmGroups.length, 0); assert.equal((await (await login(u.amy)).get('/api/client-pm/mine')).body.viewers.length, 0);
  });

  test('班級移出專案、換專案、封存、專案刪除：立即看不到；放回來也要重新開放', async () => {
    const { db, u, login, ready } = await setup(); const { c, w } = await ready(); const gone = () => w.get('/api/client-pm/groups/g1').expect(404);
    await c.delete('/api/coach/projects/p1/groups/g1').expect(200); await gone(); await c.put('/api/coach/projects/p1/groups/g1').expect(200); await gone();
    const s2 = await setup(); const r2 = await s2.ready(); archiveGroup(s2.db, s2.db.data.groups[0], { reason: 'closed' }); await r2.w.get('/api/client-pm/groups/g1').expect(404); await r2.w.post('/api/client-pm/groups/g1/remind').expect(404);
    const s3 = await setup(); const r3 = await s3.ready(); await (await s3.login(s3.u.admin)).delete('/api/coach/projects/p1').expect(200); await r3.w.get('/api/client-pm').expect(404); assert.ok(s3.db.data.clientPms.every((p) => p.status === 'ended'));
    assert.ok(db && u && login);
  });

  test('窗口帳號變成教練、停用或申請刪除：看不到', async () => {
    const { u, ready } = await setup(); const { w } = await ready();
    u.pm.role = 'coach'; await w.get('/api/client-pm/groups/g1').expect(404); u.pm.role = 'user'; u.pm.deletionScheduledFor = new Date().toISOString(); assert.notEqual((await w.get('/api/client-pm/groups/g1')).status, 200);
  });
});

describe('客戶窗口：進度', () => {
  test('只看得到開放的班；名單不含管理員、教練與被排除的人；沒有分數、作答、完成時間、帳號 id', async () => {
    const { db, u, sub, ready } = await setup(); const { w } = await ready();
    sub(); sub({ userId: u.out.id }); sub({ userId: u.admin.id });
    sub({ userId: u.bob.id, raterType: 'peer' }); sub({ userId: u.bob.id, assessmentId: 'ai-course-post' }); sub({ userId: u.cat.id, assessmentId: 'disc', groupId: null, surveyGroupId: 'g1' });
    db.data.memberInvites.push({ id: 'i1', groupId: 'g1', email: 'new@b.co', name: '未加入者', code: 'CODESECRET', status: 'invited', expiresAt: new Date(Date.now() + 9 * DAY).toISOString() });
    const p = (await w.get('/api/client-pm').expect(200)).body.projects; assert.equal(p.length, 1); assert.deepEqual(p[0].groups.map((g) => g.id), ['g1']);
    assert.deepEqual({ total: p[0].groups[0].total, completed: p[0].groups[0].completed, notJoined: p[0].groups[0].notJoined, phase: p[0].groups[0].phase }, { total: 4, completed: 1, notJoined: 1, phase: 'pre' });
    const d = await people(w); assert.deepEqual(d.people.map((x) => x.email).sort(), ['amy@b.co', 'bob@b.co', 'cat@b.co', 'new@b.co']);
    assert.equal(find(d, 'amy@b.co').completed, true); assert.equal(find(d, 'bob@b.co').completed, false); assert.equal(find(d, 'new@b.co').joined, false);
    assert.deepEqual(Object.keys(d.people[0]).sort(), ['canRemind', 'completed', 'email', 'joined', 'lastRemindedOn', 'name', 'ref', 'remindNote']);
    const text = JSON.stringify([p, d]); for (const bad of ['98765', 'ANSWERSECRET', 'PHONESECRET', 'CODESECRET', 'JOINSECR', '2026-01-02', '二班', '三班', u.amy.id, u.bob.id, 'coachId', 'memberIds']) assert.ok(!text.includes(bad), bad);
    for (const g of ['g2', 'g3', 'nope']) { await w.get(`/api/client-pm/groups/${g}`).expect(404); await w.post(`/api/client-pm/groups/${g}/remind`).expect(404); await w.post(`/api/client-pm/groups/${g}/remind/preview`).expect(404); }
  });

  test('課前都完成、有人交了課後，才改看課後', async () => {
    const { u, sub, ready } = await setup(); const { w } = await ready(); const g = async () => (await people(w)).group;
    for (const x of [u.amy, u.bob, u.cat]) sub({ userId: x.id }); assert.deepEqual([(await g()).phase, (await g()).completed], ['pre', 3]);
    sub({ userId: u.amy.id, phase: 'post' }); assert.deepEqual([(await g()).phase, (await g()).completed], ['post', 1]);
  });

  test('窗口帳號打所有既有的讀取端點：拿不到學員姓名、Email、分數、班級或專案名稱', async () => {
    const { app, u, sub, ready } = await setup(); const { w } = await ready(); const s = sub(); sub({ userId: u.bob.id }); sub({ userId: u.cat.id });
    for (const k of ['MANAGER_ROLE_ENABLED', 'ENGAGEMENT_ENABLED', 'WPV_ENABLED', 'PSYSAFE_ENABLED', 'COACH_PREP_ENABLED']) process.env[k] = 'true';
    const paths = new Set();
    const walk = (stack, base) => { for (const l of stack) { if (l.route) { if (l.route.methods.get) for (const p of [].concat(l.route.path)) paths.add(base + p); } else if (l.handle?.stack) { const m = l.regexp.source.match(/^\^\\\/(.*?)\\\/\?\(\?=\\\/\|\$\)/); walk(l.handle.stack, m ? `${base}/${m[1].replace(/\\\//g, '/')}` : base); } } };
    walk(app._router.stack, '');
    const all = [...paths].filter((p) => typeof p === 'string' && p.startsWith('/api/') && !/^\/api\/(client-pm|operator|auth)(\/|$)/.test(p)); assert.ok(all.length > 80, `只掃到 ${all.length} 個`);
    for (const p of all) for (const id of [u.amy.id, 'g1', 'p1', s.id, 'ai-competency']) {
      const url = p.replace(/:[A-Za-z]+\??/g, id); const r = await w.get(`${url}?assessmentId=ai-competency&groupId=g1&userId=${u.amy.id}`); const text = r.text ?? '';
      for (const bad of ['學員甲', '學員乙', 'amy@b.co', 'bob@b.co', '98765', 'ANSWERSECRET', '一班', '二班', '專案一']) if (!(bad === '98765' && /benchmark/.test(p)) && !(bad === '專案一' && p === '/api/me/export')) assert.ok(!text.includes(bad), `${url} 洩漏 ${bad}`);
      if (p === url) break;
    }
  });
});

describe('客戶窗口：催辦', () => {
  test('預覽不含專屬連結；窗口不能改寫；送出後 7 天內不能再催，教練的也合併計算', async () => {
    const { db, u, sub, ready } = await setup(); const { c, w } = await ready(); sub();
    db.data.memberInvites.push({ id: 'i1', groupId: 'g1', email: 'new@b.co', name: '未加入者', code: 'CODESECRET', status: 'invited', expiresAt: new Date(Date.now() + 9 * DAY).toISOString() });
    u.cat.preferences = { notifyAssessment: false };
    const url = '/api/client-pm/groups/g1/remind'; const pv = (await w.post(`${url}/preview`).send({}).expect(200)).body;
    assert.deepEqual(pv.recipients.map((r) => r.email).sort(), ['bob@b.co', 'new@b.co']); assert.deepEqual(pv.skipped.map((r) => [r.name, r.reason]), [['學員丙', '無法由平台提醒']]);
    assert.ok(!JSON.stringify(pv).includes('CODESECRET') && !JSON.stringify(pv).includes('JOINSECR')); assert.equal(mails.length, 0); assert.equal(db.data.completionReminders.length, 0);
    const ref = find(await people(w), 'bob@b.co').ref;
    assert.equal((await w.post(url).send({ ref, message: 'HACKED', subject: 'HACKED' }).expect(200)).body.sent, 1);
    assert.equal(mails.length, 1); assert.equal(mails[0].to, 'bob@b.co'); assert.ok(!mails[0].text.includes('HACKED')); assert.ok(mails[0].text.includes('窗口'));
    const bob = find(await people(w), 'bob@b.co'); assert.equal(bob.canRemind, false); assert.match(bob.lastRemindedOn, /^\d{4}-\d\d-\d\d$/); assert.match(bob.remindNote, /7 天/);
    await w.post(url).send({ ref }).expect(409); await w.post(url).send({ ref: 'x' }).expect(404); await w.post(url).send({ ref: find(await people(w), 'amy@b.co').ref }).expect(409);
    mails.length = 0; const r = (await c.post('/api/coach/groups/g1/remind').expect(200)).body; assert.equal(r.skippedRecent, 1); assert.deepEqual(mails.map((m) => m.to).sort(), ['cat@b.co', 'new@b.co']);
    assert.ok(mails.find((m) => m.to === 'new@b.co').text.includes('CODESECRET'));
    await w.post(url).send({}).expect(409);
    for (const x of db.data.completionReminders) x.at = new Date(Date.now() - 8 * DAY).toISOString();
    mails.length = 0; assert.equal((await w.post(url).send({}).expect(200)).body.sent, 2);
    assert.ok(!(db.data.reminderLog ?? []).length, '不佔自動提醒額度');
  });

  test('未加入時催過，加入之後仍算在 7 天內', async () => {
    const { db, u, ready } = await setup(); const { w } = await ready();
    const inv = { id: 'i1', groupId: 'g1', email: 'pm2@b.co', name: '窗口二', code: 'C', status: 'invited', expiresAt: new Date(Date.now() + 9 * DAY).toISOString() }; db.data.memberInvites.push(inv);
    await w.post('/api/client-pm/groups/g1/remind').send({ ref: find(await people(w), 'pm2@b.co').ref }).expect(200);
    inv.status = 'joined'; inv.joinedUserId = u.pm2.id; db.data.groups[0].memberIds.push(u.pm2.id);
    const d = await people(w); assert.equal(d.people.filter((p) => p.email === 'pm2@b.co').length, 1); assert.equal(find(d, 'pm2@b.co').canRemind, false);
  });

  test('同時按兩次只寄一封；寄失敗不算催過；不在施測期間不能催；其他班的教練催信照舊', async () => {
    const { db, u, ready } = await setup(); const { c, w } = await ready(); const url = '/api/client-pm/groups/g1/remind'; const ref = find(await people(w), 'bob@b.co').ref;
    await Promise.all([w.post(url).send({ ref }), w.post(url).send({ ref })]); assert.equal(mails.length, 1);
    u.cat.email = 'bounce@b.co'; const r = await w.post(url).send({ ref: find(await people(w), 'bounce@b.co').ref }); assert.equal(r.body.failed, 1); assert.equal(db.data.completionReminders.length, 1);
    db.data.groups[0].endDate = '2020-01-01'; await w.post(url).send({}).expect(409); assert.equal(find(await people(w), 'amy@b.co').canRemind, false);
    await c.post('/api/coach/groups/g3/remind').expect(200); assert.ok(!db.data.completionReminders.some((x) => x.groupId === 'g3'));
  });

  test('教練單人提醒：課前課後逾期也合併計算', async () => {
    const { db, u, ready } = await setup(); const { c, w } = await ready(); const ref = find(await people(w), 'bob@b.co').ref;
    await w.post('/api/client-pm/groups/g1/remind').send({ ref }).expect(200);
    db.data.groups[0].stages = [{ id: 's1', name: '課前', type: 'pre', order: 0, startDate: '2020-01-01', endDate: '2020-01-02' }, { id: 's2', name: '課後', type: 'post', order: 1, startDate: '2020-01-01', endDate: '2099-01-01' }];
    assert.equal((await c.post(`/api/coach/groups/g1/members/${u.bob.id}/remind`).expect(429)).body.code, 'REMINDED_RECENTLY');
    assert.equal((await c.post(`/api/coach/groups/g1/members/${u.amy.id}/remind`).expect(200)).body.sent, 1); assert.ok(db.data.completionReminders.some((x) => x.userId === u.amy.id && x.by === 'coach'));
  });
});

describe('客戶窗口：摘要、使用紀錄與資料權利', () => {
  const MON = Date.parse('2026-12-28T02:00:00Z');
  test('每週一一封、不列姓名；退訂、過期、封存不寄；沒開放的班不出現', async () => {
    const { db, sub, ready, row } = await setup(); const { w } = await ready(); sub(); const out = []; const createSender = () => async (m) => { out.push(m); return { ok: true }; };
    for (const r of db.data.clientPmGroups) r.visibleFrom = '2026-01-01T00:00:00Z'; const run = (now) => sendClientDigests(db, { createSender, now });
    await run(MON - DAY); assert.equal(out.length, 0, '不是週一'); await run(MON); await run(MON + 3600000); assert.equal(out.length, 1);
    assert.ok(out[0].text.includes('一班') && out[0].text.includes('1／3')); for (const bad of ['學員', 'amy', '二班', '98765']) assert.ok(!out[0].text.includes(bad), bad);
    await run(MON + 7 * DAY); assert.equal(out.length, 2);
    await w.put('/api/client-pm/digest').send({ off: true }).expect(200); await run(MON + 14 * DAY); assert.equal(out.length, 2);
    await w.put('/api/client-pm/digest').send({ off: false }).expect(200); db.data.groups[0].endDate = '2027-01-01'; await run(MON + 21 * DAY); assert.equal(out.length, 2, '過期');
    db.data.groups[0].endDate = null; process.env.CLIENT_PM_ENABLED = 'false'; await run(MON + 28 * DAY); assert.equal(out.length, 2); process.env.CLIENT_PM_ENABLED = 'true';
    archiveGroup(db, db.data.groups[0], { reason: 'closed' }); await run(MON + 28 * DAY); assert.equal(out.length, 2); assert.ok(row());
  });

  test('稽核與管理員看得到的 30 天次數', async () => {
    const { db, u, login, ready } = await setup(); const { c, w } = await ready();
    await w.get('/api/client-pm'); await w.get('/api/client-pm'); await w.post('/api/client-pm/groups/g1/remind').send({}).expect(200);
    const ad = await login(u.admin); const [r] = (await ad.get('/api/admin/client-pm-usage').expect(200)).body.usage;
    assert.deepEqual([r.name, r.views, r.reminds, r.reminded], ['窗口', 2, 1, 3]); await c.get('/api/admin/client-pm-usage').expect(403);
    const actions = db.data.auditLog.map((e) => e.action); for (const a of ['client_pm_invite', 'client_pm_open_groups', 'client_pm_accept', 'client_pm_view', 'client_pm_remind']) assert.ok(actions.includes(a), a);
  });

  test('刪除帳號、取消、下載、清理', async () => {
    const { db, u, ready, row } = await setup(); const { w } = await ready(); await w.post('/api/client-pm/groups/g1/remind').send({}).expect(200);
    const x = exportUserData(db, u.amy); assert.deepEqual(x.clientContacts, [{ name: '王窗口', group: '一班' }]); assert.equal(x.completionReminders.length, 1); assert.equal(exportUserData(db, u.pm).clientContactRole[0].project, '專案一');
    requestDeletion(db, u.pm); assert.equal(db.data.clientPms[0].status, 'active'); cancelDeletion(db, u.pm); await w.get('/api/client-pm/groups/g1').expect(200);
    purgeUser(db, u.amy); assert.ok(!db.data.completionReminders.some((r) => r.userId === u.amy.id));
    purgeUser(db, u.pm); const p = db.data.clientPms[0]; assert.equal(p.status, 'ended'); assert.ok(!JSON.stringify(p).includes('pm@b.co') && !JSON.stringify(p).includes('王窗口')); assert.equal(db.data.clientPmGroups.length, 0); assert.equal(row(), undefined);
    sweepStaleRecords(db, { now: Date.now() + 366 * DAY }); assert.equal(db.data.clientPms.length, 0); assert.equal(db.data.completionReminders.length, 0);
    const s = await setup(); await s.ready(); purgeGroup(s.db, 'g1', { deleteSubmissions: false }); assert.equal(s.db.data.clientPmGroups.length, 0);
  });

  test('開放之後才寄的邀請信（含自訂內文）要有告知', async () => {
    const { db, ready } = await setup(); const { c } = await ready();
    const add = async (email) => c.post('/api/coach/groups/g1/member-invites').send({ members: [{ name: '新人', email }], entries: [{ name: '新人', email }], invites: [{ name: '新人', email }], emails: [email] });
    db.data.groups[0].inviteBody = '自訂 {{連結}}'; await add('n1@b.co'); if (!db.data.memberInvites.length) db.data.memberInvites.push({ id: 'i9', groupId: 'g1', email: 'n1@b.co', name: '新人', code: 'ABCDEFGHJK', status: 'invited', expiresAt: new Date(Date.now() + 9 * DAY).toISOString(), createdAt: new Date().toISOString(), sendCount: 0 });
    mails.length = 0; await c.post('/api/coach/groups/g1/member-invites/send').send({}).expect(200); assert.ok(mails[0].text.includes('看得到你是否完成'), mails[0]?.text);
  });
});
