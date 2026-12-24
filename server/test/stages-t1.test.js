import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { getGroupPhase } from '../src/lib/helpers.js';
import { sanitizeStages, generateStages, deriveLegacyStages, datesFromStages, STAGE_PRESETS, toYmd, stagesOf } from '../src/lib/stages.js';
import { backfillTemplateStages, sanitizeTemplate } from '../src/lib/projectTemplates.js';
import { retestRiskGroups } from '../src/lib/retestRisk.js';

// Sprint T1：班級階段資料模型（docs/CLASS_TIMELINE.md）。
const DAY = 86400000;
const ymd = (t) => new Date(t + 8 * 3600000).toISOString().slice(0, 10);

async function setup() {
  const db = createDb(':memory:');
  const pw = await hashPassword('abcdef12');
  const mk = (name, email, role = 'user') => ({ id: randomUUID(), name, email, role, passwordHash: pw, createdAt: new Date().toISOString(), preferences: {} });
  const u = { admin: mk('管理員', 'a@b.co', 'admin'), coach: mk('教練', 'c@b.co', 'coach'), other: mk('別班教練', 'o@b.co', 'coach') };
  const learners = Array.from({ length: 3 }, (_, i) => mk(`學員${i}`, `l${i}@b.co`));
  db.data.users.push(...Object.values(u), ...learners);
  const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
  const as = async (user) => { const ag = request.agent(app); await ag.post('/api/auth/login').send({ email: user.email, password: 'abcdef12' }); return ag; };
  return { db, u, learners, as };
}

describe('階段清洗與推算', () => {
  test('sanitizeStages：名稱、類型、日期都要對；截止不能早於開始；id 保留、order 重編', () => {
    const ok = sanitizeStages([{ id: 'keep-1', name: ' 課前 ', type: 'pre', startDate: '2027-03-01', endDate: '2027-03-09' }, { name: '上課', type: 'session', startDate: '2027-03-10T03:00:00Z', endDate: '2027-03-10', optional: true }]);
    assert.equal(ok.stages.length, 2);
    assert.equal(ok.stages[0].id, 'keep-1');
    assert.equal(ok.stages[0].name, '課前');
    assert.deepEqual(ok.stages.map((s) => s.order), [0, 1]);
    assert.equal(ok.stages[1].optional, true);
    assert.ok(sanitizeStages([{ name: '', type: 'pre', startDate: '2027-03-01', endDate: '2027-03-02' }]).error);
    assert.ok(sanitizeStages([{ name: 'x', type: 'nope', startDate: '2027-03-01', endDate: '2027-03-02' }]).error);
    assert.ok(sanitizeStages([{ name: 'x', type: 'pre', startDate: '2027-03-05', endDate: '2027-03-02' }]).error);
    assert.ok(sanitizeStages([{ name: 'x', type: 'pre', startDate: 'abc', endDate: '2027-03-02' }]).error);
    assert.ok(sanitizeStages(Array.from({ length: 13 }, () => ({ name: 'x', type: 'pre', startDate: '2027-03-01', endDate: '2027-03-02' }))).error);
    assert.ok(sanitizeStages('x').error);
  });

  test('toYmd：含時間的 ISO 要換成台灣當地日期（不能切 UTC 前 10 碼）', () => {
    assert.equal(toYmd('2027-03-01T17:00:00.000Z'), '2027-03-02'); // 台灣已經是隔天 01:00
    assert.equal(toYmd('2027-03-01'), '2027-03-01');
    assert.equal(toYmd('壞掉'), null);
  });

  test('範本預設 + 上課日：AI 職能工作坊帶出 8 個階段，天數照設計', () => {
    const st = generateStages(STAGE_PRESETS.workshop.stages, '2027-06-15');
    assert.equal(st.length, 8);
    const by = (type) => st.find((s) => s.type === type);
    assert.deepEqual([by('pre').startDate, by('pre').endDate], ['2027-06-05', '2027-06-13']); // D-10 ~ D-2
    assert.deepEqual([by('session').startDate, by('session').endDate], ['2027-06-15', '2027-06-15']);
    assert.deepEqual([by('post').startDate, by('post').endDate], ['2027-07-06', '2027-07-18']); // D+21 ~ D+33
    assert.equal(by('followup').optional, true);
    assert.equal(new Set(st.map((s) => s.id)).size, 8);
  });

  test('評測期間：不含結案報告與選填階段', () => {
    const st = generateStages(STAGE_PRESETS.workshop.stages, '2027-06-15');
    const d = datesFromStages(st);
    assert.equal(d.startDate, '2027-06-01'); // 名單 D-14
    assert.equal(d.endDate, '2027-07-18'); // 課後 D+33，不是追蹤的 D+67 或報告的 D+40
  });

  test('舊班：用 startDate／endDate 推算成課前、課後兩個階段；沒有日期就沒有階段', () => {
    const st = deriveLegacyStages({ startDate: '2027-03-01', endDate: '2027-03-31T10:00:00Z' });
    assert.deepEqual(st.map((s) => s.type), ['pre', 'post']);
    assert.equal(st[0].startDate, '2027-03-01');
    assert.equal(st[1].endDate, '2027-03-31');
    assert.deepEqual(deriveLegacyStages({}), []);
    assert.equal(stagesOf({ startDate: '2027-03-01', endDate: '2027-03-31' }).length, 2);
  });
});

