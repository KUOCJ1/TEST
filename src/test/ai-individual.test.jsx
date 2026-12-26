import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { getAssessment } from '../survey/data/assessments/index.js';
import { buildResult } from '../survey/utils/scoring.js';
import SurveyApp from '../survey/SurveyApp.jsx';
import ResultPanel from '../survey/components/ResultPanel.jsx';
import PrintableReport from '../survey/components/PrintableReport.jsx';
import GroupPrintableReport from '../survey/components/GroupPrintableReport.jsx';
import CompanyComparison from '../survey/companyMaturity/CompanyComparison.jsx';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { api } from '../survey/api/client';
import * as front from '../survey/utils/clientThreshold.js';
import * as back from '../../server/src/lib/clientThreshold.js';
import { FREQUENCY, JOBS, NEEDS, NEEDS_MAX } from '../../server/src/lib/aiIndividual.js';

vi.mock('../survey/api/client', () => ({ api: {
  assessments: vi.fn().mockResolvedValue({ assessments: [] }), aiClassAverage: vi.fn(), aiGroupSummary: vi.fn(), projects: vi.fn(), adminCompanyComparison: vi.fn(), createSubmission: vi.fn(), myGroups: vi.fn().mockResolvedValue([]), mySubmissions: vi.fn().mockResolvedValue([]),
  learningOptions: vi.fn().mockResolvedValue(null), learningResources: vi.fn().mockResolvedValue({ resources: [] }), myReadingList: vi.fn().mockResolvedValue({ items: [] }), myGoals: vi.fn().mockResolvedValue({ goals: [] }), getCourseSurveySummary: vi.fn().mockResolvedValue({ attached: false }),
} }));
const ID = 'ai-individual'; const cfg = getAssessment(ID);
const all = (v) => Object.fromEntries(cfg.ALL_QUESTIONS.map((q) => [q.id, v]));
const byDim = (m) => Object.fromEntries(cfg.ALL_QUESTIONS.map((q) => { const v = m[q.id[0]] ?? 4; return [q.id, q.reversed ? 6 - v : v]; }));
let portal;
beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); api.aiClassAverage.mockResolvedValue(null); api.myGroups.mockResolvedValue([]); api.mySubmissions.mockResolvedValue([]); portal = document.createElement('div'); portal.id = 'report-portal'; document.body.appendChild(portal); });
afterEach(() => portal.remove());
const wrap = (ui) => render(<MemoryRouter><ConfirmProvider>{ui}</ConfirmProvider></MemoryRouter>);

