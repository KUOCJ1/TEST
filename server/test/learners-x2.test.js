import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { isLearnerAccount, learnerIdsOf, staffIdsOf } from '../src/lib/learners.js';

// X2：管理員、教練被加進班級時不是受測者——不進完成率、應填人數、待辦、目標彙總、催交名單。
const DAY = 86400000;
async function world() {
  const db = createDb(':memory:');
  const pw = await hashPassword('abcdef12');
  const mk = (name, email, role = 'user', extra = {}) => ({ id: randomUUID(), name, email, role, passwordHash: pw, createdAt: new Date().toISOString(), preferences: {}, ...extra });
  const coach = mk('王教練', 'coach@b.co', 'coach');
  const admin = mk('管理員', 'admin@b.co', 'admin');
  const assistant = mk('助教', 'assist@b.co', 'coach');
  const ms = Array.from({ length: 4 }, (_, i) => mk(`學員${i}`, `m${i}@b.co`));
  const off = mk('已停用', 'off@b.co', 'user', { disabled: true });
  const gone = mk('被排除', 'gone@b.co');
  db.data.users.push(coach, admin, assistant, ...ms, off, gone);
  const group = { id: randomUUID(), name: 'X2 班', assessmentId: 'ai-competency', coachId: coach.id, coachName: coach.name, memberIds: [...ms.map((m) => m.id), admin.id, assistant.id, off.id, gone.id], excludedUserIds: [gone.id], startDate: new Date(Date.now() - DAY).toISOString(), endDate: null };
  db.data.groups.push(group);
  const sub = (m, extra = {}) => ({ id: randomUUID(), userId: m.id, rateeId: m.id, raterType: 'self', assessmentId: 'ai-competency', groupId: group.id, phase: 'pre', createdAt: new Date().toISOString(), result: { total: 100, dimensions: [] }, comments: [], ...extra });
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const coachAgent = request.agent(app);
  await coachAgent.post('/api/auth/login').send({ email: 'coach@b.co', password: 'abcdef12' });
  return { db, group, ms, admin, assistant, off, gone, sub, coachAgent };
}

describe('X2：共用判斷', () => {
  test('受測者＝存在、沒停用、不是管理員／教練；排除名單另算', async () => {
    const { db, group, ms, admin, assistant, off, gone } = await world();
    const u = (x) => db.data.users.find((y) => y.id === x.id);
    assert.equal(isLearnerAccount(u(ms[0])), true);
    for (const x of [admin, assistant, off]) assert.equal(isLearnerAccount(u(x)), false);
    assert.equal(isLearnerAccount(null), false);
    assert.deepEqual(new Set(learnerIdsOf(db, group)), new Set(ms.map((m) => m.id))); // 被排除的 gone 也不算
    assert.deepEqual(new Set(staffIdsOf(db, group)), new Set([admin.id, assistant.id]));
    assert.ok(learnerIdsOf(db, group).every((id) => id !== gone.id));
  });
});

describe('X2：教練端各處統計', () => {
  test('工作台：人數與待辦只算受測者', async () => {
    const { db, group, ms, sub, coachAgent } = await world();
    db.data.submissions.push(sub(ms[0]));
    const w = (await coachAgent.get('/api/coach/workbench')).body.groups.find((g) => g.id === group.id);
    assert.equal(w.memberCount, 4);
    assert.equal(w.notDone, 3); // 4 位受測者、1 位做完；管理員、教練、停用、被排除都不算「還沒作答」
  });

  test('GET /groups/:id：learnerIds、成員 staff 旗標；管理員與教練的作答不進統計', async () => {
    const { db, group, ms, admin, assistant, sub, coachAgent } = await world();
    db.data.submissions.push(sub(ms[0]), sub(admin), sub(assistant));
    const r = await coachAgent.get(`/api/coach/groups/${group.id}`);
    assert.equal(r.status, 200);
    assert.deepEqual(new Set(r.body.group.learnerIds), new Set(ms.map((m) => m.id)));
    const staffFlags = Object.fromEntries(r.body.members.map((m) => [m.name, m.staff]));
    assert.equal(staffFlags['管理員'], true);
    assert.equal(staffFlags['助教'], true);
    assert.equal(staffFlags['學員0'], false);
    // 管理員、教練視為「不列入統計」，前端既有的 excluded 邏輯就會自動排除他們
    assert.equal(r.body.members.find((m) => m.name === '管理員').excluded, true);
    const subjects = new Set(r.body.submissions.map((s) => s.userId));
    assert.ok(subjects.has(ms[0].id));
    assert.ok(!subjects.has(admin.id) && !subjects.has(assistant.id));
  });

  test('班別列表帶 learnerIds', async () => {
    const { group, ms, coachAgent } = await world();
    const g = (await coachAgent.get('/api/coach/groups')).body.groups.find((x) => x.id === group.id);
    assert.equal(g.learnerIds.length, ms.length);
    assert.equal(g.memberIds.length, ms.length + 4); // memberIds 不變（權限與邀請仍用它）
  });
});
