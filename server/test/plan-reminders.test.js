import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { assign, acceptManagerInvite } from '../src/lib/managers.js';
import { archiveGroup } from '../src/lib/groupArchive.js';
import { defaultPeriod } from '../src/lib/plans.js';
import { sendPlanReminders, sendManualReminder, notifyPlan } from '../src/lib/planReminders.js';
import { senderFactory, createReminderSender } from '../src/lib/reminders.js';

const DAY = 86400000;
beforeEach(() => { process.env.MANAGER_ROLE_ENABLED = 'true'; });
afterEach(() => { delete process.env.MANAGER_ROLE_ENABLED; });

async function setup() {
  const db = createDb(':memory:'); const pw = await hashPassword('abcdef12');
  const mk = (name, email, role = 'user') => { const u = { id: randomUUID(), name, email, role, passwordHash: pw, createdAt: new Date().toISOString(), profile: { company: 'X', title: 'Y' } }; db.data.users.push(u); return u; };
  const admin = mk('管理員', 'admin@b.co', 'admin'); const coach = mk('教練', 'coach@b.co', 'coach'); const coach2 = mk('別的教練', 'coach2@b.co', 'coach'); const amy = mk('學員甲', 'amy@b.co'); const boss = mk('主管甲', 'boss@b.co'); const boss2 = mk('主管乙', 'boss2@b.co');
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const g = { id: 'g1', name: '一班', assessmentId: 'ai-competency', coachId: coach.id, memberIds: [amy.id] }; db.data.groups = [g];
  const a = assign(db, g, { learnerId: amy.id, managerEmail: boss.email, managerName: boss.name }, coach.id);
  if (a.status === 'pending') acceptManagerInvite(db, { invite: db.data.managerInvites.find((v) => v.email === boss.email) }, boss);
  const login = async (u) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }).expect(200); return ag; };
  const outbox = []; const send = async (m) => { outbox.push(m); return { ok: true }; };
  const plan = (o = {}) => { const { startDate, endDate } = defaultPeriod(); const p = { id: randomUUID(), learnerId: amy.id, groupId: 'g1', assessmentId: 'ai-competency', status: 'confirmed', rev: 1, draft: null, content: { startDate, endDate, items: [{ id: 'i', goal: 'SECRETGOAL', metric: 'm', dueDate: endDate, actions: [{ id: 'a', text: 'x' }] }] }, progress: {}, versions: [], notes: [{ id: 'n', by: 'learner', authorId: amy.id, authorName: 'x', text: 'SECRETNOTE', at: 'x' }], submittedAt: new Date().toISOString(), confirmedAt: new Date().toISOString(), createdAt: new Date().toISOString(), lastProgressAt: null, ...o }; db.data.developmentPlans = [p]; return p; };
  const auto = (now) => sendPlanReminders(db, { now, configured: true, createSender: senderFactory(db, { now, send, mailConfigured: true, lineConfigured: false }) });
  return { db, g, a, admin, coach, coach2, amy, boss, boss2, login, outbox, send, plan, auto };
}

