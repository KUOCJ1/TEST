import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { getAssessment } from '../survey/data/assessments/index.js';
import { buildResult } from '../survey/utils/scoring.js';
import ResultPanel from '../survey/components/ResultPanel.jsx';
import PrintableReport from '../survey/components/PrintableReport.jsx';
import GroupPrintableReport from '../survey/components/GroupPrintableReport.jsx';
import WpvLeaderSettings from '../survey/admin/WpvLeaderSettings.jsx';
import { buildClassroomSummary } from '../survey/utils/classroom.js';
import { previousOf } from '../survey/utils/focusReport.js';
import * as front from '../survey/utils/clientThreshold.js';
import * as back from '../../server/src/lib/clientThreshold.js';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { api } from '../survey/api/client';

vi.mock('../survey/api/client', () => ({ api: {
  leaderScenarios: vi.fn(), leaderScenarioSubmit: vi.fn(), leaderGroupScenarios: vi.fn(), leaderSettings: vi.fn(), leaderSaveSettings: vi.fn(),
  myGoals: vi.fn().mockResolvedValue({ goals: [] }), learningOptions: vi.fn().mockResolvedValue(null), learningResources: vi.fn().mockResolvedValue({ resources: [] }), myReadingList: vi.fn().mockResolvedValue({ items: [] }), getCourseSurveySummary: vi.fn().mockResolvedValue({ attached: false }),
} }));
const ID = 'wpv-leader'; const cfg = getAssessment(ID);
const ans = (f) => Object.fromEntries(cfg.ALL_QUESTIONS.map((q) => [q.id, f(q)]));
const byDim = (m) => ans((q) => { const v = m[q.id.slice(0, 2)] ?? 4; return q.reversed ? 6 - v : v; });
// 假的情境題與答案：每次執行隨機產生，和真正的題目、答案無關。
const rnd = () => Math.random().toString(36).slice(2, 10);
const CH = [{ id: 'fair', label: '合理要求' }, { id: 'grey', label: '灰色地帶，需要再了解' }, { id: 'bullying', label: '可能構成霸凌' }];
const fakeItems = () => Array.from({ length: 6 }, (_, i) => ({ id: `T${i}`, text: `測試情境 ${rnd()}` }));
let portal;
beforeEach(() => { vi.clearAllMocks(); api.leaderScenarios.mockResolvedValue({ enabled: false }); api.leaderGroupScenarios.mockResolvedValue({ enabled: false }); api.learningOptions.mockResolvedValue(null); portal = document.createElement('div'); portal.id = 'report-portal'; document.body.appendChild(portal); });
afterEach(() => portal.remove());
const wrap = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe('題庫與計分', () => {
  it('21 題、5 構面、每構面 1 題反向、總分 21–105、不開放 360°', () => {
    expect(cfg.TOTAL_QUESTIONS).toBe(21); expect(cfg.DIMENSIONS).toHaveLength(5); expect([cfg.MIN_SCORE, cfg.MAX_SCORE]).toEqual([21, 105]);
    expect(cfg.DIMENSIONS.map((d) => d.questions.filter((q) => q.reversed).length)).toEqual([1, 1, 1, 1, 1]); expect(cfg.SUPPORTS_360).toBe(false); expect(cfg.ITEM_VERSION).toBe('2026-12-25'); expect(cfg.ABBR).toBe('霸凌防治');
  });
  it('反向題換算；等級切點 3.0、4.0', () => {
    expect(buildResult(byDim({ L1: 5, L2: 5, L3: 5, L4: 5, L5: 5 }), cfg).total).toBe(105); expect(buildResult(byDim({ L1: 1, L2: 1, L3: 1, L4: 1, L5: 1 }), cfg).total).toBe(21);
    expect([2.9, 3, 3.9, 4].map((v) => cfg.dimensionRating(v).label)).toEqual(['需要補強', '基本具備', '基本具備', '熟練']);
  });
});

