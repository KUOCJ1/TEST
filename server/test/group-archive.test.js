import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { syncRetiredAssessments } from '../src/lib/retired.js';
import { archiveRetiredGroups, isArchived, ARCHIVE_REASON_RETIRED } from '../src/lib/groupArchive.js';
import { findGroupByJoinCode } from '../src/lib/joinCode.js';
import { sendGroupDeadlineReminders, sendRaterNudges, sendNoGoalNudges } from '../src/lib/autoReminders.js';
import { sendDueCourseFollowUps, sendFollowUpNudges } from '../src/lib/courseFollowUp.js';
import { sendReflectionReminders } from '../src/lib/notifications.js';
import { sendPulseRaterReminders } from '../src/lib/pulse360.js';
import { sweepStaleRecords } from '../src/lib/retention.js';
import { exportUserData } from '../src/lib/accountDeletion.js';
import { buildWorkbench } from '../src/lib/coachWorkbench.js';

// 班級封存（2026-12-19）：題庫下架 → 用到它的班級自動封存（資料保留、唯讀、停止寄信）。

const JWT_SECRET = 'test-secret-please-change';
const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();

async function setup() {
  process.env.RETIRED_ASSESSMENT_IDS = 'leadership-9d,leadership-360-70';
  const db = createDb(':memory:');
  const pw = await hashPassword('abcdef12');
  const mk = (name, role) => ({ id: randomUUID(), name, email: `${name}@b.co`, role, passwordHash: pw, createdAt: iso(Date.now()), profile: { company: 'X', title: 'Y' } });
  const admin = mk('admin', 'admin'); const coach = mk('coach', 'coach'); const stu = mk('stu', 'user'); const peer = mk('peer', 'user'); const other = mk('other', 'user'); const late = mk('late', 'user');
  db.data.users.push(admin, coach, stu, peer, other, late);
  const now = Date.now();
  const old = { id: 'g-old', name: '舊客戶班', companyName: '某公司', assessmentId: 'leadership-9d', coachId: coach.id, coachName: 'coach', memberIds: [stu.id, peer.id], joinCode: 'OLDCODE1', autoRemind: true, startDate: iso(now - 30 * DAY), endDate: iso(now + 30 * DAY), extraAssessmentIds: [], createdAt: iso(now - 60 * DAY) };
  const live = { id: 'g-live', name: '進行中的班', companyName: '別家', assessmentId: 'ai-competency', coachId: coach.id, coachName: 'coach', memberIds: [other.id, late.id], joinCode: 'LIVECODE', autoRemind: true, startDate: iso(now - 5 * DAY), endDate: iso(now + 30 * DAY), createdAt: iso(now - 10 * DAY) };
  db.data.groups.push(old, live);
  const sub = (id, userId, rateeId, raterType, groupId, assessmentId = 'leadership-9d') => ({ id, userId, userName: userId, rateeId, raterType, groupId, assessmentId, phase: 'pre', createdAt: iso(now - 10 * DAY), result: { total: 300, maxScore: 450, percent: 66, level: { badge: 'x' }, dimensions: [] }, answers: {} });
  db.data.submissions.push(sub('s-self', stu.id, stu.id, 'self', 'g-old'), sub('s-peer', peer.id, stu.id, 'peer', 'g-old'), sub('s-live', other.id, other.id, 'self', 'g-live', 'ai-competency'));
  db.data.raterInvites = [
    { id: 'ri-open', groupId: 'g-old', assessmentId: 'leadership-9d', rateeId: stu.id, raterUserId: peer.id, raterType: 'peer', status: 'active', usedPhases: [], createdAt: iso(now - 5 * DAY) },
    { id: 'ri-used', groupId: 'g-old', assessmentId: 'leadership-9d', rateeId: stu.id, raterUserId: other.id, raterType: 'subordinate', usedPhases: ['pre'], createdAt: iso(now - 5 * DAY) },
  ];
  db.data.memberInvites = [{ id: 'mi1', groupId: 'g-old', email: 'new@b.co', code: 'MEMBERCODE', createdAt: iso(now), expiresAt: iso(now + 14 * DAY) }];
  db.data.groupInvites = [{ id: 'gi1', groupId: 'g-old', userId: other.id, status: 'pending', createdAt: iso(now) }];
  const app = createApp({ db, jwtSecret: JWT_SECRET });
  const login = async (u) => { const a = request.agent(app); await a.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }); return a; };
  return { db, app, admin, coach, stu, peer, other, login, now };
}

