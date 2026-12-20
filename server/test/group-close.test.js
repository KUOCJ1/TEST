import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { closableGroups } from '../src/lib/coachWorkbench.js';

// A2：教練「刪除班別」改成「結案並封存」；管理員可解除封存（只限教練結案）與真刪除（要先封存）。
const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();

async function setup() {
  delete process.env.RETIRED_ASSESSMENT_IDS;
  const db = createDb(':memory:');
  const pw = await hashPassword('abcdef12');
  const mk = (name, role) => ({ id: randomUUID(), name, email: `${name}@b.co`, role, passwordHash: pw, createdAt: iso(Date.now()), profile: { company: 'X', title: 'Y' } });
  const admin = mk('admin', 'admin'); const coach = mk('coach', 'coach'); const other = mk('othercoach', 'coach'); const stu = mk('stu', 'user'); const stu2 = mk('stu2', 'user');
  db.data.users.push(admin, coach, other, stu, stu2);
  const now = Date.now();
  db.data.groups.push(
    { id: 'g1', name: '結案班', companyName: '某公司', assessmentId: 'ai-competency', coachId: coach.id, coachName: 'coach', memberIds: [stu.id, stu2.id], joinCode: 'CLOSE001', startDate: iso(now - 90 * DAY), endDate: iso(now - 40 * DAY), createdAt: iso(now - 100 * DAY) },
    { id: 'g2', name: '另一班', assessmentId: 'ai-competency', coachId: coach.id, coachName: 'coach', memberIds: [], startDate: iso(now - 20 * DAY), endDate: iso(now + 20 * DAY), createdAt: iso(now - 30 * DAY) },
  );
  db.data.submissions.push(
    { id: 'sub1', userId: stu.id, userName: 'stu', rateeId: stu.id, raterType: 'self', groupId: 'g1', assessmentId: 'ai-competency', phase: 'pre', createdAt: iso(now - 60 * DAY), result: { total: 100, maxScore: 192, percent: 50, level: { badge: 'x' }, dimensions: [] }, answers: {} },
    { id: 'sub2', userId: stu2.id, userName: 'stu2', rateeId: stu2.id, raterType: 'self', groupId: 'g1', assessmentId: 'ai-competency', phase: 'pre', createdAt: iso(now - 60 * DAY), result: { total: 120, maxScore: 192, percent: 60, level: { badge: 'x' }, dimensions: [] }, answers: {} },
  );
  db.data.coachingSessions = [{ id: 'cs1', groupId: 'g1', coachId: coach.id, title: '會談', type: 'one-on-one', sessionDate: iso(now - 50 * DAY), dueAt: iso(now - 47 * DAY), participantIds: [stu.id], remindedIds: [], createdAt: iso(now - 51 * DAY) }];
  db.data.sessionReflections = [{ id: 'sr1', sessionId: 'cs1', userId: stu.id, createdAt: iso(now - 48 * DAY) }];
  db.data.memberInvites = [{ id: 'mi1', groupId: 'g1', email: 'new@b.co', code: 'MCODE', createdAt: iso(now), expiresAt: iso(now + 14 * DAY) }];
  db.data.groupInvites = [{ id: 'gi1', groupId: 'g1', userId: stu.id, status: 'pending', createdAt: iso(now) }];
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const login = async (u) => { const a = request.agent(app); await a.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }); return a; };
  return { db, app, admin, coach, other, stu, login, now };
}