describe('S5 提醒', () => {
  test('主管手動提醒：對象要符合、7 天一次、200 字、失敗不算次數、關閉通知不寄', async () => {
    const { db, amy, boss, outbox, send, plan } = await setup();
    const go = (kind, o = {}) => sendManualReminder(db, { manager: boss, learnerId: amy.id, groupId: 'g1', kind, message: o.message ?? '', now: o.now ?? Date.now(), channelOptions: { send: o.send ?? send, mailConfigured: true, lineConfigured: false } });
    assert.equal((await go('nope')).code, 'VALIDATION_ERROR'); assert.equal((await go('progress')).code, 'NOT_NEEDED'); assert.equal((await go('assessment', { message: 'x'.repeat(201) })).code, 'VALIDATION_ERROR');
    assert.equal((await go('assessment', { send: async () => ({ ok: false }) })).ok, false);
    amy.preferences = { remindPlan: false }; assert.equal((await go('assessment')).code, 'UNREACHABLE'); amy.preferences = {};
    assert.equal((await go('assessment', { message: '加油' })).ok, true); assert.match(outbox[0].text, /加油/); assert.equal(outbox[0].to, 'amy@b.co');
    assert.equal((await go('plan')).code, 'COOLDOWN', '不同項目也算同一個 7 天'); assert.equal((await go('plan', { now: Date.now() + 7 * DAY + 1000 })).ok, true);
    plan(); assert.equal((await go('plan', { now: Date.now() + 20 * DAY })).code, 'NOT_NEEDED'); assert.equal((await go('progress', { now: Date.now() + 20 * DAY })).ok, true);
    assert.ok(!JSON.stringify(outbox).includes('SECRET'));
    assert.equal((db.data.reminderLog ?? []).length, 0, '手動提醒不佔自動提醒的額度');
  });

  test('端點：預覽不寄；別人 404；開關關閉 404', async () => {
    const { amy, boss, boss2, coach, login } = await setup(); const b = await login(boss); const R = `/api/team/${amy.id}/remind`;
    const p = await b.post(`${R}/preview`).send({ groupId: 'g1', kind: 'assessment', message: '加油' }).expect(200); assert.match(p.body.text, /加油/); assert.ok(p.body.subject);
    assert.equal((await b.post(R).send({ groupId: 'g1', kind: 'assessment' })).body.code, 'CONFIG_ERROR');
    for (const u of [boss2, coach, amy]) { const ag = await login(u); await ag.post(R).send({ groupId: 'g1', kind: 'assessment' }).expect(404); await ag.post(`${R}/preview`).send({ groupId: 'g1', kind: 'assessment' }).expect(404); }
    delete process.env.MANAGER_ROLE_ENABLED; await b.post(R).send({ kind: 'assessment' }).expect(404);
  });

  test('自動：學員 30 天沒更新才提醒、每 30 天一次；更新後重新計算；計畫結束後停止', async () => {
    const { outbox, plan, auto } = await setup(); const t = Date.now(); const p = plan();
    await auto(t + 29 * DAY); assert.equal(outbox.length, 0); await auto(t + 31 * DAY); await auto(t + 32 * DAY); await auto(t + 45 * DAY); assert.equal(outbox.length, 1); assert.equal(outbox[0].to, 'amy@b.co');
    await auto(t + 62 * DAY); assert.equal(outbox.length, 2);
    p.lastProgressAt = new Date(t + 63 * DAY).toISOString(); await auto(t + 92 * DAY); assert.equal(outbox.length, 2); await auto(t + 94 * DAY); assert.equal(outbox.length, 3);
    await auto(t + 400 * DAY); assert.equal(outbox.length, 3); assert.ok(!JSON.stringify(outbox).includes('SECRET'));
  });

  test('自動：主管 5 天未處理提醒一次；重新送出再算；每週上限共用', async () => {
    const { db, boss2, outbox, plan, auto } = await setup(); const t = Date.now(); const p = plan({ status: 'submitted' });
    await auto(t + 4 * DAY); assert.equal(outbox.length, 0); await auto(t + 5 * DAY + 1000); await auto(t + 20 * DAY); assert.equal(outbox.length, 1); assert.equal(outbox[0].to, 'boss@b.co'); assert.ok(!outbox[0].text.includes('你好'));
    const g = db.data.groups[0]; const x = assign(db, g, { learnerId: p.learnerId, managerEmail: 'boss2@b.co', managerName: '主管乙' }, g.coachId); if (x.status === 'pending') acceptManagerInvite(db, { invite: db.data.managerInvites.find((v) => v.email === 'boss2@b.co') }, db.data.users.find((u) => u.email === 'boss2@b.co'));
    await auto(t + 20 * DAY); await auto(t + 28 * DAY); assert.equal(outbox.length, 2, '改派後新主管也要被提醒一次'); assert.equal(outbox[1].to, 'boss2@b.co');
    p.rev = 2; p.submittedAt = new Date(t + 20 * DAY).toISOString();
    db.data.reminderLog.push({ id: 'x', userId: boss2.id, kind: 'retest', at: new Date(t + 35 * DAY).toISOString() });
    assert.equal((await auto(t + 36 * DAY)).deferred, 1); assert.equal(outbox.length, 2); await auto(t + 43 * DAY); assert.equal(outbox.length, 3);
  });

  test('不寄：封存班、申請刪除、關閉通知、解除主管、開關關閉', async () => {
    const t = Date.now() + 40 * DAY;
    for (const change of [({ db, g }) => archiveGroup(db, g, { reason: 'closed_by_coach' }), ({ amy }) => { amy.deletionScheduledFor = 'x'; }, ({ amy }) => { amy.preferences = { remindPlan: false }; }, ({ amy }) => { amy.preferences = { notifyAssessment: false }; }, ({ a }) => { a.status = 'ended'; }, () => { delete process.env.MANAGER_ROLE_ENABLED; }]) {
      process.env.MANAGER_ROLE_ENABLED = 'true'; const s = await setup(); s.plan(); change(s); await s.auto(t); assert.equal(s.outbox.length, 0, String(change));
    }
  });

  test('即時通知：送出給主管、確認與退回給學員；不受週上限、不含內容；1 小時內重送不重寄', async () => {
    const { db, amy, boss, outbox, send, plan } = await setup(); const p = plan(); const opts = { send, mailConfigured: true, lineConfigured: false };
    for (const u of [amy, boss]) (db.data.reminderLog ??= []).push({ id: u.id, userId: u.id, kind: 'retest', at: new Date().toISOString() });
    await notifyPlan(db, p, 'submitted', opts); await notifyPlan(db, p, 'submitted', opts); await notifyPlan(db, p, 'confirmed', opts); await notifyPlan(db, p, 'returned', opts);
    assert.deepEqual(outbox.map((m) => m.to), ['boss@b.co', 'amy@b.co', 'amy@b.co']); assert.ok(!JSON.stringify(outbox).includes('SECRET'));
  });

  test('目標評語的通知：主管寫通知學員、學員回覆通知主管；同一份計畫 24 小時內各一次；不含內容；關閉通知就不寄', async () => {
    const { db, amy, outbox, send, plan } = await setup(); const p = plan(); const opts = { send, mailConfigured: true, lineConfigured: false };
    await notifyPlan(db, p, 'comment', opts); await notifyPlan(db, p, 'comment', opts); await notifyPlan(db, p, 'reply', opts); await notifyPlan(db, p, 'reply', opts);
    assert.deepEqual(outbox.map((m) => m.to), ['amy@b.co', 'boss@b.co']); assert.ok(!JSON.stringify(outbox).includes('SECRET')); assert.match(outbox[0].text, /你好/); assert.match(outbox[1].text, /您好/);
    p.commentNotified.learner = new Date(Date.now() - DAY - 1000).toISOString(); await notifyPlan(db, p, 'comment', opts); assert.equal(outbox.length, 3);
    p.commentNotified = {}; amy.preferences = { remindPlan: false }; await notifyPlan(db, p, 'comment', opts); assert.equal(outbox.length, 3); assert.deepEqual(p.commentNotified, {});
  });

  test('有綁 LINE 走 LINE', async () => {
    const { db, amy } = await setup(); amy.line = { userId: 'U1' }; const pushed = [];
    const r = await createReminderSender(db, { kind: 'x', capped: false, lineConfigured: true, mailConfigured: true, pushImpl: async (id, t) => { pushed.push([id, t]); return { ok: true }; }, send: async () => assert.fail() })({ to: amy.email, subject: 's', text: 't' });
    assert.equal(r.channel, 'line'); assert.equal(pushed.length, 1); assert.equal((db.data.reminderLog ?? []).length, 0);
  });
});