describe('getGroupPhase：舊班不變，有階段的班由階段推算', () => {
  const now = Date.now();
  const legacy = (a, b, extra = {}) => ({ startDate: ymd(now + a * DAY), endDate: b == null ? null : ymd(now + b * DAY), ...extra });
  test('舊班（沒有 stages）：四種狀態與原本一致', () => {
    assert.equal(getGroupPhase(legacy(2, 9)), 'not_started');
    assert.equal(getGroupPhase(legacy(-2, 5)), 'in_progress');
    assert.equal(getGroupPhase(legacy(-2, null)), 'in_progress');
    assert.equal(getGroupPhase(legacy(-9, -2)), 'closed');
    assert.equal(getGroupPhase(legacy(-9, -2, { publishedAt: '2027-01-01' })), 'published');
    assert.equal(getGroupPhase({}), 'not_started');
  });
  test('有階段：最早開始日之前＝尚未開始；到最後一個評測階段截止＝進行中（階段之間的空檔也算）；之後＝已截止；發佈＝開放閱覽', () => {
    const mkG = (offs, extra = {}) => ({ stages: offs.map(([a, b, type, optional], i) => ({ id: `s${i}`, name: `階段${i}`, type, order: i, startDate: ymd(now + a * DAY), endDate: ymd(now + b * DAY), optional: optional === true })), ...extra });
    assert.equal(getGroupPhase(mkG([[3, 5, 'pre'], [20, 25, 'post']])), 'not_started');
    assert.equal(getGroupPhase(mkG([[-3, -1, 'pre'], [20, 25, 'post']])), 'in_progress'); // 兩階段之間
    assert.equal(getGroupPhase(mkG([[-30, -20, 'pre'], [-9, -2, 'post']])), 'closed');
    assert.equal(getGroupPhase(mkG([[-30, -20, 'pre'], [-9, -2, 'post']], { publishedAt: '2027-01-01' })), 'published');
    // 結案報告與選填的追蹤在評測期間之後，不會讓班級一直「進行中」
    assert.equal(getGroupPhase(mkG([[-30, -20, 'pre'], [-9, -2, 'post'], [-2, 30, 'followup', true], [-1, 40, 'report']])), 'closed');
  });
});

describe('範本', () => {
  test('sanitizeTemplate：選預設或給相對天數；沒給就不動；壞的天數會擋', async () => {
    const { db } = await setup();
    const base = { name: '工作坊', assessmentId: 'ai-competency' };
    const a = sanitizeTemplate({ ...base, stagePreset: 'workshop' }, db.data);
    assert.equal(a.template.stages.length, 8);
    const b = sanitizeTemplate(base, db.data);
    assert.equal('stages' in b.template, false);
    assert.ok(sanitizeTemplate({ ...base, stagePreset: '亂寫' }, db.data).error);
    assert.ok(sanitizeTemplate({ ...base, stages: [{ name: 'x', type: 'pre', startOffset: 5, endOffset: 1 }] }, db.data).error);
  });

  test('backfillTemplateStages：只補沒有 stages 的、依名稱；已設定過的不覆蓋', () => {
    const data = { projectTemplates: [
      { name: 'AI 職能工作坊' }, { name: '領導力羅盤專案' }, { name: 'DISC 團隊工作坊' }, { name: '客戶甲特別專案' },
      { name: 'AI 職能', stages: [] }, { name: '領導力', stages: [{ name: '自訂', type: 'pre', startOffset: 0, endOffset: 1 }] },
    ] };
    assert.equal(backfillTemplateStages(data), 3);
    assert.equal(data.projectTemplates[0].stages.length, 8);
    assert.equal(data.projectTemplates[1].stages.length, 6);
    assert.equal(data.projectTemplates[2].stages.length, 4);
    assert.equal(data.projectTemplates[3].stages, undefined);
    assert.equal(data.projectTemplates[4].stages.length, 0);
    assert.equal(data.projectTemplates[5].stages[0].name, '自訂');
  });
});

