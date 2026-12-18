import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultSettings, itemsOf, scoreResponse, consistencyFlags, toleranceOf, followUps, respondentReport, prepSheet,
  versionForG1, sanitizeDraft, missingFields, validateSettings, publicConfig,
} from '../src/lib/companyMaturity.js';

const S = defaultSettings();
const N = { n1: ['業務報價與開發'], n2: ['省時間少加班'], n3: ['不知道從哪開始'], n4a: '半年', n4b: '10 萬內', n5: '', n6: false };
const mk = (version, fn) => ({
  version, g1: version === 'starter' ? '完全沒有，公司裡沒人用在工作上' : '部分部門或流程有在用', p1: '11–30', p2: '製造',
  answers: Object.fromEntries(itemsOf(version).map((i) => [i.id, fn(i)])), n: { ...N }, sx: version === 'starter' ? '沒有' : null,
});
const score = (d) => scoreResponse(d, S);

test('題庫結構：完整版 24 題（6 題反向）、起步版 12 題無反向', () => {
  assert.equal(itemsOf('full').length, 24);
  assert.equal(itemsOf('full').filter((i) => i.reverse).length, 6);
  assert.equal(itemsOf('starter').length, 12);
  assert.equal(itemsOf('starter').filter((i) => i.reverse).length, 0);
});

test('驗收：完整版全選 5 → 96；全選 1 → 48；全選 3 → 72（流程整合期下限）', () => {
  assert.equal(score(mk('full', () => 5)).total, 96);
  assert.equal(score(mk('full', () => 5)).level.label, 'AI 組織進化期');
  assert.equal(score(mk('full', () => 1)).total, 48);
  assert.equal(score(mk('full', () => 1)).level.label, 'AI 試用探索期');
  const s3 = score(mk('full', () => 3));
  assert.equal(s3.total, 72);
  assert.equal(s3.level.label, 'AI 流程整合期');
});

test('驗收：非反向題全 5、反向題全 1 → 120、組織進化期', () => {
  const s = score(mk('full', (i) => (i.reverse ? 1 : 5)));
  assert.equal(s.total, 120);
  assert.equal(s.level.label, 'AI 組織進化期');
  assert.ok(s.dims.every((d) => d.sum === 20 && d.avg === 5 && d.band === '領先'));
});

test('驗收：起步版全 1 → 12 先打底；全 5 → 60 條件具備；起步版對應「AI 觀望期」並加註', () => {
  const lo = score(mk('starter', () => 1));
  assert.equal(lo.total, 12);
  assert.equal(lo.level.label, '先打底');
  assert.deepEqual(lo.stage, { label: 'AI 觀望期', sub: '先打底' });
  const hi = score(mk('starter', () => 5));
  assert.equal(hi.total, 60);
  assert.equal(hi.level.label, '條件具備');
  assert.equal(score(mk('starter', () => 3)).level.label, '可以起步');
});

test('驗收：G1「完全沒有」→ 起步版，其題目沒有反向題；其餘三個選項 → 完整版', () => {
  assert.equal(versionForG1('完全沒有，公司裡沒人用在工作上'), 'starter');
  assert.equal(versionForG1('只有少數人私下用，公司沒有統一做法'), 'full');
  assert.equal(versionForG1('部分部門或流程有在用'), 'full');
  assert.equal(versionForG1('多數部門都在用，且有規則'), 'full');
  assert.equal(itemsOf('starter').some((i) => i.reverse), false);
});

test('驗收：E1=5、E3=5 → E3 換算為 1、差距 4、出現一致性旗標；其餘配對一致時只有這一組', () => {
  const d = mk('full', (i) => (i.reverse ? 1 : 5));
  d.answers.E3 = 5; // 反向題答 5 → 換算 1
  const flags = consistencyFlags(d, S);
  assert.equal(flags.length, 1);
  assert.equal(flags[0].pair, 'E1↔E3');
  assert.equal(flags[0].gap, 4);
  assert.equal(flags[0].b.converted, 1);
  assert.equal(consistencyFlags(mk('full', () => 3), S).length, 0);
  assert.equal(consistencyFlags(mk('starter', () => 1), S).length, 0);
});