describe('S5 教練與管理員', () => {
  test('教練彙總、唯讀看計畫（不含追蹤紀錄與草稿）、結案摘要；別的教練不行', async () => {
    const { db, g, coach, coach2, amy, boss, login, plan } = await setup(); const c = await login(coach); const M = '/api/coach/groups/g1/managers'; const V = '/api/coach/groups/g1/plans/';
    assert.equal((await c.get(`${V}${amy.id}`).expect(200)).body.plan, null);
    plan({ draft: { items: [{ goal: 'DRAFTGOAL' }] }, returnNote: 'RETURNNOTE' });
    assert.deepEqual((await c.get(M).expect(200)).body.summary, { assigned: 1, confirmed: 1, updated30: 0 });
    db.data.developmentPlans[0].lastProgressAt = new Date().toISOString(); assert.equal((await c.get(M)).body.summary.updated30, 1);
    const r = await c.get(`${V}${amy.id}`).expect(200); assert.equal(r.body.plan.content.items[0].goal, 'SECRETGOAL'); assert.ok(!/SECRETNOTE|DRAFTGOAL|RETURNNOTE|baseline|"notes"/.test(JSON.stringify(r.body)));
    await c.get(`${V}${boss.id}`).expect(404); await (await login(coach2)).get(`${V}${amy.id}`).expect(403); await (await login(boss)).get(`${V}${amy.id}`).expect(403);
    assert.equal((await c.get('/api/coach/groups/g1/close-summary').expect(200)).body.summary.activePlans, 1);
    archiveGroup(db, g, { reason: 'closed_by_coach' }); await c.get(`${V}${amy.id}`).expect(409);
  });
  test('管理員看得到全部關係並可改派；教練與主管不行', async () => {
    const { admin, coach, boss, login } = await setup(); const ad = await login(admin); const U = '/api/admin/managers';
    const r = await ad.get(U).expect(200); assert.equal(r.body.assignments.length, 1); assert.deepEqual([r.body.assignments[0].groupName, r.body.assignments[0].managerName, r.body.assignments[0].groupId], ['一班', '主管甲', 'g1']); assert.ok(!('shares' in r.body.assignments[0]));
    for (const u of [coach, boss]) await (await login(u)).get(U).expect(403);
    await ad.patch(`/api/coach/groups/g1/managers/${r.body.assignments[0].id}`).send({ managerName: '主管乙', managerEmail: 'boss2@b.co' }).expect(200); assert.equal((await ad.get(U)).body.assignments[0].managerName, '主管乙');
    delete process.env.MANAGER_ROLE_ENABLED; await ad.get(U).expect(404);
  });
});

