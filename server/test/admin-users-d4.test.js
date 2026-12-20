import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { REVEAL_REASON_MIN } from '../src/lib/compassPrivacy.js';

// D4：用戶管理多了「最近使用日」「所屬班級」；身分還原只列真的有嚴格隱私他評資料的人；理由至少 15 字。
const iso = (ms) => new Date(ms).toISOString();
const COMPASS = 'leadership-compass';

async function setup() {
  delete process.env.RETIRED_ASSESSMENT_IDS;
  const db = createDb(':memory:');
  const pw = await hashPassword('abcdef12');
  const mk = (name, role, extra = {}) => ({ id: randomUUID(), name, email: `${name}@b.co`, role, passwordHash: pw, createdAt: iso(Date.now()), profile: { company: 'X', title: 'Y' }, ...extra });
  const admin = mk('admin', 'admin'); const coach = mk('coach', 'coach'); const a = mk('amy', 'user'); const b = mk('bob', 'user'); const loner = mk('loner', 'user');
  db.data.users.push(admin, coach, a, b, loner);
  const now = Date.now();
  db.data.groups.push(
    { id: 'g1', name: '甲班', assessmentId: 'ai-competency', coachId: coach.id, memberIds: [a.id, b.id], startDate: iso(now), endDate: iso(now + 86400000), createdAt: iso(now) },
    { id: 'g2', name: '乙班', assessmentId: 'ai-competency', coachId: coach.id, memberIds: [a.id], startDate: iso(now), endDate: iso(now + 86400000), createdAt: iso(now) },
    { id: 'g3', name: '已封存班', assessmentId: 'ai-competency', coachId: coach.id, memberIds: [a.id, loner.id], archivedAt: iso(now), archivedReason: 'closed_by_coach', createdAt: iso(now) },
  );
  const sub = (id, userId, rateeId, raterType, assessmentId = COMPASS) => ({ id, userId, userName: userId, rateeId, raterType, assessmentId, phase: 'pre', createdAt: iso(now), result: { total: 1, dimensions: [] }, answers: {} });
  db.data.submissions.push(
    sub('s1', a.id, a.id, 'self'), sub('s2', b.id, a.id, 'peer'), sub('s3', coach.id, a.id, 'manager'), // amy：羅盤有 2 筆他評
    sub('s4', loner.id, loner.id, 'self'),                                                                 // loner：只有自評
    sub('s5', a.id, b.id, 'peer', 'ai-competency'),                                                        // bob：只有別份評量的他評
  );
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const login = async (u) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }); return ag; };
  return { db, app, admin, coach, a, b, loner, login };
}

describe('/api/admin/overview：用戶的最近使用日與所屬班級', () => {
  test('lastActiveDay 取自回訪紀錄（只有日期）；groupIds 只算沒封存的班', async () => {
    const { db, admin, a, loner, login } = await setup();
    db.data.users.find((u) => u.id === a.id).activeDays = ['2027-01-03', '2027-01-09'];
    const users = (await (await login(admin)).get('/api/admin/overview').expect(200)).body.users;
    const amy = users.find((u) => u.id === a.id);
    assert.equal(amy.lastActiveDay, '2027-01-09');
    assert.deepEqual([...amy.groupIds].sort(), ['g1', 'g2'], '已封存的 g3 不算');
    const lone = users.find((u) => u.id === loner.id);
    assert.deepEqual(lone.groupIds, []);
    assert.ok(lone.lastActiveDay === null || /^\d{4}-\d{2}-\d{2}$/.test(lone.lastActiveDay), '只有日期，沒有時間');
    assert.ok(!JSON.stringify(users).includes('passwordHash'));
  });
});

describe('/api/admin/reveal-candidates', () => {
  test('只列有羅盤他評資料的受評者（含他評筆數）；只有自評或只有別份評量他評的人不列', async () => {
    const { admin, a, login } = await setup();
    const r = await (await login(admin)).get(`/api/admin/reveal-candidates?assessmentId=${COMPASS}`).expect(200);
    assert.deepEqual(r.body.candidates.map((c) => [c.id, c.raterCount]), [[a.id, 2]]);
    assert.equal(r.body.candidates[0].email, 'amy@b.co');
    assert.ok(!JSON.stringify(r.body).includes('評分者') && !/userName|answers/.test(JSON.stringify(r.body)), '只有受評者，不含任何評分者身分');
  });
  test('不是嚴格隱私的評量 400；教練與學員 403；未登入 401', async () => {
    const { admin, coach, a, app, login } = await setup();
    assert.equal((await (await login(admin)).get('/api/admin/reveal-candidates?assessmentId=ai-competency')).status, 400);
    assert.equal((await (await login(admin)).get('/api/admin/reveal-candidates')).status, 400);
    assert.equal((await (await login(coach)).get(`/api/admin/reveal-candidates?assessmentId=${COMPASS}`)).status, 403);
    assert.equal((await (await login(a)).get(`/api/admin/reveal-candidates?assessmentId=${COMPASS}`)).status, 403);
    assert.equal((await request(app).get(`/api/admin/reveal-candidates?assessmentId=${COMPASS}`)).status, 401);
  });
});

describe('身分還原的理由至少 15 字', () => {
  test('14 字被擋（REASON_REQUIRED，不洩漏評分者）；15 字可以，稽核紀錄記全文', async () => {
    const { db, admin, a, login } = await setup();
    assert.equal(REVEAL_REASON_MIN, 15);
    const ag = await login(admin);
    const url = `/api/submissions/ratee/${a.id}/reveal`;
    const short = '字'.repeat(14);
    const r1 = await ag.post(url).send({ assessmentId: COMPASS, reason: short });
    assert.equal(r1.status, 400);
    assert.equal(r1.body.code, 'REASON_REQUIRED');
    assert.match(r1.body.error, /至少 15 個字/);
    assert.equal(r1.body.submissions, undefined);
    assert.equal(db.data.auditLog.filter((e) => e.action === 'view_rater_identity').length, 0, '被擋下就不留「已查看」的紀錄');
    const full = '客訴調查需要確認評分者的真實身分與評分依據，編號 2027-001';
    const r2 = await ag.post(url).send({ assessmentId: COMPASS, reason: `  ${full}  ` });
    assert.equal(r2.status, 200);
    const e = db.data.auditLog.find((x) => x.action === 'view_rater_identity');
    assert.equal(e.reason, full, '理由全文（去掉前後空白）');
    const listed = (await ag.get('/api/admin/audit-log?action=view_rater_identity').expect(200)).body.entries[0];
    assert.equal(listed.reason, full);
  });
  test('前後空白不算字數（只有空白的理由當沒填）', async () => {
    const { admin, a, login } = await setup();
    const r = await (await login(admin)).post(`/api/submissions/ratee/${a.id}/reveal`).send({ assessmentId: COMPASS, reason: `   ${'字'.repeat(10)}   ` });
    assert.equal(r.status, 400);
  });
});
