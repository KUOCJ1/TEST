import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { exportUserData, requestDeletion, cancelDeletion, purgeUser } from '../src/lib/accountDeletion.js';
import { sweepStaleRecords } from '../src/lib/retention.js';

// C3-3：企業面談紀錄。只有管理員；掛在企業作答底下；隨作答刪除與保存；不在下載資料裡。
const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();
const SECRET = '面談紀錄：老闆其實擔心的是資安，不是預算（機密）';
const BASE = '/api/admin/company-maturity';

async function setup() {
  const db = createDb(':memory:');
  const pw = await hashPassword('abcdef12');
  const mk = (name, role) => ({ id: randomUUID(), name, email: `${name}@b.co`, role, passwordHash: pw, createdAt: iso(Date.now()), profile: { company: 'X', title: 'Y' } });
  const admin = mk('admin', 'admin'); const coach = mk('coach', 'coach'); const boss = mk('boss', 'user'); const other = mk('other', 'user');
  db.data.users.push(admin, coach, boss, other);
  const now = Date.now();
  const resp = (id, userId, over = {}) => ({ id, userId, status: 'submitted', version: 'full', startedAt: iso(now - DAY), submittedAt: iso(now - DAY), g1: 'x', p1: '10-50人', p2: '製造', answers: {}, n: {}, ...over });
  db.data.companyMaturityResponses = [resp('r1', boss.id), resp('r2', other.id), resp('draft', boss.id, { status: 'draft', submittedAt: undefined })];
  db.data.companyMeetingNotes = [];
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const login = async (u) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }); return ag; };
  return { db, app, admin, coach, boss, other, login, now };
}
const post = (ag, id, body) => ag.post(`${BASE}/responses/${id}/meetings`).send(body);