describe('班級封存：題庫下架時自動封存', () => {
  afterEach(() => { delete process.env.RETIRED_ASSESSMENT_IDS; });

  test('createApp 時封存用到下架題庫的班級（reason＝retired_assessment）；其他班不受影響；資料全部保留', async () => {
    const { db } = await setup();
    const old = db.data.groups.find((g) => g.id === 'g-old'); const live = db.data.groups.find((g) => g.id === 'g-live');
    assert.ok(old.archivedAt);
    assert.equal(old.archivedReason, ARCHIVE_REASON_RETIRED);
    assert.equal(isArchived(live), false);
    assert.equal(live.joinCode, 'LIVECODE');
    assert.deepEqual(old.memberIds.length, 2);
    assert.equal(db.data.submissions.length, 3); // 作答、他評全部保留
  });

  test('以 .env 為準、不寫死題庫 id：只下架 leadership-360-70 時，L9D 的班不封存', async () => {
    process.env.RETIRED_ASSESSMENT_IDS = 'leadership-360-70';
    const db = createDb(':memory:');
    db.data.groups.push({ id: 'g9', name: 'L9D 班', assessmentId: 'leadership-9d', memberIds: [] }, { id: 'g70', name: '70 題班', assessmentId: 'leadership-360-70', memberIds: [] });
    syncRetiredAssessments(db);
    assert.equal(isArchived(db.data.groups.find((g) => g.id === 'g9')), false);
    assert.equal(isArchived(db.data.groups.find((g) => g.id === 'g70')), true);
  });

  test('封存當下：報到碼、成員邀請、班級邀請失效；未完成的他評邀請改為「已取消」，已完成的不動', async () => {
    const { db } = await setup();
    assert.equal(db.data.groups.find((g) => g.id === 'g-old').joinCode, null);
    assert.equal(findGroupByJoinCode(db, 'OLDCODE1'), null);
    assert.equal(findGroupByJoinCode(db, 'LIVECODE')?.id, 'g-live');
    const open = db.data.raterInvites.find((i) => i.id === 'ri-open');
    assert.equal(open.status, 'cancelled'); assert.equal(open.cancelledReason, 'group_archived');
    assert.equal(db.data.raterInvites.find((i) => i.id === 'ri-used').status, undefined);
    assert.equal(db.data.memberInvites[0].status, 'revoked');
    assert.equal(db.data.groupInvites[0].status, 'void');
  });

  test('稽核紀錄：archive_group、actor=system、附 reason；重跑不重複封存也不重複記', async () => {
    const { db } = await setup();
    const logs = db.data.auditLog.filter((e) => e.action === 'archive_group');
    assert.equal(logs.length, 1);
    assert.equal(logs[0].actor, 'system'); assert.equal(logs[0].reason, 'retired_assessment'); assert.equal(logs[0].groupId, 'g-old');
    const again = archiveRetiredGroups(db, new Set(['leadership-9d']));
    assert.deepEqual(again.archived, []);
    assert.equal(db.data.auditLog.filter((e) => e.action === 'archive_group').length, 1);
  });

  test('之後題庫不再下架也不會自動解除封存（沒有解除封存功能）', async () => {
    const { db } = await setup();
    syncRetiredAssessments(db, {}); // 空的 .env
    assert.ok(db.data.groups.find((g) => g.id === 'g-old').archivedAt);
  });
});