test('一致性旗標只出現在預備單，受測者報告不含旗標、燈號與預備單欄位', () => {
  const d = mk('full', (i) => (i.reverse ? 1 : 5));
  d.answers.E3 = 5;
  const resp = { id: 'r1', ...d, submittedAt: '2026-12-18T00:00:00Z' };
  const report = respondentReport(resp, S, { bookingUrl: 'https://x.test/b' });
  const text = JSON.stringify(report);
  for (const banned of ['flag', 'light', 'tolerance', 'followUps', 'consistency', '矛盾', '承受度']) assert.ok(!text.includes(banned), banned);
  const sheet = prepSheet(resp, { name: '王', email: 'a@b.c', profile: { company: 'X 公司', title: '總經理' } }, S);
  assert.equal(sheet.flags.length, 1);
  assert.ok(sheet.followUps.some((f) => f.priority === 1));
});

test('驗收：N4b「不想回答」不納入資源承受度平均', () => {
  const base = mk('full', () => 3);
  const withBudget = toleranceOf({ ...base, n: { ...N, n4b: '未編列' } }, S);
  const skipped = toleranceOf({ ...base, n: { ...N, n4b: '不想回答' } }, S);
  assert.ok(withBudget.resource.sources.includes('N4b'));
  assert.ok(!skipped.resource.sources.includes('N4b'));
  assert.equal(skipped.resource.avg, 3); // 只剩 A2、C2、E4（都是 3）
  assert.equal(withBudget.resource.avg, 2.5); // (3+3+3+1)/4
  assert.equal(withBudget.resource.light, 'yellow');
});

test('承受度燈號：紅 <2.5、黃 2.5–3.4、綠 ≥3.5，反向題先換算', () => {
  const lo = toleranceOf(mk('full', (i) => (i.reverse ? 5 : 1)), S); // 換算後全 1
  assert.equal(lo.risk.light, 'red');
  assert.equal(lo.risk.avg, 1);
  const hi = toleranceOf(mk('full', (i) => (i.reverse ? 1 : 5)), S);
  assert.equal(hi.risk.light, 'green');
  assert.deepEqual(hi.risk.sources.sort(), ['F1', 'F2', 'F3', 'F4']);
});

test('構面判讀：用下限切點，4.25 歸「成形」', () => {
  const d = mk('full', () => 3);
  d.answers.A1 = 5; d.answers.A2 = 4; d.answers.A4 = 4; d.answers.A3 = 1; // 換算 5+4+5+4 = 18 → 4.5
  assert.equal(score(d).dims[0].band, '領先');
  d.answers.A3 = 3; d.answers.A1 = 5; d.answers.A2 = 5; d.answers.A4 = 4; // 5+5+3+4 = 17 → 4.25
  assert.equal(score(d).dims[0].avg, 4.25);
  assert.equal(score(d).dims[0].band, '成形');
});

test('追問規則：依優先序、最多 6 條；起步版只會出現適用的規則', () => {
  const d = mk('full', (i) => (i.reverse ? 5 : 1)); // 換算後全 1：所有構面都低
  d.n = { n1: ['財務會計與報表', '業務報價與開發'], n2: ['省時間少加班'], n3: ['資安與機密外洩', 'AI 出錯誰負責'], n4a: '3 個月', n4b: '未編列', n5: '報價常出錯', n6: false };
  const list = followUps(d, S);
  assert.equal(list.length, 6);
  assert.deepEqual(list.map((f) => f.priority), [...list.map((f) => f.priority)].sort((a, b) => a - b));
  assert.equal(list[0].priority, 2); // 沒有一致性旗標，從規則 2 開始
  const r8 = followUps(d, { ...S, followUpLimit: 12 }).find((f) => f.priority === 8);
  assert.match(r8.context, /財務會計與報表/);
  const st = mk('starter', () => 1);
  st.n = { ...N, n3: ['成本效益不明'], n4a: '3 個月', n4b: '未編列', n5: '' };
  const sl = followUps(st, S);
  assert.deepEqual(sl.map((f) => f.priority), [10, 11]);
});

test('驗收：N6 未勾選 → 報告仍可產生，但沒有預約按鈕；勾選才有', () => {
  const d = mk('full', () => 3);
  const off = respondentReport({ id: 'a', ...d, submittedAt: 'x' }, S, { bookingUrl: 'https://x.test/b' });
  assert.equal(off.booking, null);
  assert.equal(off.consentContact, false);
  assert.ok(off.dims.length === 6 && off.weakest.length === 2);
  const on = respondentReport({ id: 'b', ...d, n: { ...N, n6: true }, submittedAt: 'x' }, S, { bookingUrl: 'https://x.test/b' });
  assert.equal(on.booking.url, 'https://x.test/b');
});

