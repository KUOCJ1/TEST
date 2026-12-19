import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { sweepStaleRecords } from '../src/lib/retention.js';
import { archivePurgeNotices, ARCHIVE_RETENTION_DAYS, purgeAtOf } from '../src/lib/groupArchive.js';

// A7：封存班級滿 1 年整筆刪除（作答含他評、會談、反思、邀請、班級本身）；學員帳號與其他班不受影響。
const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();
const T0 = Date.UTC(2027, 0, 1);

function seed(archivedAt = iso(T0)) {
  delete process.env.RETIRED_ASSESSMENT_IDS;
  const db = createDb(':memory:');
  const u = (id, name, extra = {}) => ({ id, name, email: `${id}@x.co`, role: 'user', createdAt: iso(T0), ...extra });
  db.data.users.push(u('s1', '學員甲'), u('s2', '學員乙'), u('s3', '別班學員'), u('coach', '教練', { role: 'coach' }));
  db.data.groups.push(
    { id: 'old', name: '客戶機密公司班', companyName: '某某股份有限公司', assessmentId: 'ai-competency', coachId: 'coach', memberIds: ['s1', 's2'], archivedAt, archivedReason: 'closed_by_coach', createdAt: iso(T0 - 90 * DAY) },
    { id: 'live', name: '進行中', assessmentId: 'ai-competency', coachId: 'coach', memberIds: ['s3'], createdAt: iso(T0) },
  );
  const sub = (id, userId, rateeId, raterType, groupId, extra = {}) => ({ id, userId, rateeId, raterType, groupId, assessmentId: 'ai-competency', phase: 'pre', createdAt: iso(T0), result: { total: 1 }, ...extra });
  db.data.submissions.push(sub('a1', 's1', 's1', 'self', 'old'), sub('a2', 's2', 's1', 'peer', 'old'), sub('c1', 's1', 's1', 'self', null, { surveyGroupId: 'old', assessmentId: 'ai-course-post' }), sub('b1', 's3', 's3', 'self', 'live'));
  db.data.raterComments = [{ id: 'rc1', submissionId: 'a2', rateeId: 's1' }, { id: 'rc2', submissionId: 'b1', rateeId: 's3' }];
  db.data.coachingSessions = [{ id: 'cs1', groupId: 'old', participantIds: ['s1'] }, { id: 'cs2', groupId: 'live', participantIds: ['s3'] }];
  db.data.sessionReflections = [{ id: 'r1', sessionId: 'cs1', userId: 's1' }, { id: 'r2', sessionId: 'cs2', userId: 's3' }];
  db.data.memberInvites = [{ id: 'mi1', groupId: 'old' }, { id: 'mi2', groupId: 'live' }];
  db.data.groupInvites = [{ id: 'gi1', groupId: 'old' }];
  db.data.raterInvites = [{ id: 'ri1', groupId: 'old' }, { id: 'ri2', groupId: 'live' }];
  db.data.goals = [{ id: 'goal1', userId: 's1', text: '學員自己的目標', assessmentId: 'ai-competency', createdAt: iso(T0) }];
  db.data.courseFollowUps = [{ id: 'f1', userId: 's1', groupId: 'old' }];
  return db;
}