describe('班級封存：後端擋下（409 GROUP_ARCHIVED）', () => {
  beforeEach(() => {});
  afterEach(() => { delete process.env.RETIRED_ASSESSMENT_IDS; });

  const COACH_ROUTES = [
    ['get', '/api/coach/groups/g-old'], ['get', '/api/coach/groups/g-old/course-survey'],
    ['put', '/api/coach/groups/g-old/exclusions'], ['delete', '/api/coach/groups/g-old/invites/x'],
    ['put', '/api/coach/groups/g-old'], ['post', '/api/coach/groups/g-old/publish'], ['delete', '/api/coach/groups/g-old/publish'],
    ['post', '/api/coach/groups/g-old/join-code'], ['delete', '/api/coach/groups/g-old/join-code'],
    ['post', '/api/coach/groups/g-old/remind'], ['post', '/api/coach/groups/g-old/remind-goals'], ['post', '/api/coach/groups/g-old/remind-raters'],
    ['post', '/api/coach/groups/g-old/report-export'], ['post', '/api/coach/groups/g-old/roster'],
    ['post', '/api/coach/groups/g-old/member-invites/mi1/regenerate'], ['delete', '/api/coach/groups/g-old/member-invites/mi1'], ['post', '/api/coach/groups/g-old/member-invites/send'],
    ['delete', '/api/coach/groups/g-old'],
    ['get', '/api/coach/groups/g-old/sessions'], ['post', '/api/coach/groups/g-old/sessions'],
    ['get', '/api/rater-invites/group/g-old'],
  ];

  test('教練（與管理員）打封存班的每一個報告、匯出、寄信、邀請、報到碼端點都回 409 與中文說明', async () => {
    const { coach, admin, login } = await setup();
    for (const who of [coach, admin]) {
      const a = await login(who);
      for (const [m, url] of COACH_ROUTES) {
        const res = await a[m](url).send({});
        assert.equal(res.status, 409, `${who.name} ${m} ${url} → ${res.status} ${JSON.stringify(res.body)}`);
        assert.equal(res.body.code, 'GROUP_ARCHIVED');
        assert.match(res.body.error, /封存/);
      }
    }
  });

  test('管理員改班級教練也不行；進行中的班照常', async () => {
    const { admin, coach, login } = await setup();
    const a = await login(admin);
    assert.equal((await a.patch('/api/admin/groups/g-old/coach').send({ coachId: coach.id })).status, 409);
    assert.notEqual((await a.get('/api/coach/groups/g-live')).status, 409);
  });

  test('教練的班別列表、「今天要做什麼」工作台、成員與作答總覽都不含封存班', async () => {
    const { db, coach, admin, login, stu } = await setup();
    for (const who of [coach, admin]) {
      const a = await login(who);
      const list = (await a.get('/api/coach/groups')).body.groups;
      assert.deepEqual(list.map((g) => g.id), ['g-live']);
      const wb = (await a.get('/api/coach/workbench')).body;
      assert.ok(JSON.stringify(wb).includes('g-live'));
      assert.ok(!JSON.stringify(wb).includes('g-old'));
    }
    assert.deepEqual(buildWorkbench(db, coach).map((w) => w.groupId ?? w.id ?? w.group?.id).filter(Boolean).includes('g-old'), false);
    const ov = (await (await login(coach)).get('/api/coach/overview')).body;
    assert.ok(!ov.users.some((u) => u.id === stu.id), '教練不再看得到封存班成員');
    assert.ok(!ov.submissions.some((s) => s.groupId === 'g-old'));
  });

  test('個人報告／360° 報告資料與評語：封存班的受評者回 409（教練與管理員），留評語也不行', async () => {
    const { coach, admin, login, stu } = await setup();
    const c = await login(coach); const a = await login(admin);
    const url = `/api/submissions/ratee/${stu.id}?assessmentId=leadership-9d`;
    assert.equal((await a.get(url)).status, 409);
    const cr = await c.get(url);
    assert.ok([403, 409].includes(cr.status)); // 教練已不在可見範圍
    assert.equal((await a.get(`/api/submissions/ratee/${stu.id}/comments?assessmentId=leadership-9d`)).status, 409);
    const cm = await a.post('/api/submissions/s-self/comment').send({ text: '加油' });
    assert.equal(cm.status, 409);
    assert.equal(cm.body.code, 'GROUP_ARCHIVED');
  });

  test('報到 QR 與邀請連結失效：舊報到碼查不到班級、班級邀請不能接受', async () => {
    const { app, other, login } = await setup();
    assert.equal((await request(app).get('/api/public/join/OLDCODE1')).status, 404);
    assert.equal((await request(app).get('/api/public/join/LIVECODE')).status, 200);
    const o = await login(other);
    assert.equal((await o.post('/api/groups/invites/gi1/accept')).status, 404); // 已 void
    assert.equal((await o.get('/api/groups/invites')).body.invites.length, 0);
  });

  test('評分者點舊的他評連結：看到「這份評量已結束」', async () => {
    const { peer, login } = await setup();
    const p = await login(peer);
    const result = { total: 100, maxScore: 450, percent: 20, level: { badge: 'x' }, dimensions: [{ id: 'd1', score: 5, max: 10, rating: { label: 'x' } }] };
    const res = await p.post('/api/submissions').send({ assessmentId: 'leadership-9d', raterType: 'peer', rateeId: 'whoever', answers: {}, result });
    assert.equal(res.status, 403);
    assert.equal(res.body.error, '這份評量已結束');
    const mine = (await p.get('/api/rater-invites/mine')).body;
    assert.equal((mine.toRate ?? []).length, 0);
  });
});