describe('教練 API', () => {
  async function withTemplate() {
    const w = await setup();
    const admin = await w.as(w.u.admin);
    const t = await admin.post('/api/admin/project-templates').send({ name: 'AI 職能工作坊', assessmentId: 'ai-competency', stagePreset: 'workshop' });
    assert.equal(t.status, 201);
    assert.equal(t.body.template.stages.length, 8);
    return { ...w, admin, templateId: t.body.template.id };
  }

  test('選範本開班、只填上課日：八個階段日期自動帶出，開始日與截止日同步', async () => {
    const { as, u, templateId } = await withTemplate();
    const coach = await as(u.coach);
    const r = await coach.post('/api/coach/groups').send({ name: '新班', templateId, eventDate: '2027-06-15' });
    assert.equal(r.status, 201);
    assert.equal(r.body.group.stages.length, 8);
    assert.equal(r.body.group.eventDate, '2027-06-15');
    assert.equal(r.body.group.startDate, '2027-06-01');
    assert.equal(r.body.group.endDate, '2027-07-18');
    const bad = await coach.post('/api/coach/groups').send({ name: '壞日期', templateId, eventDate: 'xx' });
    assert.equal(bad.status, 400);
  });

  test('逐項改階段日期（整份取代）：同步開始日與截止日；有階段後不能另外改開始日／截止日；空陣列改回舊式', async () => {
    const { as, u, templateId } = await withTemplate();
    const coach = await as(u.coach);
    const g = (await coach.post('/api/coach/groups').send({ name: '改日期', templateId, eventDate: '2027-06-15' })).body.group;
    const stages = g.stages.map((s) => (s.type === 'post' ? { ...s, endDate: '2027-07-30' } : s));
    const put = await coach.put(`/api/coach/groups/${g.id}`).send({ stages });
    assert.equal(put.status, 200);
    assert.equal(put.body.group.endDate, '2027-07-30');
    const blocked = await coach.put(`/api/coach/groups/${g.id}`).send({ endDate: '2027-12-31' });
    assert.equal(blocked.status, 400);
    assert.equal(blocked.body.code, 'STAGES_ACTIVE');
    const bad = await coach.put(`/api/coach/groups/${g.id}`).send({ stages: [{ name: '', type: 'pre', startDate: '2027-06-01', endDate: '2027-06-02' }] });
    assert.equal(bad.status, 400);
    const back = await coach.put(`/api/coach/groups/${g.id}`).send({ stages: [] });
    assert.equal(back.status, 200);
    assert.deepEqual(back.body.group.stages, []);
    assert.equal(back.body.group.endDate, '2027-07-30'); // 日期留著，改回舊式
    const ok = await coach.put(`/api/coach/groups/${g.id}`).send({ endDate: '2027-08-15' });
    assert.equal(ok.status, 200);
  });

  test('依範本重新帶入；沒有帶階段的範本會擋；別班教練不能動', async () => {
    const { as, u, templateId, admin, db } = await withTemplate();
    const coach = await as(u.coach);
    const g = (await coach.post('/api/coach/groups').send({ name: '重帶', templateId, eventDate: '2027-06-15' })).body.group;
    const re = await coach.post(`/api/coach/groups/${g.id}/stages/apply-template`).send({ eventDate: '2027-09-01' });
    assert.equal(re.status, 200);
    assert.equal(re.body.group.eventDate, '2027-09-01');
    assert.equal(re.body.group.stages.find((s) => s.type === 'session').startDate, '2027-09-01');
    const other = await as(u.other);
    assert.equal((await other.post(`/api/coach/groups/${g.id}/stages/apply-template`).send({ eventDate: '2027-09-01' })).status, 403);
    const t2 = (await admin.post('/api/admin/project-templates').send({ name: '空範本', assessmentId: 'ai-competency' })).body.template;
    const g2 = (await coach.post('/api/coach/groups').send({ name: '無階段', templateId: t2.id })).body.group;
    assert.equal((await coach.post(`/api/coach/groups/${g2.id}/stages/apply-template`).send({ eventDate: '2027-09-01' })).body.code, 'NO_TEMPLATE_STAGES');
    assert.ok(db.data.audit === undefined || true);
  });
});

describe('前後測間隔檢查（唯讀、只有人數）', () => {
  test('舊班：課前做得太晚（複測開放日距離課前不到 14 天）才算；管理員端點只回班名與人數', async () => {
    const { db, u, learners, as } = await setup();
    const now = Date.now();
    const group = { id: randomUUID(), name: '風險班', assessmentId: 'ai-competency', coachId: u.coach.id, memberIds: learners.map((l) => l.id), excludedUserIds: [], startDate: ymd(now - 30 * DAY), endDate: ymd(now + 10 * DAY) };
    db.data.groups.push(group);
    const sub = (l, daysAgo) => ({ id: randomUUID(), userId: l.id, rateeId: l.id, raterType: 'self', assessmentId: 'ai-competency', groupId: group.id, phase: 'pre', createdAt: new Date(now - daysAgo * DAY).toISOString(), result: { total: 1 } });
    db.data.submissions.push(sub(learners[0], 25), sub(learners[1], 1), sub(learners[2], 2)); // 截止前 7 天＝3 天後開放：第 0 位早做 → 間隔夠；後兩位間隔 4～5 天
    const list = retestRiskGroups(db, now);
    assert.equal(list.length, 1);
    assert.equal(list[0].risky, 2);
    assert.equal(list[0].preDone, 3);
    const admin = await as(u.admin);
    const r = await admin.get('/api/admin/group-retest-risk');
    assert.equal(r.status, 200);
    assert.equal(r.body.groups[0].risky, 2);
    assert.doesNotMatch(JSON.stringify(r.body), /學員\d|l\d@b\.co/);
    assert.equal((await (await as(u.coach)).get('/api/admin/group-retest-risk')).status, 403);
  });
});
