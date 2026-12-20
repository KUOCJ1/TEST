import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createDb } from '../src/db.js';
import { stageProgressForGroup, buildStageContext, personStageDone, isCountOnlyStage } from '../src/lib/stageStatus.js';

// T2：階段完成狀況（班級彙總）。隱私：目標、追蹤、羅盤他評只給人數；受測者 < 3 位連人數都不回。
const DAY = 86400000;
const NOW = Date.parse('2027-06-20T04:00:00Z');
const ymd = (d) => new Date(NOW + d * DAY + 8 * 3600000).toISOString().slice(0, 10);
const stage = (id, type, a, b, extra = {}) => ({ id, name: id, type, order: 0, startDate: ymd(a), endDate: ymd(b), optional: false, ...extra });

function world(n = 4, groupExtra = {}) {
  const db = createDb(':memory:');
  const mk = (name, role = 'user') => ({ id: randomUUID(), name, email: `${name}@b.co`, role, createdAt: new Date().toISOString() });
  const admin = mk('admin', 'admin');
  const ms = Array.from({ length: n }, (_, i) => mk(`m${i}`));
  db.data.users.push(admin, ...ms);
  const group = { id: randomUUID(), name: 'T2', assessmentId: 'ai-competency', memberIds: [admin.id, ...ms.map((m) => m.id)], excludedUserIds: [], coachId: 'c', stages: [], ...groupExtra };
  db.data.groups.push(group);
  const sub = (m, phase, extra = {}) => ({ id: randomUUID(), userId: m.id, rateeId: m.id, raterType: 'self', assessmentId: group.assessmentId, groupId: group.id, phase, createdAt: new Date(NOW).toISOString(), result: {}, ...extra });
  return { db, group, ms, admin, sub };
}

describe('stageProgressForGroup', () => {
  test('課前：已完成／受測者；管理員不算；已過且沒全做完＝逾期；選填階段不算逾期', () => {
    const { db, group, ms, sub } = world(4);
    group.stages = [stage('a', 'pre', -10, -5), stage('b', 'post', -2, 5), stage('c', 'followup', -10, -5, { optional: true })];
    db.data.submissions.push(sub(ms[0], 'pre'), sub(ms[1], 'pre'), sub(ms[2], 'pre'));
    const p = stageProgressForGroup(db, group, NOW);
    assert.deepEqual([p[0].done, p[0].total, p[0].rate, p[0].state, p[0].overdue], [3, 4, 75, 'past', true]);
    assert.deepEqual([p[1].done, p[1].total, p[1].state, p[1].overdue], [0, 4, 'current', false]);
    assert.equal(p[2].optional, undefined);
    assert.equal(p[2].overdue, false); // 選填
  });

  test('全做完就不逾期；沒有資料來源的階段（上課）available=false', () => {
    const { db, group, ms, sub } = world(3);
    group.stages = [stage('a', 'pre', -10, -5), stage('s', 'session', -3, -3)];
    ms.forEach((m) => db.data.submissions.push(sub(m, 'pre')));
    const p = stageProgressForGroup(db, group, NOW);
    assert.equal(p[0].overdue, false);
    assert.equal(p[0].rate, 100);
    assert.equal(p[1].available, false);
    assert.equal(p[1].overdue, false);
  });

  test('目標設定：只給人數；受測者不到 3 位時整個隱藏（hidden，沒有數字）', () => {
    const big = world(4);
    big.group.stages = [stage('g', 'goal', -10, -5)];
    big.db.data.goals.push({ id: 'x', userId: big.ms[0].id, assessmentId: 'ai-competency', text: 't', checkins: [] });
    const a = stageProgressForGroup(big.db, big.group, NOW)[0];
    assert.equal(a.countOnly, true);
    assert.deepEqual([a.done, a.total, a.hidden], [1, 4, false]);
    const small = world(2);
    small.group.stages = [stage('g', 'goal', -10, -5)];
    small.db.data.goals.push({ id: 'y', userId: small.ms[0].id, assessmentId: 'ai-competency', text: 't', checkins: [] });
    const b = stageProgressForGroup(small.db, small.group, NOW)[0];
    assert.equal(b.hidden, true);
    assert.deepEqual([b.done, b.total, b.rate, b.overdue], [null, null, null, false]);
    assert.doesNotMatch(JSON.stringify(b), /"userId"/);
  });

  test('羅盤他評是「只給人數」；一般題庫的他評不是', () => {
    const c = world(4, { assessmentId: 'leadership-compass' });
    const st = stage('r', 'rater360', -3, 3);
    assert.equal(isCountOnlyStage(c.group, st), true);
    assert.equal(isCountOnlyStage({ assessmentId: 'ai-competency' }, st), false);
    assert.equal(isCountOnlyStage({ assessmentId: 'ai-competency' }, stage('f', 'followup', 0, 1)), true);
  });

  test('結案報告：班級層級，有客戶版產出時間就算完成；名單：已加入／目標人數', () => {
    const { db, group } = world(3, { targetHeadcount: 5 });
    group.stages = [stage('r', 'roster', -10, -5), stage('x', 'report', -3, -1)];
    let p = stageProgressForGroup(db, group, NOW);
    assert.deepEqual([p[0].done, p[0].total, p[0].overdue], [3, 5, true]); // 目標 5、只加入 3
    assert.deepEqual([p[1].done, p[1].total, p[1].overdue], [0, 1, true]);
    group.reportExports = { client: { at: new Date(NOW).toISOString() } };
    p = stageProgressForGroup(db, group, NOW);
    assert.equal(p[1].overdue, false);
  });

  test('personStageDone：會談反思、追蹤問卷；沒有資料來源回 null', () => {
    const { db, group, ms } = world(3);
    group.stages = [];
    const sid = randomUUID();
    db.data.coachingSessions.push({ id: sid, groupId: group.id, participantIds: [ms[0].id, ms[1].id], sessionDate: new Date(NOW).toISOString() });
    db.data.sessionReflections.push({ id: 'r', sessionId: sid, userId: ms[0].id, rating: 5 });
    const ctx = buildStageContext(db, group);
    const practice = { type: 'practice' };
    assert.equal(personStageDone(ctx, ms[0].id, practice), true);
    assert.equal(personStageDone(ctx, ms[1].id, practice), false);
    assert.equal(personStageDone(ctx, ms[2].id, practice), null); // 沒被指派
    assert.equal(personStageDone(ctx, ms[0].id, { type: 'session' }), null);
    assert.equal(personStageDone(ctx, ms[0].id, { type: 'followup' }), null);
    (db.data.courseFollowUps ??= []).push({ userId: ms[0].id, groupId: group.id, completedAt: null });
    assert.equal(personStageDone(buildStageContext(db, group), ms[0].id, { type: 'followup' }), false);
  });
});