describe('班級封存：停止寄信（自動提醒排程）', () => {
  afterEach(() => { delete process.env.RETIRED_ASSESSMENT_IDS; });

  test('班級作答期限提醒：封存班不寄，進行中的班照寄', async () => {
    const { db, now } = await setup();
    const calls = [];
    const createSender = () => async (m) => { calls.push(m.to); return { ok: true }; };
    for (const g of db.data.groups) g.startDate = iso(now - 10 * DAY);
    await sendGroupDeadlineReminders(db, { now, createSender, configured: true });
    const sentTo = new Set(calls);
    assert.ok(!sentTo.has('stu@b.co') && !sentTo.has('peer@b.co'), '封存班的成員不會收到信');
    assert.ok(sentTo.has('late@b.co'), '進行中的班照常提醒（確認測試本身有效）');
  });

  test('360° 評分者提醒、做完沒設目標提醒、課後追蹤信、會後反思提醒、追蹤 360° 提醒：封存班都不寄', async () => {
    const { db, now, stu, peer } = await setup();
    const sent = [];
    const createSender = () => async (m) => { sent.push(m.to); return { ok: true }; };
    // 他評邀請已被取消
    await sendRaterNudges(db, { now: now + 8 * DAY, createSender, configured: true });
    // 做完沒設目標：封存班作答
    await sendNoGoalNudges(db, { now: now + DAY, createSender, configured: true });
    // 課後追蹤
    db.data.submissions.push({ id: 'c1', userId: stu.id, assessmentId: 'ai-course-post', raterType: 'self', surveyGroupId: 'g-old', createdAt: iso(now - 40 * DAY), result: { course: { followUpConsent: true } }, answers: {} });
    const mail = async (m) => { sent.push(m.to); return { ok: true }; };
    await sendDueCourseFollowUps(db, { now, send: mail, configured: true });
    db.data.courseFollowUps = [{ id: 'f1', userId: stu.id, courseSubmissionId: 'c1', groupId: 'g-old', stage: 30, sentAt: iso(now - 8 * DAY), completedAt: null }];
    await sendFollowUpNudges(db, { now, send: mail, configured: true });
    // 會後反思
    db.data.coachingSessions = [{ id: 'cs1', groupId: 'g-old', coachId: 'x', title: '會談', type: 'one-on-one', sessionDate: iso(now - 5 * DAY), dueAt: iso(now - 4 * DAY), participantIds: [stu.id], remindedIds: [], createdAt: iso(now - 6 * DAY) }];
    await sendReflectionReminders(db, { now, send: mail, configured: true });
    // 追蹤 360°
    db.data.pulseChecks = [{ id: 'p1', rateeId: stu.id, assessmentId: 'leadership-9d', groupId: 'g-old', createdAt: iso(now - 10 * DAY), closesAt: iso(now + 4 * DAY), raters: [{ userId: peer.id }] }];
    await sendPulseRaterReminders(db, { now, createSender, configured: true });
    // 進行中的班（other）的「做完沒設目標」提醒照常；封存班（stu、peer）一封都沒有。
    assert.deepEqual(sent.filter((to) => to !== 'other@b.co'), [], `封存班不該收到任何信：${sent.join(',')}`);
    assert.ok(!sent.includes('stu@b.co') && !sent.includes('peer@b.co'));
  });

  test('保存期限：因班級封存而取消的他評邀請，超過期限照樣清理（不因為封存跳過）', async () => {
    const { db, now } = await setup();
    db.data.raterInvites.find((i) => i.id === 'ri-open').cancelledAt = iso(now - 120 * DAY);
    sweepStaleRecords(db, { now });
    assert.ok(!db.data.raterInvites.some((i) => i.id === 'ri-open'));
    assert.ok(db.data.raterInvites.some((i) => i.id === 'ri-used'));
  });
});