describe('主管團隊頁：計畫進度', () => {
  const D = (n) => new Date(Date.now() + 8 * 3600000 + n * DAY).toISOString().slice(0, 10); const ago = (n) => new Date(Date.now() - n * DAY).toISOString();
  const items = (due1, due2) => ['1', '2'].map((k, i) => ({ id: `i${k}`, goal: `G${k}`, metric: 'M', support: '', dueDate: [due1, due2][i], actions: [{ id: `a${k}`, text: 'A' }, { id: `b${k}`, text: 'B' }] }));
  const setPlan = (x, o) => { x.db.data.developmentPlans = []; const p = x.plan(); Object.assign(p, { confirmedAt: ago(5), lastProgressAt: null, progress: {}, ...o }); return p; };
  const row = async (x, ag) => (await ag.get('/api/team').expect(200)).body.members[0].planProgress;
  test('完成率、下一個到期日、逾期、30 天沒更新', async () => {
    const x = await setup(); const b = await x.login(x.boss); assert.equal(await row(x, b), null, '沒有計畫');
    const base = { content: { startDate: D(-90), endDate: D(90), items: items(D(-1), D(20)) } };
    setPlan(x, { ...base, progress: { a1: ago(1) } }); assert.deepEqual(await row(x, b), { done: 1, total: 4, nextDue: D(-1), overdue: true, stale: false });
    setPlan(x, { ...base, progress: { a1: ago(1), b1: ago(1) } }); assert.deepEqual(await row(x, b), { done: 2, total: 4, nextDue: D(20), overdue: false, stale: false }, '行動都做完就不算逾期');
    setPlan(x, { ...base, progress: { i1: ago(1) } }); assert.equal((await row(x, b)).done, 2, '整項標完成，底下的行動都算');
    setPlan(x, { content: { ...base.content, items: items(D(0), D(20)) } }); assert.equal((await row(x, b)).overdue, false, '當天到期不算逾期');
    setPlan(x, { ...base, confirmedAt: ago(40) }); assert.equal((await row(x, b)).stale, true); setPlan(x, { ...base, confirmedAt: ago(40), lastProgressAt: ago(29) }); assert.equal((await row(x, b)).stale, false);
    setPlan(x, { ...base, progress: { i1: ago(1), i2: ago(1) }, confirmedAt: ago(40) }); assert.deepEqual(await row(x, b), { done: 4, total: 4, nextDue: null, overdue: false, stale: false }, '全部做完就不催');
  });
  test('草稿與還沒確認過的計畫不透露任何數字；已完成的不列', async () => {
    const x = await setup(); const b = await x.login(x.boss); const content = { startDate: D(-9), endDate: D(90), items: items(D(-1), D(20)) };
    setPlan(x, { status: 'draft', content: null, draft: content, confirmedAt: null }); assert.equal(await row(x, b), null); setPlan(x, { status: 'submitted', content, confirmedAt: null }); assert.equal(await row(x, b), null); setPlan(x, { status: 'done', content, completedAt: ago(1) }); assert.equal(await row(x, b), null);
    setPlan(x, { status: 'confirmed', content, draft: { ...content, items: items(D(-50), D(-40)) } }); const r = await row(x, b); assert.equal(r.nextDue, D(-1), '修改中的草稿不影響'); assert.ok(!/G1|goal|actions/.test(JSON.stringify((await b.get('/api/team')).body)));
  });
});