describe('題庫與計分', () => {
  it('24 題、6 構面、第 4 題反向；選項與伺服器一致；不開放 360°', () => {
    expect(cfg.TOTAL_QUESTIONS).toBe(24); expect(cfg.DIMENSIONS.map((d) => d.id)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']); expect(cfg.ALL_QUESTIONS.filter((q) => q.reversed).map((q) => q.id)).toEqual(['A4', 'B4', 'C4', 'D4', 'E4', 'F4']);
    expect(cfg.BACKGROUND.map((q) => q.options)).toEqual([JOBS, FREQUENCY, NEEDS]); expect(cfg.BACKGROUND[2].max).toBe(NEEDS_MAX); expect(cfg.SUPPORTS_360).toBe(false); expect([cfg.ABBR, cfg.ITEM_VERSION]).toEqual(['AI個人', '2026-12-25']);
    expect(front.CLIENT_MIN).toEqual(back.CLIENT_MIN);
  });
  it('全選 1＝48、全選 5＝96（反向題換算）；換算後全 1＝24、全 5＝120', () => {
    expect(buildResult(all(1), cfg).total).toBe(48); expect(buildResult(all(5), cfg).total).toBe(96); const dims = 'ABCDEF'.split('');
    expect(buildResult(byDim(Object.fromEntries(dims.map((d) => [d, 1]))), cfg)).toMatchObject({ total: 24 }); expect(buildResult(byDim(Object.fromEntries(dims.map((d) => [d, 5]))), cfg)).toMatchObject({ total: 120 });
  });
  it('等級與構面判讀的切點', () => {
    const lv = (t) => cfg.LEVELS.find((l) => t >= l.min && t <= l.max).badge; expect([24, 47, 48, 71, 72, 95, 96, 120].map(lv)).toEqual(['起步者', '起步者', '嘗試者', '嘗試者', '整合者', '整合者', '帶動者', '帶動者']);
    expect([2.4, 2.5, 3.4, 3.5, 4.2, 4.25, 4.3].map((v) => cfg.dimensionRating(v).label)).toEqual(['起步', '摸索中', '摸索中', '成形', '成形', '領先', '領先']);
  });
});

describe('作答', () => {
  it('不計分題沒填不能送出；需求最多 3 項；送出時一起帶', async () => {
    api.createSubmission.mockResolvedValue({ submission: { id: 's9' } }); localStorage.setItem('aiassess_draft_u_ai-individual_v3', JSON.stringify(all(3)));
    wrap(<SurveyApp assessmentId={ID} user={{ id: 'u', name: 'x' }} />); const submit = screen.getAllByRole('button', { name: /送出評測/ }).at(-1); fireEvent.click(submit);
    expect((await screen.findByText(/還有 3 題尚未作答/))).toBeInTheDocument(); expect(api.createSubmission).not.toHaveBeenCalled();
    const sec = screen.getByRole('region', { name: '基本資料與需求' }); fireEvent.click(within(sec).getByRole('radio', { name: JOBS[0] })); fireEvent.click(within(sec).getByRole('radio', { name: FREQUENCY[3] }));
    for (const n of NEEDS.slice(0, 3)) fireEvent.click(within(sec).getByRole('checkbox', { name: n })); expect(within(sec).getByRole('checkbox', { name: NEEDS[3] })).toBeDisabled();
    fireEvent.click(submit); await waitFor(() => expect(api.createSubmission).toHaveBeenCalled()); expect(api.createSubmission.mock.calls[0][0].answers).toMatchObject({ P1: JOBS[0], P2: FREQUENCY[3], N1: NEEDS.slice(0, 3) });
    expect(JSON.stringify(api.createSubmission.mock.calls[0][0].result)).not.toMatch(/"P1"|"N1"/);
  });
});

describe('個人報告', () => {
  const result = buildResult(byDim({ A: 2, F: 1 }), cfg);
  it('等級、暫定註記、最弱兩構面各 3 個練習、公司看不到個人答案、班級平均', async () => {
    api.aiClassAverage.mockResolvedValue(cfg.DIMENSIONS.map((d) => ({ id: d.id, percent: 60 }))); wrap(<ResultPanel result={result} submissionId="s1" />);
    expect(screen.getByText(result.level.badge)).toBeInTheDocument(); expect(screen.getByText(/切點為暫定/)).toBeInTheDocument(); expect(screen.getByText(/公司看不到您個人的答案/)).toBeInTheDocument();
    const weak = screen.getByRole('region', { name: '最需要補的兩個構面' }); expect(within(weak).getAllByRole('listitem')).toHaveLength(6); expect(weak.textContent).toMatch(/安全與責任.*方向與共識/);
    await waitFor(() => expect(screen.getAllByText('平均 3.0')).toHaveLength(6));
  });
  it('同班不到 3 人：不畫平均，也不拿全站平均冒充', async () => {
    wrap(<ResultPanel result={result} submissionId="s1" benchmarkDims={cfg.DIMENSIONS.map((d) => ({ id: d.id, percent: 60 }))} />); await waitFor(() => expect(api.aiClassAverage).toHaveBeenCalled()); expect(screen.queryByText('平均 3.0')).toBeNull();
  });
  it('A4 版有同樣內容', async () => {
    wrap(<PrintableReport result={result} submissionId="s1" user={{ name: '員工' }} submittedAt="2026-12-01T00:00:00Z" onClose={() => {}} />); for (const t of ['安全與責任', '公司看不到您個人的答案', '最需要補的兩個構面']) expect(portal.textContent).toContain(t); expect(portal.textContent).not.toMatch(/undefined|NaN/); await waitFor(() => expect(api.aiClassAverage).toHaveBeenCalled());
  });
});

describe('班級報告（客戶版）', () => {
  const subs = (n) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, userId: `u${i}`, userName: `員工${i}號`, assessmentId: ID, raterType: 'self', phase: 'pre', createdAt: '2026-12-01T00:00:00Z', result: buildResult(byDim({ A: 2 }), cfg) }));
  const show = (n) => wrap(<GroupPrintableReport group={{ id: 'g', name: '員工班', assessmentId: ID, memberIds: subs(n).map((s) => s.userId) }} submissions={subs(n)} users={subs(n).map((s) => ({ id: s.userId, name: s.userName, email: 'x@x' }))} onClose={() => {}} />);
  it('4 人不給任何分數；5 人給構面平均、需求與資料安全的區間，沒有個人', async () => {
    api.aiGroupSummary.mockResolvedValue({ hidden: true, min: 5 }); const a = show(4); expect(portal.textContent).toContain('完成人數少於 5 位'); expect(portal.textContent).not.toMatch(/員工\d號|方向與共識/); a.unmount();
    api.aiGroupSummary.mockResolvedValue({ n: 5, jobs: [{ label: '業務', n: 5 }], frequency: [{ label: '幾乎每天', percent: 100 }], needs: [{ label: '行銷內容', percent: 80 }], pastedBand: '25–49%' }); show(5);
    await waitFor(() => expect(portal.textContent).toContain('比例落在「25–49%」')); expect(portal.textContent).toContain('方向與共識'); expect(portal.textContent).toContain('行銷內容 80%'); expect(portal.textContent).not.toMatch(/員工\d號/);
  });
});