describe('教練結案並封存', () => {
  test('close-summary 列出成員、作答、會談、未完成邀請的筆數', async () => {
    const { coach, login } = await setup();
    const s = (await (await login(coach)).get('/api/coach/groups/g1/close-summary')).body.summary;
    assert.deepEqual(s, { lastClientReportAt: null, members: 2, submissions: 2, sessions: 1, openInvites: 2 });
  });

  test('DELETE 改成封存（closed_by_coach）：資料全部保留、報到碼與邀請失效、教練列表不再出現、稽核記一筆', async () => {
    const { db, coach, login } = await setup();
    const c = await login(coach);
    const res = await c.delete('/api/coach/groups/g1');
    assert.equal(res.status, 200);
    assert.equal(res.body.archived, true);
    const g = db.data.groups.find((x) => x.id === 'g1');
    assert.ok(g.archivedAt); assert.equal(g.archivedReason, 'closed_by_coach'); assert.equal(g.joinCode, null);
    assert.equal(db.data.submissions.length, 2); assert.equal(db.data.coachingSessions.length, 1); assert.equal(db.data.sessionReflections.length, 1);
    assert.equal(db.data.memberInvites[0].status, 'revoked'); assert.equal(db.data.groupInvites[0].status, 'void');
    assert.deepEqual((await c.get('/api/coach/groups')).body.groups.map((x) => x.id), ['g2']);
    const log = db.data.auditLog.filter((e) => e.action === 'archive_group');
    assert.equal(log.length, 1); assert.equal(log[0].reason, 'closed_by_coach'); assert.equal(log[0].actor, coach.id);
    assert.equal((await c.delete('/api/coach/groups/g1')).status, 409); // 已封存
    assert.equal((await c.get('/api/coach/groups/g1')).status, 409);
  });

  test('別的教練不能替別人結案；不存在回 404', async () => {
    const { other, login } = await setup();
    const o = await login(other);
    assert.equal((await o.delete('/api/coach/groups/g1')).status, 403);
    assert.equal((await o.delete('/api/coach/groups/nope')).status, 404);
  });

  test('「可以結案了」：截止後滿 30 天且沒有待辦才提示；封存後不再提示', async () => {
    const { db, coach, login, now } = await setup();
    // g1 截止 40 天前，但成員沒作答完（stu 有作答、stu2 有作答→都完成）；未寫評語會有待辦
    assert.deepEqual(closableGroups(db, coach, now).map((g) => g.id), [], '還有「未寫評語」待辦就不提示');
    for (const s of db.data.submissions) s.comments = [{ id: randomUUID(), coachId: coach.id, text: '好' }];
    const list = closableGroups(db, coach, now);
    assert.deepEqual(list.map((g) => g.id), ['g1']);
    assert.ok(list[0].endedDaysAgo >= 39);
    assert.ok(!closableGroups(db, coach, now - 20 * DAY).some((g) => g.id === 'g1'), '截止後不到 30 天不提示');
    const wb = (await (await login(coach)).get('/api/coach/workbench')).body;
    assert.deepEqual(wb.closable.map((g) => g.id), ['g1']);
    await (await login(coach)).delete('/api/coach/groups/g1');
    assert.deepEqual(closableGroups(db, coach, now), []);
  });
});

describe('管理員：解除封存與真刪除', () => {
  test('解除封存：教練結案的班可以；題庫下架的班不行；非管理員 403', async () => {
    const { db, admin, coach, login } = await setup();
    const c = await login(coach); const a = await login(admin);
    await c.delete('/api/coach/groups/g1');
    assert.equal((await c.post('/api/admin/groups/g1/unarchive')).status, 403);
    assert.equal((await a.post('/api/admin/groups/g1/unarchive')).status, 200);
    const g = db.data.groups.find((x) => x.id === 'g1');
    assert.equal(g.archivedAt, undefined); assert.equal(g.joinCode, null, '報到碼不復原');
    assert.equal((await c.get('/api/coach/groups/g1')).status, 200);
    g.archivedAt = iso(Date.now()); g.archivedReason = 'retired_assessment';
    const r = await a.post('/api/admin/groups/g1/unarchive');
    assert.equal(r.status, 409); assert.equal(r.body.code, 'CANNOT_UNARCHIVE');
    const list = (await a.get('/api/admin/archived-groups')).body.groups;
    assert.equal(list[0].canUnarchive, false);
  });

  test('真刪除：沒封存不能刪；封存後刪除會連動清掉會談、反思、邀請，作答保留且班級關聯改 null；稽核記各類筆數', async () => {
    const { db, admin, coach, login } = await setup();
    const a = await login(admin); const c = await login(coach);
    assert.equal((await a.delete('/api/admin/groups/g1')).body.code, 'NOT_ARCHIVED');
    await c.delete('/api/coach/groups/g1');
    assert.equal((await c.delete('/api/admin/groups/g1')).status, 403);
    const res = await a.delete('/api/admin/groups/g1');
    assert.equal(res.status, 200);
    assert.ok(!db.data.groups.some((g) => g.id === 'g1'));
    assert.equal(db.data.coachingSessions.length, 0); assert.equal(db.data.sessionReflections.length, 0);
    assert.equal(db.data.memberInvites.length, 0); assert.equal(db.data.groupInvites.length, 0);
    assert.equal(db.data.submissions.length, 2, '作答保留');
    assert.ok(db.data.submissions.every((s) => s.groupId === null));
    assert.ok(db.data.users.some((u) => u.id === db.data.submissions[0].userId), '學員帳號不動');
    const log = db.data.auditLog.find((e) => e.action === 'delete_group');
    assert.equal(log.sessions, 1); assert.equal(log.reflections, 1); assert.equal(log.submissionsUnlinked, 2);
    assert.ok(db.data.groups.some((g) => g.id === 'g2'), '其他班不受影響');
  });
});

