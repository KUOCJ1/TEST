import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';

// T4：GET /api/coach/workbench 多一個 timeline（甘特圖用）：只有日期與彙總人數，沒有個人狀態。
const DAY = 86400000;
const ymd = (d) => new Date(Date.now() + d * DAY + 8 * 3600000).toISOString().slice(0, 10);

async function world() {
  const db = createDb(':memory:');
  const pw = await hashPassword('abcdef12');
  const mk = (name, email, role = 'user') => ({ id: randomUUID(), name, email, role, passwordHash: pw, createdAt: new Date().toISOString(), preferences: {} });
  const coach = mk('教練', 'coach@b.co', 'coach');
  const other = mk('別人', 'other@b.co', 'coach');
  const ms = ['甲', '乙', '丙'].map((n, i) => mk(`學員${n}`, `m${i}@b.co`));
  db.data.users.push(coach, other, ...ms);
  const g = (over) => ({ id: randomUUID(), name: '班', assessmentId: 'ai-competency', coachId: coach.id, coachName: coach.name, memberIds: ms.map((m) => m.id), excludedUserIds: [], stages: [], ...over });
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const login = async (email) => { const a = request.agent(app); await a.post('/api/auth/login').send({ email, password: 'abcdef12' }); return a; };
  return { db, g, coach, other, ms, login };
}

describe('workbench timeline', () => {
  test('每班帶階段與每階段彙總；沒有階段的舊班用開始日／截止日推算；沒有個人資料', async () => {
    const w = await world();
    const staged = w.g({ name: '有階段', stages: [{ id: 's1', name: '課前', type: 'pre', order: 0, startDate: ymd(-9), endDate: ymd(-5), optional: false }, { id: 's2', name: '目標', type: 'goal', order: 1, startDate: ymd(-9), endDate: ymd(-5), optional: false }] });
    const legacy = w.g({ name: '舊班', startDate: new Date(Date.now() - 5 * DAY).toISOString(), endDate: new Date(Date.now() + 20 * DAY).toISOString() });
    w.db.data.groups.push(staged, legacy);
    const a = await w.login('coach@b.co');
    const res = await a.get('/api/coach/workbench');
    assert.equal(res.status, 200);
    assert.equal(res.body.timeline.length, 2);
    const s = res.body.timeline.find((t) => t.name === '有階段');
    assert.deepEqual(s.stages.map((x) => x.name), ['課前', '目標']);
    assert.equal(s.stageProgress.length, 2);
    assert.equal(s.stageProgress[0].overdue, true);
    const l = res.body.timeline.find((t) => t.name === '舊班');
    assert.deepEqual(l.stages.map((x) => x.type), ['pre', 'post']);
    assert.doesNotMatch(JSON.stringify(res.body.timeline), /學員|m\d@b\.co|userId/);
  });

  test('受測者不足 3 位：目標彙總連人數都不回', async () => {
    const w = await world();
    const small = w.g({ name: '小班', memberIds: w.ms.slice(0, 2).map((m) => m.id), stages: [{ id: 'g', name: '目標', type: 'goal', order: 0, startDate: ymd(-9), endDate: ymd(-5), optional: false }] });
    w.db.data.groups.push(small);
    w.db.data.goals.push({ id: 'x', userId: w.ms[0].id, assessmentId: 'ai-competency', text: 't', checkins: [] });
    const res = await (await w.login('coach@b.co')).get('/api/coach/workbench');
    const p = res.body.timeline[0].stageProgress[0];
    assert.deepEqual([p.hidden, p.done, p.total, p.overdue], [true, null, null, false]);
  });

  test('不含封存班、別人的班、已發佈且不能結案的班；可以結案的班 closable=true', async () => {
    const w = await world();
    const live = w.g({ name: '進行中', startDate: new Date(Date.now() - 3 * DAY).toISOString(), endDate: new Date(Date.now() + 9 * DAY).toISOString() });
    const archived = w.g({ name: '封存', archivedAt: new Date().toISOString() });
    const theirs = w.g({ name: '別人的', coachId: w.other.id });
    const publishedRecent = w.g({ name: '剛發佈', publishedAt: new Date().toISOString(), startDate: new Date(Date.now() - 30 * DAY).toISOString(), endDate: new Date(Date.now() - 2 * DAY).toISOString() });
    const old = w.g({ name: '很久以前', publishedAt: new Date().toISOString(), startDate: new Date(Date.now() - 120 * DAY).toISOString(), endDate: new Date(Date.now() - 90 * DAY).toISOString() });
    // 很久以前的班：學員都做完課前（沒有待辦）才算可以結案
    const subs = (g) => w.ms.map((m) => ({ id: randomUUID(), userId: m.id, rateeId: m.id, raterType: 'self', assessmentId: g.assessmentId, groupId: g.id, phase: 'pre', createdAt: new Date().toISOString(), result: {}, comments: [{ coachId: w.coach.id, text: 'ok' }] }));
    w.db.data.groups.push(live, archived, theirs, publishedRecent, old);
    w.db.data.goals.push(...w.ms.map((m) => ({ id: randomUUID(), userId: m.id, assessmentId: 'ai-competency', text: 't', checkins: [] }))); // 沒有「還沒設定目標」的待辦
    w.db.data.submissions.push(...subs(old).flatMap((s) => [s, { ...s, id: randomUUID(), phase: 'post' }]));
    const res = await (await w.login('coach@b.co')).get('/api/coach/workbench');
    const names = res.body.timeline.map((t) => t.name).sort();
    assert.deepEqual(names, ['很久以前', '進行中']);
    assert.equal(res.body.timeline.find((t) => t.name === '很久以前').closable, true);
    assert.equal(res.body.timeline.find((t) => t.name === '進行中').closable, false);
  });
});
