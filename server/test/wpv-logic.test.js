import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  bankApproved, buildReport, finalizeSurvey, launchSurvey, openForm, sendBatch, statusOf, submitAnswer, surveyTypeOf, launchBlock,
} from '../src/lib/engagement.js';
import { currentBank as engagementBank } from '../src/lib/engagementBank.js';
import { currentBank as wpvBank } from '../src/lib/wpvBank.js';
import { band5, DEFAULT_WPV_SETTINGS, overallOf, lightOf, validateWpvSettings, preventionList } from '../src/lib/wpv.js';

const db0 = () => ({ data: {}, persist() {} });
const DAY = 86400000;
const T0 = Date.parse('2026-12-28T04:00:00Z');

/** 建一個已發出的場次，回傳可以逐份作答的連結代碼。 */
async function launched(db, { people, type = 'wpv', ...extra }) {
  const s = { id: 's1', orgName: '測試公司', title: '盤點', startDate: '2026-12-01', endDate: '2026-12-31', updatedAt: '2026-12-01T00:00:00Z', companyContact: '人資 分機 100', ...(type ? { surveyType: type } : {}), ...extra };
  (db.data.engagementSurveys ??= []).push(s);
  db.data.engagementInvitees = people.map((p, i) => ({ id: `i${i}`, surveyId: s.id, name: `員工${i}`, email: `p${i}@example.com`, dept: '', team: '', level: '', ...p }));
  launchSurvey(db, s, T0);
  const mails = [];
  let r; do { r = await sendBatch(db, s, { send: async (m) => { mails.push(m); return { ok: true }; } }); } while (r.remaining);
  const byEmail = Object.fromEntries(mails.map((m) => [m.to, /engage#(\S+)/.exec(m.text)[1]]));
  return { s, mails, codes: people.map((_, i) => byEmail[`p${i}@example.com`]) };
}
const BANK = wpvBank();
const answersOf = (score = 4, over = {}) => ({ ...Object.fromEntries(BANK.items.map((q) => [q.id, q.reverse ? 6 - score : score])), ...Object.fromEntries(BANK.experience.map((q) => [q.id, 0])), ...over });
const send = (db, code, answers, comments) => submitAnswer(db, { code, answers, comments }, T0 + 1000);
const close = (db, s) => { s.closedAt = new Date(T0 + 2000).toISOString(); finalizeSurvey(db, s, T0 + 3000); };
const CLOSED = T0 + 5000;
const people = (n, dept = '') => Array.from({ length: n }, () => ({ dept }));

describe('wpv 題庫', () => {
  test('28 題、6 構面、每構面 1 題反向；D4 才有不適用；經歷 6 題、來源與開放題各 1 題', () => {
    assert.equal(BANK.version, '2026-12-25.draft1');
    assert.equal(BANK.items.length, 28);
    assert.deepEqual(BANK.axes.map((a) => a.id), ['D1', 'D2', 'D3', 'D4', 'D5', 'D6']);
    for (const a of BANK.axes) assert.equal(BANK.items.filter((q) => q.axis === a.id && q.reverse).length, 1, a.id);
    assert.deepEqual([...new Set(BANK.items.filter((q) => q.na).map((q) => q.axis))], ['D4']);
    assert.deepEqual(BANK.experience.map((q) => q.id), ['X1', 'X2', 'X3', 'X4', 'X5', 'X6']);
    assert.equal(BANK.source.id, 'X7');
    assert.deepEqual(BANK.open.map((q) => q.id), ['O1']);
  });
  test('兩種調查的題庫核可互不影響，版本字串相同也不會誤核可', () => {
    const db = db0();
    db.data.engagementBankApprovals = [{ id: 'v', version: '2026-12-25.draft1', approvedAt: 'x' }]; // 沒有 surveyType＝敬業度
    assert.equal(bankApproved(db, '2026-12-25.draft1'), true);
    assert.equal(bankApproved(db, '2026-12-25.draft1', 'wpv'), false);
  });
});

describe('舊場次（沒有 surveyType）行為不變', () => {
  test('視為敬業度：題庫、信件主旨、作答、報告都和原本一樣', async () => {
    const db = db0();
    const { s, mails, codes } = await launched(db, { people: people(5), type: null });
    assert.equal(surveyTypeOf(s), 'engagement');
    assert.deepEqual(s.bank, engagementBank());
    assert.equal(mails[0].subject, '測試公司：匿名工作意見調查');
    const form = openForm(db, codes[0], T0 + 1).body;
    assert.deepEqual(Object.keys(form), ['orgName', 'title', 'endDate', 'items', 'open', 'commentMax']);
    assert.equal(form.commentMax, 500);
    for (const c of codes) assert.equal(send(db, c, Object.fromEntries(s.bank.items.map((q) => [q.id, 4]))).status, 200);
    close(db, s);
    const r = buildReport(db, s);
    assert.deepEqual(Object.keys(r), ['bank', 'minGroup', 'groupBy', 'invited', 'total', 'units']);
    assert.deepEqual(r.total.axes.engage, { avg: 4, positive: 100 });
    assert.deepEqual([...new Set(db.data.engagementTallies.map((t) => t.kind))], ['unit']);
  });
});

describe('wpv 匿名規則', () => {
  test('受邀不到 10 人不能開始；敬業度仍是 5 人', () => {
    assert.equal(launchBlock({ surveyType: 'wpv' }, 9)?.code, 'TOO_FEW');
    assert.equal(launchBlock({ surveyType: 'wpv' }, 10), null);
    assert.equal(launchBlock({}, 4)?.code, 'TOO_FEW');
    assert.equal(launchBlock({}, 5), null);
  });
  test('開放題開啟時，受邀不到 30 人不能開始', () => {
    assert.equal(launchBlock({ surveyType: 'wpv', openEnabled: true }, 29)?.code, 'OPEN_NEEDS_MORE');
    assert.equal(launchBlock({ surveyType: 'wpv', openEnabled: true }, 30), null);
  });
  test('經歷題與來源只存在全公司層級，單位與層級的累計裡沒有任何 X 題', async () => {
    for (const groupBy of ['unit', 'level']) {
      const db = db0();
      const { s, codes } = await launched(db, { groupBy, people: [...Array(12)].map((_, i) => ({ dept: i < 6 ? '甲' : '乙', level: i < 6 ? '員' : '長' })) });
      for (const c of codes) assert.equal(send(db, c, answersOf(4, { X1: 2, X7: ['manager'] })).status, 200);
      for (const t of db.data.engagementTallies) {
        const hasX = Object.keys(t.counts).some((k) => k.startsWith('X'));
        assert.equal(hasX, t.kind === 'company', `${t.kind} ${t.groupId}`);
        if (t.kind === 'company') assert.equal(t.groupId, 'root');
      }
      close(db, s);
      for (const u of buildReport(db, s, {}, CLOSED).units) assert.ok(!JSON.stringify(u).includes('X1'));
    }
  });
  test('全場回覆不到 10 人：不給任何經歷數字，截止後連累計也刪掉', async () => {
    const db = db0();
    const { s, codes } = await launched(db, { people: people(12) });
    for (const c of codes.slice(0, 9)) send(db, c, answersOf(4, { X1: 1, X7: ['peer'] }));
    close(db, s);
    assert.deepEqual(buildReport(db, s).experience, { hidden: true, min: 10 });
    assert.equal(db.data.engagementTallies.some((t) => t.kind === 'company'), false);
  });
  test('10 人以上：只給 5% 一級的區間，沒有人數與精確比例', async () => {
    const db = db0();
    const { s, codes } = await launched(db, { people: people(12) });
    codes.slice(0, 12).forEach((c, i) => send(db, c, answersOf(4, i < 5 ? { X1: 1, X7: ['manager', 'peer'] } : i === 5 ? { X6: 1 } : {})));
    close(db, s);
    const { experience: e } = buildReport(db, s);
    assert.equal(e.any, '40%–44%'); // 5/12 = 41.7%
    assert.equal(e.monthly, '0%–4%');
    assert.equal(e.items.find((q) => q.id === 'X6').any, '5%–9%');
    assert.equal(e.sources.find((x) => x.id === 'manager').share, '40%–44%');
    assert.equal(/"(n|count|answered)"/.test(JSON.stringify(e)), false);
  });
  test('不到 5 個人回答來源時，來源分布不顯示，累計也刪掉', async () => {
    const db = db0();
    const { s, codes } = await launched(db, { people: people(12) });
    codes.forEach((c, i) => send(db, c, answersOf(4, i < 4 ? { X1: 1, X7: ['manager'] } : {})));
    close(db, s);
    assert.equal(buildReport(db, s).experience.sources, null);
    assert.equal(db.data.engagementTallies.some((t) => 'X7' in t.counts), false);
  });
  test('「不想回答」的人不算進分母；某題回答不到 10 人就不顯示那一題', async () => {
    const db = db0();
    const { s, codes } = await launched(db, { people: people(12) });
    codes.forEach((c, i) => send(db, c, answersOf(4, i < 3 ? { X2: 'skip' } : {})));
    close(db, s);
    const { experience: e } = buildReport(db, s);
    assert.equal(e.items.find((q) => q.id === 'X2').hidden, true);
    assert.equal(e.items.find((q) => q.id === 'X1').any, '0%–4%');
  });
  test('有 X1–X5 任一題 ≥1 才需要填來源；沒有經歷的人送了來源也不會被存', async () => {
    const db = db0();
    const { codes } = await launched(db, { people: people(12) });
    assert.equal(send(db, codes[0], answersOf(4, { X3: 1 })).status, 400);
    assert.equal(send(db, codes[0], answersOf(4, { X3: 1, X7: ['nope'] })).status, 400);
    assert.equal(send(db, codes[0], answersOf(4, { X3: 1, X7: ['skip'] })).status, 200);
    assert.equal(send(db, codes[1], answersOf(4, { X6: 3, X7: ['manager'] })).status, 200);
    const row = db.data.engagementTallies.find((t) => t.kind === 'company');
    assert.deepEqual(row.counts.X7, [0, 0, 0, 0, 1]);
  });
  test('經歷題必填、值不合法就退回，而且連結沒有被用掉', async () => {
    const db = db0();
    const { codes } = await launched(db, { people: people(10) });
    for (const over of [{ X1: undefined }, { X1: 5 }, { X1: '1' }, { 'D1-1': 'na' }, { 'D4-1': 0 }]) assert.equal(send(db, codes[0], answersOf(4, over)).status, 400, JSON.stringify(over));
    assert.equal(send(db, codes[0], answersOf(4, { 'D4-1': 'na' })).status, 200);
  });
  test('開放題預設關閉：表單沒有這題，硬送也不存；開啟後上限 100 字、滿 5 則才留', async () => {
    const db = db0();
    const a = await launched(db, { people: people(12) });
    assert.deepEqual(openForm(db, a.codes[0], T0 + 1).body.open, []);
    send(db, a.codes[0], answersOf(), { O1: '多一點尊重' });
    assert.equal((db.data.engagementComments ?? []).length, 0);
    const db2 = db0();
    const b = await launched(db2, { people: people(30), openEnabled: true });
    assert.equal(openForm(db2, b.codes[0], T0 + 1).body.commentMax, 100);
    assert.equal(send(db2, b.codes[0], answersOf(), { O1: '字'.repeat(101) }).status, 400);
    for (const c of b.codes.slice(0, 4)) assert.equal(send(db2, c, answersOf(), { O1: '多一點尊重' }).status, 200);
    assert.deepEqual(Object.keys(db2.data.engagementComments[0]).sort(), ['id', 'questionId', 'surveyId', 'text']);
    close(db2, b.s);
    assert.equal(db2.data.engagementComments.length, 0);
  });
  test('D4 選「很少接觸外部人員」不計入；回答不到 5 人就不顯示 D4，其他構面照常', async () => {
    const db = db0();
    const NA = { 'D4-1': 'na', 'D4-2': 'na', 'D4-3': 'na', 'D4-4': 'na' };
    const { s, codes } = await launched(db, { people: people(12) });
    codes.forEach((c, i) => send(db, c, answersOf(4, i < 4 ? {} : NA)));
    close(db, s);
    const { total } = buildReport(db, s);
    assert.equal(total.axes.D4.hidden, true);
    assert.equal(total.items.find((q) => q.id === 'D4-1').hidden, true);
    assert.equal(total.axes.D1.avg, 4);
    assert.equal(db.data.engagementTallies.some((t) => Object.keys(t.counts).some((k) => k.startsWith('D4') && t.counts[k].some(Boolean))), false, '截止後不留不到 5 人的次數');
  });
  test('D4 的互補遮蔽：全公司減去看得到的單位，不會剩下 1 到 4 個人的 D4', async () => {
    const db = db0();
    const NA = { 'D4-1': 'na', 'D4-2': 'na', 'D4-3': 'na', 'D4-4': 'na' };
    const { s, codes } = await launched(db, { people: [...people(8, '甲'), ...people(8, '乙')] });
    // 甲 8 人都答 D4，乙只有 1 人答：公司 9 人，減掉甲就是那 1 個人。
    codes.forEach((c, i) => send(db, c, answersOf(4, i < 9 ? {} : NA)));
    const before = buildReport(db, s);
    close(db, s);
    const after = buildReport(db, s);
    for (const r of [before, after]) {
      const u = Object.fromEntries(r.units.map((x) => [x.name, x]));
      assert.equal(u['測試公司'].axes.D4.hidden, undefined);
      assert.equal(u['甲'].axes.D4.hidden, true, '甲的 D4 要一起遮');
      assert.equal(u['乙'].axes.D4.hidden, true);
      assert.equal(u['甲'].axes.D1.avg, 4);
    }
    assert.deepEqual(after, before, '截止收斂後畫面結果不變');
  });
  test('單位不到 5 人回覆不顯示（沿用敬業度的互補遮蔽）', async () => {
    const db = db0();
    const { s, codes } = await launched(db, { people: [...people(7, '甲'), ...people(7, '乙')] });
    codes.forEach((c, i) => { if (i < 7 || i < 10) send(db, c, answersOf()); });
    close(db, s);
    const u = Object.fromEntries(buildReport(db, s).units.map((x) => [x.name, x]));
    assert.equal(u['乙'].visible, false);
    assert.equal(u['甲'].visible, false, '減去甲就是乙的 3 個人');
  });
});

describe('wpv 計分與判讀', () => {
  test('全部最好＝5 分、全部最差＝1 分（反向題有換算）', async () => {
    for (const [score, positive, light] of [[5, 100, 'green'], [1, 0, 'red']]) {
      const db = db0();
      const { s, codes } = await launched(db, { people: people(10) });
      for (const c of codes) send(db, c, answersOf(score));
      close(db, s);
      const { total } = buildReport(db, s);
      for (const a of BANK.axes) assert.deepEqual(total.axes[a.id], { avg: score, positive, light }, a.id);
      assert.ok(total.items.every((q) => q.avg === score && q.positive === positive));
    }
  });
  test('燈號切點：紅 <3.0、黃 3.0–3.7、綠 ≥3.8，標示暫定', () => {
    const c = DEFAULT_WPV_SETTINGS;
    assert.deepEqual([2.9, 3, 3.7, 3.8].map((v) => lightOf(v, c)), ['red', 'yellow', 'yellow', 'green']);
    assert.equal(c.provisional, true);
  });
  test('整體判讀三種結果與門檻', () => {
    const base = { lights: ['green'], anyRate: 0, severeRate: 0 };
    const o = (x) => overallOf({ ...base, ...x }, DEFAULT_WPV_SETTINGS).id;
    assert.equal(o({}), 'stable');
    assert.equal(o({ lights: ['green', 'yellow'] }), 'watch');
    assert.equal(o({ anyRate: 0.2 }), 'watch');
    assert.equal(o({ anyRate: 0.19 }), 'stable');
    assert.equal(o({ lights: ['red'] }), 'priority');
    assert.equal(o({ severeRate: 0.1 }), 'priority');
    assert.equal(o({ anyRate: null, severeRate: null }), 'stable');
  });
  test('X5（外部人員）每月以上不會單獨觸發「需優先處理」，X1–X4 才會', async () => {
    for (const [q, want] of [['X5', 'stable'], ['X1', 'priority']]) {
      const db = db0();
      const { s, codes } = await launched(db, { people: people(20) });
      codes.forEach((c, i) => send(db, c, answersOf(4, i < 2 ? { [q]: 2, X7: ['external'] } : {})));
      close(db, s);
      assert.equal(buildReport(db, s).overall.id, want, q);
    }
  });
  test('5% 區間', () => {
    assert.deepEqual([0, 0.049, 0.05, 0.1, 0.149, 0.999, 1].map(band5), ['0%–4%', '0%–4%', '5%–9%', '10%–14%', '10%–14%', '95%–99%', '100%']);
  });
  test('設定要合理才收：紅黃切點順序、比例範圍', () => {
    assert.equal(validateWpvSettings(DEFAULT_WPV_SETTINGS).ok, true);
    assert.equal(validateWpvSettings({ ...DEFAULT_WPV_SETTINGS, redBelow: 3.9 }).ok, false);
    assert.equal(validateWpvSettings({ ...DEFAULT_WPV_SETTINGS, priorityRate: 1.5 }).ok, false);
    assert.equal(validateWpvSettings(null).ok, false);
  });
  test('預防措施依受邀人數級距', () => {
    assert.deepEqual([10, 30, 100].map((n) => preventionList(n).length), [1, 2, 3]);
  });
});

describe('wpv 填答頁固定文字與信件', () => {
  test('表單一律帶求助資訊、公司窗口與三點提醒，不看作答內容', async () => {
    const db = db0();
    const { codes, mails } = await launched(db, { people: people(10) });
    const { body } = openForm(db, codes[0], T0 + 1);
    assert.equal(body.notice, '這份問卷不是申訴管道，填答不會啟動調查。需要協助請使用公司申訴管道：人資 分機 100；勞動部 1955 勞工諮詢申訴專線；衛福部 1925 安心專線。');
    assert.equal(body.tips.length, 3);
    const done = send(db, codes[0], answersOf());
    assert.deepEqual(done.body, { ok: true });
    assert.match(mails[0].text, /1955/);
    assert.doesNotMatch(mails[0].subject, /霸凌|不法侵害/);
  });
  test('截止滿 30 天清名單與連結、滿 1 年刪累計（含經歷累計）', async () => {
    const { sweepEngagement } = await import('../src/lib/engagement.js');
    const db = db0();
    const { s, codes } = await launched(db, { people: people(12) });
    for (const c of codes) send(db, c, answersOf());
    s.closedAt = new Date(T0 + 2000).toISOString();
    sweepEngagement(db, T0 + 31 * DAY);
    assert.equal(statusOf(s, T0 + 31 * DAY), 'closed');
    assert.equal(db.data.engagementInvitees.length + db.data.engagementTokens.length, 0);
    assert.ok(db.data.engagementTallies.some((t) => t.kind === 'company'));
    sweepEngagement(db, T0 + 366 * DAY);
    assert.equal(db.data.engagementTallies.length, 0);
  });
});