describe('公司與員工對照', () => {
  const dims = (v) => cfg.DIMENSIONS.map((d) => ({ id: d.id, name: `企業${d.id}`, avg: v }));
  const base = { project: { id: 'p1', name: '示範專案' }, exec: { submittedAt: '2026-12-02T00:00:00Z', dims: dims(4), needs: ['行銷內容'] }, starterOnly: false, threshold: 0.8 };
  const open = async (c) => { api.projects.mockResolvedValue({ projects: [{ id: 'p1', name: '示範專案' }] }); api.adminCompanyComparison.mockResolvedValue(c); wrap(<CompanyComparison />); await screen.findByRole('option', { name: '示範專案' }); fireEvent.change(screen.getByLabelText('客戶專案'), { target: { value: 'p1' } }); return screen.findByRole('article', { name: '公司與員工對照報告' }); };
  it('列印預覽按了才開（報告層會蓋住整個畫面），關掉就清空', async () => {
    await open({ ...base, staff: { hidden: true, min: 5 }, gaps: null }); expect(portal).toBeEmptyDOMElement(); fireEvent.click(screen.getByRole('button', { name: /列印預覽/ })); expect(portal.textContent).toContain('高層看法與員工實況'); fireEvent.click(within(portal).getByRole('button', { name: /關閉/ })); expect(portal).toBeEmptyDOMElement();
  });
  it('有落差標示、需求對照與「方向參考」註記', async () => {
    const a = await open({ ...base, staff: { n: 6, dims: dims(3), needs: [{ label: '行銷內容', percent: 50 }] }, gaps: cfg.DIMENSIONS.map((d, i) => ({ id: d.id, diff: 1, note: i ? null : '高層看法明顯較樂觀' })) });
    expect(a.textContent).toContain('兩份題目不同，對照是方向參考'); expect(a.textContent).toContain('高層看法明顯較樂觀'); expect(a.textContent).toContain('+1.0'); expect(a.textContent).toMatch(/行銷內容員工 50%高層有選/);
  });
  it('員工不到 5 人：只看得到高層那一邊，並說明原因', async () => { const a = await open({ ...base, staff: { hidden: true, min: 5 }, gaps: null }); expect(a.textContent).toContain('員工完成人數少於 5 位'); expect(a.textContent).not.toContain('高層看法明顯'); expect(within(a).queryByRole('region', { name: '需求對照' })).toBeNull(); });
});