describe('結案前的報告檢查（C2）：report-export 記下最後產出時間，close-summary 回傳客戶版報告的最後時間', () => {
  test('沒產出過 → lastClientReportAt 為 null；按下客戶版列印後有時間；教練版與 360° 批次不算客戶版', async () => {
    const { coach, login } = await setup();
    const a = await login(coach);
    const sum = async () => (await a.get('/api/coach/groups/g1/close-summary')).body.summary;
    assert.equal((await sum()).lastClientReportAt, null);

    await a.post('/api/coach/groups/g1/report-export').send({ kind: 'coach' }).expect(200);
    await a.post('/api/coach/groups/g1/report-export').send({ count: 5 }).expect(200); // 舊前端沒帶 kind＝360° 批次
    assert.equal((await sum()).lastClientReportAt, null, '教練版與 360° 批次不是客戶版報告');

    const before = Date.now();
    await a.post('/api/coach/groups/g1/report-export').send({ kind: 'client' }).expect(200);
    const t = (await sum()).lastClientReportAt;
    assert.ok(t && new Date(t).getTime() >= before - 1000, `客戶版時間應該是剛剛：${t}`);
  });

  test('羅盤班級組織診斷（diagnosis）也算客戶版報告，取兩者較晚的時間', async () => {
    const { coach, login, db } = await setup();
    const a = await login(coach);
    const g = db.data.groups.find((x) => x.id === 'g1');
    g.reportExports = { client: { at: '2026-01-01T00:00:00.000Z' } };
    db.persist();
    await a.post('/api/coach/groups/g1/report-export').send({ kind: 'diagnosis' }).expect(200);
    const t = (await a.get('/api/coach/groups/g1/close-summary')).body.summary.lastClientReportAt;
    assert.ok(new Date(t).getTime() > new Date('2026-01-02').getTime(), '診斷報告比舊的客戶版晚');
  });

  test('不認得的報告類型回 400；別班的教練回 403；紀錄只有時間，沒有個人資料；稽核留下 export_group_report', async () => {
    const { coach, other, login, db } = await setup();
    const a = await login(coach);
    await a.post('/api/coach/groups/g1/report-export').send({ kind: 'whatever' }).expect(400);
    await (await login(other)).post('/api/coach/groups/g1/report-export').send({ kind: 'client' }).expect(403);
    assert.equal(db.data.groups.find((x) => x.id === 'g1').reportExports, undefined, '被拒絕的請求不留紀錄');
    await a.post('/api/coach/groups/g1/report-export').send({ kind: 'client' }).expect(200);
    const g = db.data.groups.find((x) => x.id === 'g1');
    assert.deepEqual(Object.keys(g.reportExports.client), ['at']);
    const hit = db.data.auditLog.filter((e) => e.action === 'export_group_report');
    assert.equal(hit.length, 1);
    assert.equal(hit[0].kind, 'client');
    assert.equal(hit[0].groupId, 'g1');
  });

  test('封存後再打 report-export 回 409（班級唯讀，不能再產報告）', async () => {
    const { coach, login } = await setup();
    const a = await login(coach);
    await a.delete('/api/coach/groups/g1').expect(200);
    await a.post('/api/coach/groups/g1/report-export').send({ kind: 'client' }).expect(409);
  });
});