test('起步版 SX：答「有」或「不確定」顯示治理提醒，答「沒有」不顯示，也不影響分數', () => {
  const mkS = (sx) => ({ id: 'z', ...mk('starter', () => 3), sx, submittedAt: 'x' });
  assert.ok(respondentReport(mkS('有'), S).governanceReminder);
  assert.ok(respondentReport(mkS('不確定'), S).governanceReminder);
  assert.equal(respondentReport(mkS('沒有'), S).governanceReminder, null);
  assert.equal(respondentReport(mkS('有'), S).total, respondentReport(mkS('沒有'), S).total);
});

test('低分安慰語只在最低一級顯示；報告用語不含負面字眼', () => {
  const lo = respondentReport({ id: 'a', ...mk('full', (i) => (i.reverse ? 5 : 1)), submittedAt: 'x' }, S);
  assert.ok(lo.lowScoreNote);
  assert.equal(respondentReport({ id: 'a', ...mk('full', () => 3), submittedAt: 'x' }, S).lowScoreNote, null);
  assert.doesNotMatch(JSON.stringify([lo, publicConfig(S).copy]), /落後|不及格/);
});

test('sanitizeDraft：拒絕不屬於版本的題號、超出範圍的分數、超過上限的多選', () => {
  const ok = { version: 'full', answers: { A1: 4 }, n: { n1: ['行銷內容'] } };
  assert.equal(sanitizeDraft(ok).ok, true);
  assert.equal(sanitizeDraft({ ...ok, answers: { S1: 3 } }).ok, false);
  assert.equal(sanitizeDraft({ ...ok, answers: { A1: 6 } }).ok, false);
  assert.equal(sanitizeDraft({ ...ok, n: { n1: ['行銷內容', '研發設計', '資料分析與決策', '其他'] } }).ok, false);
  assert.equal(sanitizeDraft({ ...ok, n: { n3: ['亂寫'] } }).ok, false);
  assert.equal(sanitizeDraft({ ...ok, g1: '亂寫' }).ok, false);
  assert.equal(sanitizeDraft({ ...ok, version: 'x' }).ok, false);
  assert.equal(sanitizeDraft({ ...ok, n: { n5: 'a'.repeat(999) } }).draft.n.n5.length, 300);
});

test('missingFields：缺什麼就列什麼；填滿後為空', () => {
  const d = sanitizeDraft({ version: 'full', answers: {}, n: {} }).draft;
  const miss = missingFields(d);
  assert.ok(miss.includes('N1') && miss.includes('員工人數'));
  const full = mk('full', () => 3);
  assert.deepEqual(missingFields(sanitizeDraft(full).draft), []);
});

test('validateSettings：預設設定通過；切點有空隙、燈號顛倒、未知條件都會被擋', () => {
  assert.equal(validateSettings(S).ok, true);
  const bad1 = defaultSettings(); bad1.full.levels[1].min = 50;
  assert.equal(validateSettings(bad1).ok, false);
  const bad2 = defaultSettings(); bad2.lights = { redBelow: 4, greenFrom: 3 };
  assert.equal(validateSettings(bad2).ok, false);
  const bad3 = defaultSettings(); bad3.rules[0].all = [{ type: 'whatever' }];
  assert.equal(validateSettings(bad3).ok, false);
  const bad4 = defaultSettings(); bad4.budgetScores['未編列'] = 9;
  assert.equal(validateSettings(bad4).ok, false);
  const ok = defaultSettings(); ok.full.levels[1].min = 50; ok.full.levels[0].max = 49;
  assert.equal(validateSettings(ok).ok, true);
});

test('改設定會改變結果（不寫死）：把觀望期上限調高，原本的探索期分數就變觀望期', () => {
  const custom = defaultSettings();
  custom.full.levels[0].max = 59; custom.full.levels[1].min = 60; custom.full.levels[1].max = 71;
  assert.equal(validateSettings(custom).ok, true);
  assert.equal(scoreResponse(mk('full', () => 1), custom).level.label, 'AI 觀望期'); // 48 分
});

test('給前端的題庫設定不含反向、承受度、配對', () => {
  const t = JSON.stringify(publicConfig(S).items);
  for (const banned of ['reverse', 'tolerance', 'pair']) assert.ok(!t.includes(banned), banned);
});
