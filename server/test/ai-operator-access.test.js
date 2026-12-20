import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createDb } from '../src/db.js';
import { createOperatorRouter } from '../src/routes/operator.js';
import { archiveGroup } from '../src/lib/groupArchive.js';
import { setup, makeGroup, addSelfSubmission } from './helpers/operatorHarness.js';

// E3：三級權限（預設拒絕）。A 直接做、B 進核准（只建立待核准）、C 一律 403。

let savedEnv;
beforeEach(() => { savedEnv = { ...process.env }; process.env.AI_OPERATOR_ENABLED = 'true'; delete process.env.AI_OPERATOR_ALLOWED_IPS; });
afterEach(() => { process.env = savedEnv; });

const concrete = (path) => path.replace(/:(\w+)/g, (_m, n) => (n === 'inviteId' ? 'inv-x' : 'x'));

describe('E3 預設拒絕：每個營運員端點都必須宣告等級', () => {
  test('列舉路由：每條路由都在登錄表裡、等級只能是 A／B／C，沒有漏宣告的', () => {
    const db = createDb(':memory:');
    const router = createOperatorRouter({ db });
    const registered = new Set(router.registry.map((r) => `${r.method} ${r.path}`));
    const actual = [];
    for (const layer of router.stack) {
      if (!layer.route) continue;
      for (const m of Object.keys(layer.route.methods)) actual.push(`${m.toUpperCase()} ${layer.route.path}`);
    }
    assert.ok(actual.length >= 40, `路由數量太少：${actual.length}`);
    for (const r of actual) assert.ok(registered.has(r), `營運員路由沒有宣告等級：${r}`);
    for (const r of router.registry) assert.ok(['A', 'B', 'C'].includes(r.tier), `等級不合法：${r.method} ${r.path}`);
    assert.equal(registered.size, actual.length, '登錄表與實際路由數量一致');
  });

  test('沒宣告的路徑與方法：金鑰正確也一律 403', async () => {
    const { op } = await setup();
    for (const [m, p] of [['get', '/nonexistent'], ['post', '/anything/else'], ['delete', '/status'], ['put', '/groups'], ['get', '/'], ['patch', '/groups']]) {
      const r = await op(m, p);
      assert.equal(r.status, 403, `${m} ${p}`);
      assert.equal(r.body.code, 'OPERATOR_FORBIDDEN');
    }
  });

  test('C 級（不開放）逐項用真實金鑰驗證：一律 403，而且什麼都沒被改', async () => {
    const { db, op, coach, learners } = await setup();
    const g = makeGroup(db, coach, learners);
    addSelfSubmission(db, learners[0], g, 'pre', 3);
    const before = JSON.stringify({ u: db.data.users.length, s: db.data.submissions, g: db.data.groups.length, k: db.data.aiOperatorKeys.length });
    const router = createOperatorRouter({ db });
    const denied = router.registry.filter((r) => r.tier === 'C');
    assert.ok(denied.length >= 20);
    for (const r of denied) {
      const res = await op(r.method.toLowerCase(), concrete(r.path)).send({});
      assert.equal(res.status, 403, `${r.method} ${r.path} 應該不開放`);
      assert.equal(res.body.code, 'OPERATOR_FORBIDDEN');
    }
    assert.equal(JSON.stringify({ u: db.data.users.length, s: db.data.submissions, g: db.data.groups.length, k: db.data.aiOperatorKeys.length }), before);
    // 規格列出的「不開放」每一類都要有對應的明確項目。
    const has = (m, p) => assert.ok(denied.some((r) => r.method === m && r.path === p), `缺少 C 級項目 ${m} ${p}`);
    has('PATCH', '/submissions/:id'); has('DELETE', '/users/:id'); has('GET', '/users/:id/360'); has('GET', '/groups/:id/submissions');
    has('GET', '/company-maturity/responses/:id'); has('PUT', '/privacy-policy'); has('POST', '/keys'); has('POST', '/identity-reveal'); has('POST', '/groups/:id/unarchive');
  });

  test('上架已下架題庫（L9D、70 題）：403；其他題庫可開關', async () => {
    const { db, op } = await setup();
    db.data.assessments.push({ id: 'leadership-9d-x', name: '已下架', enabled: false, retired: true });
    const retired = await op('patch', '/assessments/leadership-9d-x/enabled').send({ enabled: true });
    assert.equal(retired.status, 403); assert.equal(retired.body.code, 'ASSESSMENT_RETIRED');
    assert.equal(db.data.assessments.find((a) => a.id === 'leadership-9d-x').enabled, false);
    const target = db.data.assessments.find((a) => !a.retired);
    const off = await op('patch', `/assessments/${target.id}/enabled`).send({ enabled: false });
    assert.equal(off.status, 200); assert.deepEqual(off.body, { id: target.id, enabled: false });
    assert.equal((await op('patch', `/assessments/${target.id}/enabled`).send({ enabled: 'yes' })).status, 400);
    assert.equal((await op('patch', '/assessments/not-there/enabled').send({ enabled: true })).status, 404);
  });

  test('輸入白名單：不認得的欄位直接 400（memberIds、role 等都進不去）', async () => {
    const { op, coach, db, learners } = await setup();
    const g = makeGroup(db, coach, []);
    const r1 = await op('post', '/groups').send({ coachId: coach.id, name: '新班', memberIds: [learners[0].id] });
    assert.equal(r1.status, 400); assert.equal(r1.body.code, 'UNKNOWN_FIELD');
    const r2 = await op('patch', `/groups/${g.id}`).send({ memberIds: [learners[0].id] });
    assert.equal(r2.status, 400);
    assert.deepEqual(g.memberIds, []);
    const r3 = await op('patch', `/groups/${g.id}`).send({ coachId: 'someone' });
    assert.equal(r3.status, 400);
  });
});

