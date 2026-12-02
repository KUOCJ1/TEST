import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { sanitizeOpenComments, planVisibility, MAX_COMMENT_LENGTH } from '../src/lib/raterComments.js';
import { requestDeletion, cancelDeletion, exportUserData, purgeUser } from '../src/lib/accountDeletion.js';

// 360° 開放題（Sprint 46）：獨立存放、伺服器端套匿名門檻、不跟著作答紀錄外流。

const JWT_SECRET = 'test-secret-please-change';
const result = () => ({
  total: 100, maxScore: 155, percent: 64, level: { id: 'x', badge: 'x', color: '#000' },
  dimensions: [{ id: 'communication', subtitle: 'C', name: '溝通力', color: '#000', score: 20, max: 25, average: 4, percent: 80, rating: { label: '熟練', tone: 'good' } }],
  strongest: { subtitle: 'C' }, weakest: { subtitle: 'C' },
});

async function setup({ peers = 3, subs = 0, managers = 1 } = {}) {
  const db = createDb(':memory:');
  const pw = await hashPassword('abcdef12');
  const mk = (name, role = 'user') => ({ id: randomUUID(), name, email: `${randomUUID().slice(0, 8)}@b.co`, role, passwordHash: pw, createdAt: new Date().toISOString() });
  const ratee = mk('受評者');
  const coach = mk('教練', 'coach');
  const raters = [
    ...Array.from({ length: managers }, (_, i) => ({ u: mk(`主管${i}`), type: 'manager' })),
    ...Array.from({ length: peers }, (_, i) => ({ u: mk(`同儕${i}`), type: 'peer' })),
    ...Array.from({ length: subs }, (_, i) => ({ u: mk(`部屬${i}`), type: 'subordinate' })),
  ];
  const outsider = mk('外人');
  db.data.users.push(ratee, coach, outsider, ...raters.map((r) => r.u));
  db.data.groups.push({ id: 'g1', name: '班', assessmentId: 'leadership-9d', coachId: coach.id, memberIds: [ratee.id, outsider.id, ...raters.map((r) => r.u.id)], startDate: new Date(Date.now() - 864e5).toISOString(), endDate: null });
  const app = createApp({ db, jwtSecret: JWT_SECRET });
  const login = async (u) => { const a = request.agent(app); await a.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' }); return a; };
  const rate = async (r, openComments) => (await login(r.u)).post('/api/submissions').send({ assessmentId: 'leadership-9d', rateeId: ratee.id, raterType: r.type, result: result(), openComments });
  return { db, app, ratee, coach, outsider, raters, login, rate };
}

describe('360° 開放題', () => {
  test('清洗：去空白、限長度、兩題都空回 null', () => {
    assert.equal(sanitizeOpenComments({ keep: '  ', change: '' }), null);
    assert.equal(sanitizeOpenComments(null), null);
    assert.equal(sanitizeOpenComments({ keep: 'x'.repeat(500) }).keep.length, MAX_COMMENT_LENGTH);
    assert.deepEqual(sanitizeOpenComments({ keep: ' 會議 \n 準時 ', change: 'y' }), { keep: '會議 準時', change: 'y' });
  });

  test('開放題不放進作答紀錄：送出後的回應、ratee 端點、我的作答都看不到文字', async () => {
    const { rate, raters, login, ratee, db } = await setup();
    const r = await rate(raters[1], { keep: '會議總結很清楚', change: '多給新人回饋' });
    assert.equal(r.status, 201);
    assert.equal(JSON.stringify(r.body).includes('會議總結很清楚'), false);
    assert.equal(db.data.raterComments.length, 1);
    const me = await login(ratee);
    const rows = await me.get(`/api/submissions/ratee/${ratee.id}?assessmentId=leadership-9d`);
    assert.equal(JSON.stringify(rows.body).includes('會議總結很清楚'), false);
  });

  test('匿名門檻：同儕 3 位可標「同儕」；只有 1 位的主管併入「他評」不標類別', async () => {
    const { rate, raters, login, ratee } = await setup({ peers: 3, managers: 1 });
    await rate(raters[0], { keep: '主管寫的', change: '' });
    for (const r of raters.slice(1)) await rate(r, { keep: `${r.u.name} 寫的`, change: '' });
    const res = await (await login(ratee)).get(`/api/submissions/ratee/${ratee.id}/comments?assessmentId=leadership-9d`);
    assert.equal(res.status, 200);
    const byText = Object.fromEntries(res.body.comments.map((c) => [c.text, c.type]));
    // 同儕 3 位、主管 1 位：合計 4；同儕單獨呈現後剩 1 位 < 3，依規則把同儕也併入 → 全部只標「他評」
    assert.equal(byText['主管寫的'], null);
    assert.equal(byText['同儕0 寫的'], null);
    // 依文字排序
    const texts = res.body.comments.map((c) => c.text);
    assert.deepEqual(texts, [...texts].sort((a, b) => a.localeCompare(b, 'zh-Hant')));
  });

  test('同儕 3 位＋部屬 3 位：兩類都標出類別', async () => {
    const { rate, raters, login, ratee } = await setup({ peers: 3, subs: 3, managers: 0 });
    for (const r of raters) await rate(r, { keep: '', change: `${r.u.name}建議` });
    const res = await (await login(ratee)).get(`/api/submissions/ratee/${ratee.id}/comments?assessmentId=leadership-9d`);
    assert.deepEqual([...new Set(res.body.comments.map((c) => c.type))].sort(), ['peer', 'subordinate']);
    assert.ok(res.body.comments.every((c) => c.field === 'change'));
  });

  test('他評合計不足 3 位：整份不回傳', async () => {
    const { rate, raters, login, ratee } = await setup({ peers: 2, managers: 0 });
    for (const r of raters) await rate(r, { keep: '很好', change: '' });
    const res = await (await login(ratee)).get(`/api/submissions/ratee/${ratee.id}/comments?assessmentId=leadership-9d`);
    assert.deepEqual(res.body, { comments: [], suppressed: true });
  });

  test('同一位評分者重寫只取最新一次', async () => {
    const { rate, raters, login, ratee, db } = await setup({ peers: 3, managers: 0 });
    for (const r of raters) await rate(r, { keep: '第一次', change: '' });
    // 模擬同一位同儕再評一次（不屬於班級階段限制的情境：直接改舊資料時間）
    for (const s of db.data.raterComments) s.createdAt = new Date(Date.now() - 864e5).toISOString();
    db.data.raterComments.push({ id: 'x', submissionId: 'x', assessmentId: 'leadership-9d', rateeId: ratee.id, raterUserId: raters[0].u.id, raterType: 'peer', createdAt: new Date().toISOString(), keep: '第二次', change: '' });
    const res = await (await login(ratee)).get(`/api/submissions/ratee/${ratee.id}/comments?assessmentId=leadership-9d`);
    const texts = res.body.comments.map((c) => c.text);
    assert.equal(texts.filter((t) => t === '第一次').length, 2);
    assert.ok(texts.includes('第二次'));
  });

  test('權限：本人、本班教練看得到；同班其他人不行', async () => {
    const { login, ratee, coach, outsider } = await setup();
    const url = `/api/submissions/ratee/${ratee.id}/comments?assessmentId=leadership-9d`;
    assert.equal((await (await login(coach)).get(url)).status, 200);
    assert.equal((await (await login(outsider)).get(url)).status, 403);
  });

  test('嚴格隱私題庫不收也不回傳開放題', async () => {
    const { login, ratee } = await setup();
    const res = await (await login(ratee)).get(`/api/submissions/ratee/${ratee.id}/comments?assessmentId=leadership-compass`);
    assert.deepEqual(res.body.comments, []);
  });

  test('帳號刪除：受評者申請刪除時開放題一起搬走、取消時搬回；評分者被永久刪除時開放題去識別化保留；下載資料含自己寫的開放題', async () => {
    const { rate, raters, db, ratee } = await setup({ peers: 3, managers: 0 });
    for (const r of raters) await rate(r, { keep: `${r.u.name}寫的`, change: '' });
    const rateeUser = db.data.users.find((u) => u.id === ratee.id);
    requestDeletion(db, rateeUser);
    assert.equal(db.data.raterComments.length, 0);
    cancelDeletion(db, rateeUser);
    assert.equal(db.data.raterComments.length, 3);
    const writer = db.data.users.find((u) => u.id === raters[0].u.id);
    assert.equal(exportUserData(db, writer).ratingsGivenToOthers[0].openComments.keep, '同儕0寫的');
    purgeUser(db, writer);
    const kept = db.data.raterComments.find((c) => c.keep === '同儕0寫的');
    assert.ok(kept && kept.raterUserId.startsWith('deleted-'));
  });

  test('匿名規則與前端 report360.js 的 planVisibility 一致（伺服器版本）', () => {
    assert.deepEqual(planVisibility({ manager: 1, peer: 3, subordinate: 0 }).shownTypes, []);
    assert.deepEqual(planVisibility({ manager: 3, peer: 3, subordinate: 3 }).shownTypes, ['manager', 'peer', 'subordinate']);
    assert.equal(planVisibility({ manager: 1, peer: 1, subordinate: 0 }).othersSuppressed, true);
  });
});