describe('企業面談紀錄：管理員的新增、列出、修改、刪除', () => {
  test('建立後列出（最近的面談在最前面）；回應只有紀錄本身的欄位', async () => {
    const { admin, login } = await setup();
    const ag = await login(admin);
    const a = await post(ag, 'r1', { meetingDate: '2027-01-10T04:00:00Z', notes: '第一次面談', nextFocus: '資安' }).expect(201);
    await post(ag, 'r1', { meetingDate: '2027-02-10T04:00:00Z', notes: `  ${SECRET}  `, nextFocus: '' }).expect(201);
    assert.deepEqual(Object.keys(a.body.meeting).sort(), ['createdAt', 'id', 'meetingDate', 'nextFocus', 'notes', 'responseId', 'updatedAt']);
    const list = (await ag.get(`${BASE}/responses/r1/meetings`).expect(200)).body.meetings;
    assert.deepEqual(list.map((m) => m.notes), [SECRET, '第一次面談']);
    assert.equal(list[1].nextFocus, '資安');
    assert.deepEqual((await ag.get(`${BASE}/responses/r2/meetings`).expect(200)).body.meetings, [], '別份作答的紀錄不會混進來');
  });

  test('修改：只改有傳的欄位；沒變不寫稽核；改成兩欄都空回 400；不存在 404', async () => {
    const { admin, db, login } = await setup();
    const ag = await login(admin);
    const id = (await post(ag, 'r1', { meetingDate: '2027-01-10T04:00:00Z', notes: '原本', nextFocus: '原焦點' })).body.meeting.id;
    const r = await ag.patch(`${BASE}/meetings/${id}`).send({ notes: '改過了' }).expect(200);
    assert.equal(r.body.meeting.notes, '改過了');
    assert.equal(r.body.meeting.nextFocus, '原焦點');
    assert.ok(r.body.meeting.updatedAt);
    const before = db.data.auditLog.filter((e) => e.action === 'companyMaturity.meetingUpdate').length;
    await ag.patch(`${BASE}/meetings/${id}`).send({ notes: '改過了' }).expect(200);
    assert.equal(db.data.auditLog.filter((e) => e.action === 'companyMaturity.meetingUpdate').length, before, '內容沒變不重複記');
    assert.equal((await ag.patch(`${BASE}/meetings/${id}`).send({ notes: '', nextFocus: '' })).status, 400);
    assert.equal((await ag.patch(`${BASE}/meetings/${id}`).send({ meetingDate: 'nope' })).status, 400);
    assert.equal((await ag.patch(`${BASE}/meetings/${randomUUID()}`).send({ notes: 'x' })).status, 404);
  });

  test('刪除一筆；刪不存在的 404', async () => {
    const { admin, login } = await setup();
    const ag = await login(admin);
    const id = (await post(ag, 'r1', { meetingDate: '2027-01-10T04:00:00Z', notes: 'x' })).body.meeting.id;
    await ag.delete(`${BASE}/meetings/${id}`).expect(200);
    assert.deepEqual((await ag.get(`${BASE}/responses/r1/meetings`)).body.meetings, []);
    assert.equal((await ag.delete(`${BASE}/meetings/${id}`)).status, 404);
  });

  test('驗證：日期必填、至少填一項、長度上限 4,000／500 不默默截斷、非字串 400；草稿與不存在的作答 404', async () => {
    const { admin, login } = await setup();
    const ag = await login(admin);
    const d = '2027-01-10T04:00:00Z';
    assert.equal((await post(ag, 'r1', { notes: 'x' })).status, 400);
    assert.equal((await post(ag, 'r1', { meetingDate: 'nope', notes: 'x' })).status, 400);
    assert.equal((await post(ag, 'r1', { meetingDate: d })).status, 400);
    assert.equal((await post(ag, 'r1', { meetingDate: d, notes: '   ', nextFocus: '  ' })).status, 400);
    assert.equal((await post(ag, 'r1', { meetingDate: d, notes: '字'.repeat(4001) })).status, 400);
    assert.equal((await post(ag, 'r1', { meetingDate: d, nextFocus: '字'.repeat(501) })).status, 400);
    assert.equal((await post(ag, 'r1', { meetingDate: d, notes: 123 })).status, 400);
    assert.equal((await post(ag, 'r1', { meetingDate: d, notes: '字'.repeat(4000), nextFocus: '字'.repeat(500) })).status, 201);
    assert.equal((await post(ag, 'draft', { meetingDate: d, notes: 'x' })).status, 404);
    assert.equal((await post(ag, 'nope', { meetingDate: d, notes: 'x' })).status, 404);
    assert.equal((await ag.get(`${BASE}/responses/draft/meetings`)).status, 404);
  });

  test('同一份作答最多 200 筆', async () => {
    const { admin, db, login, now } = await setup();
    db.data.companyMeetingNotes = Array.from({ length: 200 }, (_, i) => ({ id: `n${i}`, responseId: 'r1', meetingDate: iso(now), notes: 'x', nextFocus: '', createdAt: iso(now) }));
    assert.equal((await post(await login(admin), 'r1', { meetingDate: iso(now), notes: 'x' })).status, 409);
  });

  test('稽核：只記哪一份作答、哪一筆、改了哪些欄位，不記面談內容', async () => {
    const { admin, db, login } = await setup();
    const ag = await login(admin);
    const id = (await post(ag, 'r1', { meetingDate: '2027-01-10T04:00:00Z', notes: SECRET, nextFocus: '機密焦點' })).body.meeting.id;
    await ag.patch(`${BASE}/meetings/${id}`).send({ notes: `${SECRET}（補充）` }).expect(200);
    await ag.delete(`${BASE}/meetings/${id}`).expect(200);
    const actions = db.data.auditLog.map((e) => e.action);
    for (const a of ['companyMaturity.meetingCreate', 'companyMaturity.meetingUpdate', 'companyMaturity.meetingDelete']) assert.ok(actions.includes(a), a);
    const dump = JSON.stringify(db.data.auditLog);
    assert.ok(!dump.includes('老闆其實擔心') && !dump.includes('機密焦點'));
    assert.deepEqual(db.data.auditLog.find((e) => e.action === 'companyMaturity.meetingUpdate').fields, ['notes']);
  });
});

describe('企業面談紀錄：只有管理員', () => {
  test('填答者本人、教練、未登入，打任何一個面談紀錄端點都被擋（401／403），讀不到也寫不進去', async () => {
    const { boss, coach, admin, login, app, db } = await setup();
    const id = (await post(await login(admin), 'r1', { meetingDate: '2027-01-10T04:00:00Z', notes: SECRET })).body.meeting.id;
    for (const who of [boss, coach]) {
      const ag = await login(who);
      for (const call of [
        () => ag.get(`${BASE}/responses/r1/meetings`),
        () => post(ag, 'r1', { meetingDate: '2027-01-10T04:00:00Z', notes: '偷寫' }),
        () => ag.patch(`${BASE}/meetings/${id}`).send({ notes: '偷改' }),
        () => ag.delete(`${BASE}/meetings/${id}`),
      ]) assert.equal((await call()).status, 403, `${who.name} 應該被擋`);
    }
    for (const call of [() => request(app).get(`${BASE}/responses/r1/meetings`), () => request(app).delete(`${BASE}/meetings/${id}`)]) assert.equal((await call()).status, 401);
    assert.equal(db.data.companyMeetingNotes.length, 1);
    assert.equal(db.data.companyMeetingNotes[0].notes, SECRET, '被擋下的請求沒有改到內容');
  });

  test('填答者自己的報告與作答狀態裡沒有面談紀錄', async () => {
    const { boss, admin, login } = await setup();
    await post(await login(admin), 'r1', { meetingDate: '2027-01-10T04:00:00Z', notes: SECRET, nextFocus: '機密焦點' });
    const ag = await login(boss);
    for (const path of ['/api/company-maturity/me', '/api/company-maturity/results/r1']) {
      const r = await ag.get(path);
      const text = JSON.stringify(r.body);
      assert.ok(!text.includes('老闆其實擔心') && !text.includes('機密焦點') && !/meeting|nextFocus/i.test(text), path);
    }
  });

  test('「下載我的資料」不含面談紀錄（但含自己的作答）', async () => {
    const { boss, admin, db, login } = await setup();
    await post(await login(admin), 'r1', { meetingDate: '2027-01-10T04:00:00Z', notes: SECRET, nextFocus: '機密焦點' });
    const dump = JSON.stringify(exportUserData(db, db.data.users.find((u) => u.id === boss.id)));
    assert.ok(dump.includes('companyMaturity'), '自己的企業作答還在下載檔裡');
    assert.ok(!dump.includes('老闆其實擔心') && !dump.includes('機密焦點') && !/meeting/i.test(dump));
  });
});