describe('E3 A 級：直接做', () => {
  test('建立班級、改名稱與日期、報到碼、查詢；回應只有白名單欄位', async () => {
    const { db, op, coach } = await setup();
    const bad = await op('post', '/groups').send({ coachId: 'nobody', name: '新班' });
    assert.equal(bad.status, 400); assert.equal(bad.body.code, 'BAD_COACH');
    const made = await op('post', '/groups').send({ coachId: coach.id, name: '  營運員建的班  ', companyName: '乙公司', targetHeadcount: 12 });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const id = made.body.group.id;
    assert.equal(made.body.group.name, '營運員建的班');
    assert.equal(made.body.group.coachName, 'coach');
    assert.ok(!('memberIds' in made.body.group) && !('coachId' in made.body.group) && !('joinCode' in made.body.group));
    const cur = () => db.data.groups.find((g) => g.id === id);
    assert.equal(cur().coachId, coach.id);

    const upd = await op('patch', `/groups/${id}`).send({ name: '改過的名稱', startDate: '2027-01-10', endDate: '2027-02-10' });
    assert.equal(upd.status, 200, JSON.stringify(upd.body));
    assert.equal(upd.body.group.name, '改過的名稱');
    assert.equal(cur().name, '改過的名稱');

    const code = await op('post', `/groups/${id}/join-code`);
    assert.equal(code.status, 200);
    assert.match(code.body.joinCode, /\S+/);
    assert.ok(code.body.joinUrl.includes(code.body.joinCode));
    const off = await op('delete', `/groups/${id}/join-code`);
    assert.equal(off.status, 200); assert.equal(off.body.joinCode, null);
    assert.equal(cur().joinCode, null);

    const list = await op('get', '/groups');
    assert.equal(list.status, 200);
    assert.ok(list.body.groups.some((g) => g.id === id));
    for (const g of list.body.groups) assert.ok(!('memberIds' in g) && !('joinCode' in g) && !('groupComment' in g));
    const detail = await op('get', `/groups/${id}`);
    assert.equal(detail.body.group.completed, null, '少於 3 位受測者時不給完成人數');
    assert.equal((await op('get', '/groups/not-there')).status, 404);
  });

  test('班級報告彙總：少於 3 人不給分數；達 3 人才給彙總；排除管理員、教練與測試帳號', async () => {
    const { db, op, coach, admin, learners, mk } = await setup();
    const g = makeGroup(db, coach, learners.slice(0, 2));
    addSelfSubmission(db, learners[0], g, 'pre', 3); addSelfSubmission(db, learners[1], g, 'pre', 4);
    let r = await op('get', `/groups/${g.id}/report`);
    assert.equal(r.status, 200);
    assert.equal(r.body.report.phases.pre.available, false);
    assert.ok(!JSON.stringify(r.body).includes('"average"'), '未達門檻不能出現任何平均分數');

    // 管理員、教練、測試帳號進班也不能湊人數。
    const test1 = mk('t1', 'user', { isTest: true }); db.data.users.push(test1);
    g.memberIds.push(admin.id, coach.id, test1.id);
    for (const u of [admin, coach, test1]) addSelfSubmission(db, u, g, 'pre', 5);
    r = await op('get', `/groups/${g.id}/report`);
    assert.equal(r.body.report.phases.pre.available, false, '非受測者與測試資料不能湊滿 3 人');
    assert.equal(r.body.report.learnerCount, 2);

    g.memberIds.push(learners[2].id); addSelfSubmission(db, learners[2], g, 'pre', 5);
    r = await op('get', `/groups/${g.id}/report`);
    assert.equal(r.body.report.phases.pre.available, true);
    assert.equal(r.body.report.phases.pre.completed, 3);
    assert.deepEqual(r.body.report.phases.pre.dimensions, [{ id: 'd1', name: '構面一', average: 4 }]);
    assert.ok(!JSON.stringify(r.body).includes(learners[0].id), '彙總不含任何個人 id');
    assert.equal(r.body.report.phases.post.available, false);
  });

  test('已封存班級：寫入 409、讀取也 409', async () => {
    const { db, op, coach, learners } = await setup();
    const g = makeGroup(db, coach, learners);
    archiveGroup(db, g, { reason: 'closed_by_coach' });
    for (const [m, p, body] of [['patch', `/groups/${g.id}`, { name: 'x' }], ['post', `/groups/${g.id}/join-code`, undefined], ['post', `/groups/${g.id}/stages/apply-template`, { eventDate: '2027-01-01' }], ['post', `/groups/${g.id}/members`, { add: [learners[0].id] }], ['post', `/groups/${g.id}/close`, undefined], ['post', `/groups/${g.id}/notify`, { type: 'remind' }]]) {
      const r = await (body ? op(m, p).send(body) : op(m, p));
      assert.equal(r.status, 409, `${m} ${p}`);
      assert.equal(r.body.code, 'GROUP_ARCHIVED');
    }
    assert.equal((await op('get', `/groups/${g.id}`)).status, 409);
    assert.equal((await op('get', `/groups/${g.id}/report`)).status, 409);
    assert.ok(!(await op('get', '/groups')).body.groups.some((x) => x.id === g.id), '列表不含封存班');
  });

  test('改企業 AI 成熟度設定：驗證失敗會被擋下並說明；狀態端點不含金鑰與個資', async () => {
    const { op } = await setup();
    const bad = await op('put', '/company-maturity/config').send({ settings: { nonsense: true } });
    assert.equal(bad.status, 400);
    assert.equal((await op('put', '/company-maturity/config').send({ extra: 1 })).status, 400);
    const st = await op('get', '/status');
    assert.equal(st.status, 200);
    const dump = JSON.stringify(st.body);
    assert.ok(!dump.includes('aiop_') && !/sk-or-/.test(dump) && !dump.includes('@'), '狀態不含金鑰與 Email');
    assert.ok('operator' in st.body && 'groups' in st.body && 'ai' in st.body);
  });
});