describe('班級封存：管理員唯讀清單與學員資料權利', () => {
  afterEach(() => { delete process.env.RETIRED_ASSESSMENT_IDS; });

  test('管理員看得到封存班級清單（班名、公司、題庫、人數、封存日期、原因、成員作答筆數）；教練與學員 403', async () => {
    const { admin, coach, stu, login } = await setup();
    const list = (await (await login(admin)).get('/api/admin/archived-groups')).body.groups;
    assert.equal(list.length, 1);
    const g = list[0];
    assert.equal(g.name, '舊客戶班'); assert.equal(g.companyName, '某公司'); assert.equal(g.assessmentId, 'leadership-9d');
    assert.equal(g.memberCount, 2); assert.equal(g.archivedReason, 'retired_assessment'); assert.ok(g.archivedAt);
    assert.equal(g.members.find((m) => m.userId === stu.id).submissionCount, 2); // 自評＋別人給他的他評
    assert.equal((await (await login(coach)).get('/api/admin/archived-groups')).status, 403);
    assert.equal((await (await login(stu)).get('/api/admin/archived-groups')).status, 403);
  });

  test('學員「下載我的資料」仍包含封存班的作答；學員的班級清單不再列出封存班；目標不受影響', async () => {
    const { db, stu, login } = await setup();
    db.data.goals.push({ id: 'goal1', userId: stu.id, assessmentId: 'leadership-9d', text: '我的目標', createdAt: iso(Date.now()) });
    const user = db.data.users.find((u) => u.id === stu.id);
    const data = exportUserData(db, user);
    assert.ok(data.selfAssessments.some((s) => s.assessmentId === 'leadership-9d' && s.group === '舊客戶班'), '作答仍在下載資料裡');
    assert.ok(data.groups.some((g) => g.id === 'g-old'), '班級歸屬仍在下載資料裡');
    assert.ok(JSON.stringify(data).includes('我的目標'));
    const s = await login(stu);
    assert.equal((await s.get('/api/groups/mine')).body.groups.length, 0);
    assert.equal(db.data.goals.length, 1);
  });
});

describe('下架題庫：管理後台的寫入類功能（A6）', () => {
  afterEach(() => { delete process.env.RETIRED_ASSESSMENT_IDS; });

  test('題庫內容的草稿、發佈、批次匯入、移除匯入資料：下架題庫一律 409；未下架的題庫不受影響；讀取照舊', async () => {
    const { admin, login } = await setup();
    const a = await login(admin);
    const ov = { overrides: {} };
    for (const [m, url, body] of [
      ['put', '/api/admin/assessment-content/leadership-9d/draft', ov],
      ['delete', '/api/admin/assessment-content/leadership-9d/draft'],
      ['post', '/api/admin/assessment-content/leadership-9d/publish', {}],
      ['post', '/api/admin/batch-import', { assessmentId: 'leadership-360-70', rows: [{ email: 'x@y.co', name: 'x', answers: {} }] }],
      ['delete', '/api/admin/batch-import/leadership-9d'],
    ]) {
      const res = await a[m](url).send(body ?? {});
      assert.equal(res.status, 409, `${m} ${url} → ${res.status}`);
      assert.equal(res.body.code, 'ASSESSMENT_RETIRED');
    }
    assert.equal((await a.get('/api/admin/assessment-content/leadership-9d')).status, 200, '唯讀查看仍可');
    assert.equal((await a.get('/api/admin/batch-import/leadership-9d')).status, 200);
    assert.notEqual((await a.put('/api/admin/assessment-content/ai-competency/draft').send(ov)).status, 409, '其他題庫不受影響');
  });
});

describe('教練總覽：hasCreatedGroup（B4-5，新手引導依「是否曾開過班」判斷）', () => {
  afterEach(() => { delete process.env.RETIRED_ASSESSMENT_IDS; });

  test('班級全部封存、看不到學員後，仍回 hasCreatedGroup=true（不會又跳新手引導）', async () => {
    const { db, coach, login } = await setup();
    db.data.groups = db.data.groups.filter((g) => g.id === 'g-old'); // 這位教練只剩一個會被封存的 L9D 班
    const app2 = createApp({ db, jwtSecret: JWT_SECRET }); // 重建 app 觸發 syncRetiredAssessments 封存
    const agent = request.agent(app2);
    await agent.post('/api/auth/login').send({ email: coach.email, password: 'abcdef12' });
    const r = await agent.get('/api/coach/overview').expect(200);
    assert.equal(r.body.hasCreatedGroup, true);
    assert.equal(r.body.users.length, 0, '封存班的成員不列入教練可見範圍');
  });

  test('從來沒開過班的教練回 false；別的教練開的班不算他的', async () => {
    const { db, login } = await setup();
    const pw = await hashPassword('abcdef12');
    const fresh = { id: randomUUID(), name: 'fresh', email: 'fresh@b.co', role: 'coach', passwordHash: pw, createdAt: iso(Date.now()), profile: { company: 'X', title: 'Y' } };
    db.data.users.push(fresh);
    const agent = await login(fresh);
    const r = await agent.get('/api/coach/overview').expect(200);
    assert.equal(r.body.hasCreatedGroup, false);
  });
});