describe('企業面談紀錄：隨作答刪除與保存', () => {
  const seed = async () => {
    const s = await setup();
    const ag = await s.login(s.admin);
    await post(ag, 'r1', { meetingDate: '2027-01-10T04:00:00Z', notes: 'boss 的紀錄' });
    await post(ag, 'r1', { meetingDate: '2027-02-10T04:00:00Z', notes: 'boss 的第二筆' });
    await post(ag, 'r2', { meetingDate: '2027-01-10T04:00:00Z', notes: 'other 的紀錄' });
    return { ...s, ag };
  };

  test('管理員刪除作答：底下的紀錄一起刪（只刪這份的）；稽核記筆數', async () => {
    const { db, ag } = await seed();
    await ag.delete(`${BASE}/responses/r1`).expect(200);
    assert.deepEqual(db.data.companyMeetingNotes.map((n) => n.notes), ['other 的紀錄']);
    assert.equal(db.data.auditLog.find((e) => e.action === 'companyMaturity.delete').meetingsRemoved, 2);
  });

  test('申請刪除帳號：作答與紀錄一起搬進寬限期保管（管理員看不到）；取消刪除一起搬回', async () => {
    const { db, boss, ag } = await seed();
    const user = db.data.users.find((u) => u.id === boss.id);
    requestDeletion(db, user);
    assert.deepEqual(db.data.companyMeetingNotes.map((n) => n.notes), ['other 的紀錄'], '寬限期內 boss 的紀錄不在正式資料裡');
    assert.equal((await ag.get(`${BASE}/responses/r1/meetings`)).status, 404, '作答不在了，紀錄也讀不到');
    assert.equal(user.deletionHold.companyMeetingNotes.length, 2);
    cancelDeletion(db, user);
    assert.equal(db.data.companyMeetingNotes.length, 3);
    assert.equal((await ag.get(`${BASE}/responses/r1/meetings`).expect(200)).body.meetings.length, 2);
  });

  test('帳號到期永久刪除：作答與紀錄都不留；別人的不受影響；就算沒走過寬限期也不留孤兒紀錄', async () => {
    const { db, boss } = await seed();
    const user = db.data.users.find((u) => u.id === boss.id);
    requestDeletion(db, user);
    purgeUser(db, user);
    assert.deepEqual(db.data.companyMeetingNotes.map((n) => n.notes), ['other 的紀錄']);
    assert.ok(!JSON.stringify(db.data).includes('boss 的'), '資料庫裡不再有 boss 的紀錄');
    // 直接 purge（沒有先申請刪除）
    const s2 = await seed();
    purgeUser(s2.db, s2.db.data.users.find((u) => u.id === s2.boss.id));
    assert.deepEqual(s2.db.data.companyMeetingNotes.map((n) => n.notes), ['other 的紀錄']);
    assert.ok(!s2.db.data.companyMaturityResponses.some((r) => r.userId === s2.boss.id));
  });

  test('定期清理：已送出滿 2 年的作答被清掉時，底下的紀錄一起清；還在保存期內的不動', async () => {
    const { db, now } = await seed();
    db.data.companyMaturityResponses.find((r) => r.id === 'r1').submittedAt = iso(now - 800 * DAY);
    const removed = sweepStaleRecords(db, { now });
    assert.equal(removed.companyMeetingNotes, 2);
    assert.ok(!db.data.companyMaturityResponses.some((r) => r.id === 'r1'));
    assert.deepEqual(db.data.companyMeetingNotes.map((n) => n.notes), ['other 的紀錄']);
    assert.equal(sweepStaleRecords(db, { now }).companyMeetingNotes, undefined, '再跑一次沒有東西可清');
  });
});