describe('個人報告', () => {
  const result = buildResult(byDim({ L1: 4, L2: 2, L3: 3, L4: 4, L5: 5 }), cfg); const previous = buildResult(byDim({ L1: 3, L2: 1, L3: 3, L4: 4, L5: 5 }), cfg);
  it('以構面為主：等級、最弱兩構面各 3 個做法、五步五不、前後測；沒有「風格」或情境區塊（鎖住時）', async () => {
    wrap(<ResultPanel result={result} previous={{ result: previous, createdAt: '2026-11-01T00:00:00Z' }} submissionId="s1" />);
    const weak = screen.getByRole('region', { name: '最需要補的兩個構面' });
    for (const n of ['接得住', '轉得對']) expect(within(weak).getByRole('heading', { name: new RegExp(n) })).toBeInTheDocument();
    expect(within(weak).getAllByRole('listitem')).toHaveLength(6);
    const card = screen.getByRole('region', { name: '接案五步、五不' }); for (const t of ['停', '聽', '記', '轉', '護', '不壓', '不查', '不傳', '不對質', '不報復']) expect(card.textContent).toContain(t);
    expect(screen.getByRole('region', { name: '各構面' }).textContent).toMatch(/接得住.*2\.0.*需要補強.*\+1\.0/);
    await waitFor(() => expect(api.leaderScenarios).toHaveBeenCalledWith('s1')); expect(screen.queryByRole('region', { name: '情境判讀' })).toBeNull();
  });
  it('情境開放：先作答，送出後才顯示答對題數、保守、正解與理由', async () => {
    const items = fakeItems(); const reason = rnd();
    api.leaderScenarios.mockResolvedValue({ enabled: true, answered: false, items, choices: CH });
    api.leaderScenarioSubmit.mockResolvedValue({ enabled: true, answered: true, total: 6, correct: 4, conservative: 1, previousCorrect: 2, choices: CH, items: items.map((x, i) => ({ ...x, choice: 'grey', answer: CH[i % 3].id, outcome: i === 0 ? 'conservative' : 'correct', reason })) });
    wrap(<ResultPanel result={result} submissionId="s1" />);
    const sec = await screen.findByRole('region', { name: '情境判讀' }); expect(sec.textContent).not.toContain('正解：'); const btn = within(sec).getByRole('button', { name: '送出情境判讀' }); expect(btn).toBeDisabled();
    for (const g of within(sec).getAllByRole('radiogroup')) fireEvent.click(within(g).getByRole('radio', { name: CH[1].label }));
    fireEvent.click(btn); await waitFor(() => expect(sec.textContent).toMatch(/答對 4／6/)); expect(sec.textContent).toContain('保守 1'); expect(sec.textContent).toContain('上一次 2'); expect(sec.textContent).toContain(reason);
    expect(api.leaderScenarioSubmit).toHaveBeenCalledWith('s1', Object.fromEntries(items.map((x) => [x.id, 'grey'])));
  });
  it('教練看學員：還沒作答時只說還沒作答，不出現題目', async () => {
    api.leaderScenarios.mockResolvedValue({ enabled: true, answered: false }); wrap(<ResultPanel result={result} submissionId="s1" readOnly />);
    expect((await screen.findByRole('region', { name: '情境判讀' })).textContent).toContain('還沒作答');
  });
  it('A4 版有同樣的區塊，總分標為參考', async () => {
    wrap(<PrintableReport result={result} previous={{ result: previous, createdAt: '2026-11-01T00:00:00Z' }} submissionId="s1" user={{ name: '測試主管' }} submittedAt="2026-12-01T00:00:00Z" onClose={() => {}} />);
    for (const t of ['接得住', '接案五步、五不', '最需要補的兩個構面', '參考']) expect(portal.textContent).toContain(t); expect(portal.textContent).not.toMatch(/undefined|NaN/); await waitFor(() => expect(api.leaderScenarios).toHaveBeenCalled());
  });
  it('previousOf：同一人、同一份、同版本的上一次自評', () => {
    const a = { id: 'a', userId: 'u', assessmentId: ID, createdAt: '2026-11-01', result: previous }; const b = { ...a, id: 'b', createdAt: '2026-12-01', result };
    expect(previousOf([a, b, { ...a, id: 'c', userId: 'x', createdAt: '2026-11-20' }, { ...a, id: 'd', raterType: 'peer', createdAt: '2026-11-20' }, { ...a, id: 'e', createdAt: '2026-11-21', result: { ...previous, itemVersion: 'old' } }], b).id).toBe('a'); expect(previousOf([a, b], a)).toBeNull();
  });
});