describe('封存滿 1 年整筆刪除', () => {
  test('364 天不刪、365 天刪', () => {
    const db = seed();
    assert.equal(ARCHIVE_RETENTION_DAYS, 365);
    sweepStaleRecords(db, { now: T0 + 364 * DAY });
    assert.ok(db.data.groups.some((g) => g.id === 'old'), '364 天還在');
    assert.equal(db.data.submissions.length, 4);
    const removed = sweepStaleRecords(db, { now: T0 + 365 * DAY });
    assert.ok(!db.data.groups.some((g) => g.id === 'old'), '365 天刪除');
    assert.equal(removed.archivedGroups, 1);
  });

  test('刪除範圍：該班的作答（含他評與課後問卷）、會談、反思、邀請、他評文字回饋、課後追蹤；其他班與學員帳號、目標不動', () => {
    const db = seed();
    sweepStaleRecords(db, { now: T0 + 366 * DAY });
    assert.deepEqual(db.data.submissions.map((s) => s.id), ['b1']);
    assert.deepEqual(db.data.raterComments.map((c) => c.id), ['rc2']);
    assert.deepEqual(db.data.coachingSessions.map((s) => s.id), ['cs2']);
    assert.deepEqual(db.data.sessionReflections.map((r) => r.id), ['r2']);
    assert.deepEqual(db.data.memberInvites.map((i) => i.id), ['mi2']);
    assert.deepEqual(db.data.raterInvites.map((i) => i.id), ['ri2']);
    assert.equal(db.data.groupInvites.length, 0);
    assert.equal(db.data.courseFollowUps.length, 0);
    assert.deepEqual(db.data.groups.map((g) => g.id), ['live']);
    assert.equal(db.data.users.length, 4, '學員帳號不刪');
    assert.equal(db.data.goals.length, 1, '學員自己的目標不動');
  });

  test('沒封存的班不受影響（即使很久以前建立）；沒有 archivedAt 的不會被當成封存', () => {
    const db = seed();
    sweepStaleRecords(db, { now: T0 + 2000 * DAY });
    assert.ok(db.data.groups.some((g) => g.id === 'live'));
    assert.equal(purgeAtOf({ name: 'x' }), null);
  });

  test('稽核紀錄 purge_archived_group：只記各類筆數，不含班名、公司或個人資料', () => {
    const db = seed();
    sweepStaleRecords(db, { now: T0 + 365 * DAY });
    const e = db.data.auditLog.find((x) => x.action === 'purge_archived_group');
    assert.ok(e); assert.equal(e.actor, 'system'); assert.equal(e.groupId, 'old'); assert.equal(e.reason, 'closed_by_coach');
    assert.equal(e.submissions, 3); assert.equal(e.sessions, 1); assert.equal(e.reflections, 1); assert.equal(e.members, 2);
    const text = JSON.stringify(e);
    for (const banned of ['客戶機密公司班', '某某股份有限公司', '學員甲', 's1@x.co']) assert.ok(!text.includes(banned), banned);
  });

  test('再跑一次不會重複刪除或重複記稽核', () => {
    const db = seed();
    sweepStaleRecords(db, { now: T0 + 365 * DAY });
    sweepStaleRecords(db, { now: T0 + 366 * DAY });
    assert.equal(db.data.auditLog.filter((x) => x.action === 'purge_archived_group').length, 1);
  });
});

describe('刪除前 30 天的提示與管理後台顯示', () => {
  test('剩 30 天內才出現在提示；預計刪除日 = 封存日 + 365 天', () => {
    const db = seed();
    assert.deepEqual(archivePurgeNotices(db, T0 + 334 * DAY), []);
    const n = archivePurgeNotices(db, T0 + 335 * DAY);
    assert.equal(n.length, 1); assert.equal(n[0].id, 'old'); assert.equal(n[0].daysLeft, 30);
    assert.equal(n[0].purgeOn, iso(T0 + 365 * DAY));
    assert.equal(archivePurgeNotices(db, T0 + 364 * DAY)[0].daysLeft, 1);
  });

  test('系統狀態頁帶 archivePurge；封存班級清單每列帶 purgeOn（預計刪除日）', async () => {
    const now = Date.now();
    const db = seed(iso(now - 340 * DAY));
    const pw = await hashPassword('abcdef12');
    db.data.users.push({ id: randomUUID(), name: '管理員', email: 'adm@x.co', role: 'admin', passwordHash: pw, createdAt: iso(now) });
    const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
    const a = request.agent(app); await a.post('/api/auth/login').send({ email: 'adm@x.co', password: 'abcdef12' });
    const st = (await a.get('/api/admin/system-status')).body;
    assert.equal(st.archivePurge.length, 1); assert.ok(st.archivePurge[0].daysLeft <= 30 && st.archivePurge[0].daysLeft >= 24);
    const list = (await a.get('/api/admin/archived-groups')).body.groups;
    assert.equal(list[0].purgeOn, iso(Date.parse(iso(now - 340 * DAY)) + 365 * DAY));
  });
});