describe('E3 B 級：需確認（只建立待核准，不立刻執行）', () => {
  test('每一項都回 202 與 approvalId，資料完全沒變', async () => {
    const { db, op, coach, learners } = await setup();
    const g = makeGroup(db, coach, learners.slice(0, 2));
    const outsider = learners[3];
    const snapshot = () => JSON.stringify({ g: db.data.groups, u: db.data.users.map((x) => x.disabled) });
    const before = snapshot();
    const calls = [
      op('post', `/groups/${g.id}/members`).send({ add: [outsider.id], remove: [learners[0].id] }),
      op('post', `/users/${learners[1].id}/disable`),
      op('post', `/groups/${g.id}/close`),
      op('post', `/groups/${g.id}/notify`).send({ type: 'remind' }),
      op('post', '/company-maturity/config/reset'),
    ];
    for (const p of calls) {
      const r = await p;
      assert.equal(r.status, 202, JSON.stringify(r.body));
      assert.ok(r.body.approvalId && r.body.expiresAt);
    }
    assert.equal(snapshot(), before, 'B 級在核准前不能改任何資料');
    assert.equal(db.data.aiOperatorApprovals.length, calls.length);
  });

  test('前提不成立時當場回錯（不建立待核准）：不存在的學員、管理員帳號、沒草稿', async () => {
    const { db, op, coach, learners, admin } = await setup();
    const g = makeGroup(db, coach, learners.slice(0, 2));
    assert.equal((await op('post', `/groups/${g.id}/members`).send({ add: ['ghost'] })).status, 409);
    assert.equal((await op('post', `/groups/${g.id}/members`).send({ remove: [learners[3].id] })).status, 409, '不在班上的人');
    assert.equal((await op('post', `/groups/${g.id}/members`).send({ add: 'x' })).status, 400);
    assert.equal((await op('post', `/groups/${g.id}/members`).send({})).status, 409, '空的變更');
    assert.equal((await op('post', `/users/${admin.id}/disable`)).status, 409, '管理員帳號不能由營運員停用');
    assert.equal((await op('post', '/users/ghost/disable')).status, 404);
    assert.equal((await op('post', '/assessments/ai-competency/content/publish')).status, 409, '沒有草稿');
    assert.equal((await op('post', `/groups/${g.id}/notify`).send({ type: 'spam' })).status, 400);
    assert.equal(db.data.aiOperatorApprovals?.length ?? 0, 0);
  });

  test('寄信類：待核准內容只有收件人數與範本，後台列表不含名單與內容快照', async () => {
    const { db, op, coach, learners, adminAgent } = await setup();
    const g = makeGroup(db, coach, learners);
    const r = await op('post', `/groups/${g.id}/notify`).send({ type: 'remind-goals' });
    assert.equal(r.status, 202);
    assert.match(r.body.summary, /全班 4 位受測者/);
    assert.match(r.body.summary, /設定發展目標提醒/);
    const a = await adminAgent();
    const list = await a.get('/api/admin/ai-operator/approvals');
    assert.equal(list.status, 200);
    const dump = JSON.stringify(list.body);
    for (const l of learners) assert.ok(!dump.includes(l.id) && !dump.includes(l.email), '待核准清單不含學員名單');
    assert.ok(!dump.includes('payload'));
  });
});