describe('客戶端 5 人門檻', () => {
  const mk = (n) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, userId: `u${i}`, userName: `主管${i}號`, assessmentId: ID, raterType: 'self', phase: 'pre', createdAt: `2026-12-0${i + 1}T00:00:00Z`, result: buildResult(byDim({ L2: 2 }), cfg) }));
  const show = (n) => wrap(<GroupPrintableReport group={{ id: 'g', name: '主管班', assessmentId: ID, memberIds: mk(n).map((s) => s.userId) }} submissions={mk(n)} users={mk(n).map((s) => ({ id: s.userId, name: s.userName, email: 'x@x' }))} onClose={() => {}} />);
  it('前後端同一份規則；課堂模式也套用', () => {
    expect(front.CLIENT_MIN).toEqual(back.CLIENT_MIN); for (const id of [ID, 'disc']) expect(front.clientMinOf(id)).toBe(back.clientMinOf(id));
    expect(buildClassroomSummary({ respondents: 4, dimensionAverages: [] }, ID).available).toBe(false);
    expect(buildClassroomSummary({ respondents: 5, avgTotal: 60, avgPercent: 57, dimensionAverages: [], levelDistribution: [{ id: 'x', count: 5 }] }, ID)).toMatchObject({ available: true, avgTotal: null, avgPercent: null, levelDistribution: [] }); expect(buildClassroomSummary({ respondents: 4, dimensionAverages: [] }, 'disc').available).toBe(true);
  });
  it('客戶版 4 人：不給任何分數；教練版照舊看得到個人', () => {
    show(4); expect(portal.textContent).toContain('完成人數少於 5 位'); expect(portal.textContent).not.toContain('主管0號');
    fireEvent.click(within(portal).getByRole('button', { name: /切到教練版/ })); expect(portal.textContent).toContain('主管0號'); expect(portal.textContent).not.toContain('完成人數少於 5 位');
  });
  it('客戶版 5 人：有彙總與情境平均答對題數，沒有個人；教練版另有課程單元建議', async () => {
    api.leaderGroupScenarios.mockResolvedValue({ enabled: true, n: 5, total: 6, averageCorrect: 3.4 }); show(5);
    await waitFor(() => expect(portal.textContent).toContain('3.4')); expect(portal.textContent).toContain('接得住'); expect(portal.textContent).not.toMatch(/主管\d號/); expect(portal.textContent).not.toContain('建議的課程單元');
    // 總分只給本人與教練：客戶版不印任何由總分來的數字，也不印落點人數。
    expect(portal.textContent).not.toMatch(/總分|達成率|落點|領導力/);
    fireEvent.click(within(portal).getByRole('button', { name: /切到教練版/ })); expect(portal.textContent).toContain('建議的課程單元');
  });
});

describe('後台：情境判讀設定', () => {
  it('預設鎖住；沒填齊不能開放；儲存時送出答案與理由', async () => {
    const items = fakeItems(); api.leaderSettings.mockResolvedValue({ scenarioConfirmed: false, key: {}, items, choices: CH }); api.leaderSaveSettings.mockImplementation(async (b) => ({ scenarioConfirmed: false, key: b.key, items, choices: CH }));
    render(<ConfirmProvider><WpvLeaderSettings /></ConfirmProvider>); const sec = await screen.findByRole('region', { name: '情境判讀設定' }); expect(sec.textContent).toContain('鎖住'); const open = within(sec).getByRole('button', { name: '開放情境判讀' }); expect(open).toBeDisabled();
    for (const x of items) { fireEvent.change(within(sec).getByLabelText(`${x.id} 答案`), { target: { value: 'grey' } }); fireEvent.change(within(sec).getByLabelText(`${x.id} 理由`), { target: { value: rnd() } }); }
    fireEvent.click(within(sec).getByRole('button', { name: '儲存答案' })); await waitFor(() => expect(api.leaderSaveSettings).toHaveBeenCalledTimes(1)); expect(Object.keys(api.leaderSaveSettings.mock.calls[0][0].key)).toHaveLength(6);
    await waitFor(() => expect(within(sec).getByRole('button', { name: '開放情境判讀' })).toBeEnabled());
  });
});
