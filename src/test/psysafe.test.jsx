import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { currentBank } from '../../server/src/lib/psysafeBank.js';
import { DEFAULT_PSYSAFE_SETTINGS, LEADER_NOTE, LEADER_PREFIX, MEMBER_TIPS } from '../../server/src/lib/psysafe.js';
import EngageAnswerPage from '../survey/engagement/EngageAnswerPage';
import EngagementPage from '../survey/engagement/EngagementPage';
import EngagementReport from '../survey/engagement/EngagementReport';
import RosterPanel from '../survey/engagement/RosterPanel';
import LeaderSafetyPage, { LeaderSafetyList } from '../survey/psysafe/LeaderSafetyPage';
import LeaderSafetyCard from '../survey/psysafe/LeaderSafetyCard';
import { LEADER_ACTIONS, growText, topGaps, weakAxes } from '../survey/psysafe/psysafeText';
import { reportSheets } from '../survey/engagement/engagementText';
import { resetFeatures } from '../survey/hooks/useFeatures';
import { api } from '../survey/api/client';

const bank = currentBank(); const AX = bank.axes.map((a) => a.id);
beforeEach(() => { window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); resetFeatures(); window.history.replaceState(null, '', '/'); document.getElementById('report-portal')?.remove(); });
const axis = (avg, rating, o = {}) => ({ avg, positive: 50, rating, ...o });
const result = (over = {}) => ({ settings: DEFAULT_PSYSAFE_SETTINGS, index: { avg: 3.5, rating: 'mid' }, axes: Object.fromEntries(AX.map((id) => [id, axis(3.5, 'mid', { mine: 3.6, gap: 0.1, flagged: false, ...over[id] })])) });
const leader = (o = {}) => ({ id: 's1', orgName: '示範公司', title: '第一次', team: '甲隊', startDate: '2027-01-01', endDate: '2027-01-10', status: 'open', submitted: false, prefix: LEADER_PREFIX, items: bank.items.map(({ id, text }) => ({ id, text })), answers: null, ...o });
const showLeader = (data) => { vi.spyOn(api, 'psysafeGet').mockResolvedValue(data); render(<MemoryRouter initialEntries={['/team-safety/s1']}><Routes><Route path="/team-safety/:id" element={<LeaderSafetyPage />} /></Routes></MemoryRouter>); };

describe('建議文字', () => {
  it('每個構面三個主管行為；弱項與落差的挑法', () => {
    for (const id of AX) expect(LEADER_ACTIONS[id]).toHaveLength(3);
    const r = result({ P2: { avg: 2.5, rating: 'low' }, P4: { avg: 3.1 }, P5: { gap: -0.9 }, P1: { gap: 0.6 } });
    expect(weakAxes(bank.axes, r).map((a) => a.id)).toEqual(['P2']); expect(topGaps(bank.axes, r).map((a) => a.id)).toEqual(['P5', 'P1']);
    expect(weakAxes(bank.axes, result({ P4: { avg: 3.1 }, P6: { avg: 3 } })).map((a) => a.id)).toEqual(['P6', 'P4']);
    expect(weakAxes(bank.axes, result(Object.fromEntries(AX.map((id) => [id, { avg: 4, rating: 'high' }]))))).toEqual([]);
  });
});

describe('成員填答頁', () => {
  it('說明負責人看得到什麼；送出頁有三個靜態建議，沒有分數', async () => {
    const form = { orgName: '示範公司', endDate: '2027-01-10', surveyType: 'psysafe', minutes: 5, commentMax: 100, open: bank.open, items: bank.items.map(({ id, text }) => ({ id, text })), tips: MEMBER_TIPS, leaderNote: LEADER_NOTE };
    vi.stubGlobal('fetch', vi.fn(async (url) => ({ ok: true, json: async () => (url.endsWith('/open') ? form : { ok: true }) })));
    window.history.replaceState(null, '', '/engage#CODE.0.0'); render(<EngageAnswerPage />);
    fireEvent.click(await screen.findByRole('button', { name: '我了解，開始填答' })); expect(screen.queryByText(LEADER_NOTE)).toBeNull();
    for (const g of screen.getAllByRole('radiogroup')) fireEvent.click(within(g).getAllByRole('radio')[3]);
    fireEvent.click(screen.getByRole('button', { name: '匿名送出' })); await screen.findByText('你也可以這樣做'); for (const t of MEMBER_TIPS) expect(screen.getByText(t)).toBeInTheDocument(); expect(document.body.textContent).not.toMatch(/平均|指數/);
  });
});

describe('團隊負責人', () => {
  it('填答：每題前面有「我認為我的團隊成員會同意」，漏答會擋，送出 24 題', async () => {
    const save = vi.spyOn(api, 'psysafeAnswer').mockResolvedValue(leader({ submitted: true })); showLeader(leader());
    fireEvent.click(await screen.findByRole('button', { name: '開始填答' })); expect(screen.getByText(LEADER_PREFIX)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '送出' })); expect(screen.getByRole('alert')).toHaveTextContent('還有 24 題'); expect(save).not.toHaveBeenCalled();
    for (const g of screen.getAllByRole('radiogroup')) fireEvent.click(within(g).getAllByRole('radio')[3]);
    fireEvent.click(screen.getByRole('button', { name: '送出' })); await screen.findByText(/你已經送出/); expect(Object.keys(save.mock.calls[0][1])).toHaveLength(24);
  });
  it('結果：團隊平均、自己的看法、落差、弱項建議與教練提問', async () => {
    showLeader(leader({ status: 'closed', submitted: true, axes: bank.axes, result: result({ P2: { avg: 2.5, rating: 'low', mine: 4, gap: 1.5, flagged: true } }) }));
    const team = await screen.findByRole('region', { name: '團隊結果' }); expect(within(team).getByText(/您的看法 4.0，比團隊高 1.5（看法落差）/)).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: '看法落差' })).getByText('犯錯與求助')).toBeInTheDocument(); for (const t of LEADER_ACTIONS.P2) expect(screen.getByText(t)).toBeInTheDocument(); expect(screen.getByText(growText('犯錯與求助'))).toBeInTheDocument();
    expect(screen.queryByText('70%')).toBeNull(); expect(document.body.textContent).not.toMatch(/回覆人數：|已填/);
  });
  it('人數不足：沒有任何分數；沒填主管版：沒有對照', async () => {
    showLeader(leader({ status: 'closed', axes: bank.axes, result: { hidden: true, min: 5 } })); expect(await screen.findByText('這次看不到團隊結果')).toBeInTheDocument(); expect(screen.queryByText(/整體指數/)).toBeNull(); cleanup();
    showLeader(leader({ status: 'closed', axes: bank.axes, result: result(Object.fromEntries(AX.map((id) => [id, { mine: null, gap: null }]))) })); expect(await screen.findByText(/您沒有填主管版/)).toBeInTheDocument(); expect(screen.queryByText(/您的看法 /)).toBeNull();
  });
  it('首頁入口：功能沒開或不是負責人就不出現', async () => {
    const f = vi.spyOn(api, 'features').mockResolvedValue({ psysafe: false }); const mine = vi.spyOn(api, 'psysafeMine').mockResolvedValue([]);
    const r = () => render(<MemoryRouter><LeaderSafetyCard /></MemoryRouter>); r(); await waitFor(() => expect(f).toHaveBeenCalled()); expect(mine).not.toHaveBeenCalled(); cleanup(); resetFeatures();
    f.mockResolvedValue({ psysafe: true }); r(); await waitFor(() => expect(mine).toHaveBeenCalled()); expect(screen.queryByRole('region')).toBeNull(); cleanup(); resetFeatures();
    mine.mockResolvedValue([leader()]); r(); expect(await screen.findByRole('link', { name: '去填寫' })).toHaveAttribute('href', '/team-safety/s1');
  });
  it('清單空的時候說明怎麼確認身分', async () => { vi.spyOn(api, 'psysafeMine').mockResolvedValue([]); render(<MemoryRouter><LeaderSafetyList /></MemoryRouter>); expect(await screen.findByText(/目前沒有你負責的盤點/)).toBeInTheDocument(); });
});

describe('後台', () => {
  const invitees = [...Array.from({ length: 6 }, (_, i) => ({ id: `a${i}`, name: `甲${i}`, email: '', dept: '甲隊', sent: false })), { id: 'c', name: '丙', email: '', dept: '丙隊', sent: false }];
  const data = (o = {}, s = {}) => ({ survey: { id: 's1', surveyType: 'psysafe', status: 'draft', groupBy: 'unit', endDate: '2027-01-10', bankApproved: true, launchable: null, previousId: null, ...s }, invitees, sending: null, isAdmin: true, roster: { rev: 1, total: 7, withoutEmail: 7, domains: [] }, leaders: [], ...o });
  it('建立：沒有「分層級」；切點設定用這個種類', async () => {
    vi.spyOn(api, 'features').mockResolvedValue({ psysafe: true }); vi.spyOn(api, 'engagementList').mockResolvedValue({ surveys: [], bank: { ...bank, approved: true }, isAdmin: true, coaches: [] }); const settings = vi.spyOn(api, 'engagementSettings').mockResolvedValue(DEFAULT_PSYSAFE_SETTINGS);
    render(<MemoryRouter><EngagementPage /></MemoryRouter>); fireEvent.click(await screen.findByRole('button', { name: '建立調查' })); expect(screen.queryByRole('radio')).toBeNull(); expect(screen.getByText(/結果固定分團隊看/)).toBeInTheDocument();
    expect(await screen.findByLabelText('幾分以上是「穩固」')).toHaveValue(3.8); expect(settings).toHaveBeenCalledWith('psysafe');
  });
  it('負責人：每個團隊一欄，不到 5 人有提醒，只送有填的', async () => {
    const call = vi.fn().mockResolvedValue({}); render(<RosterPanel data={data()} call={call} confirm={vi.fn()} />); const box = screen.getByRole('region', { name: '團隊負責人' });
    expect(within(box).getByText(/不到 5 人：只計入全公司/)).toBeInTheDocument(); expect(within(box).getByText(/合計只有 1 人.*也會一起不顯示/)).toBeInTheDocument(); fireEvent.change(within(box).getByLabelText(/甲隊/), { target: { value: ' lead@corp.example ' } }); fireEvent.click(within(box).getByRole('button', { name: '儲存負責人' }));
    await waitFor(() => expect(call).toHaveBeenCalledWith('/leaders', 'PUT', { rows: [{ team: '甲隊', email: 'lead@corp.example' }] }));
  });
  const unit = (id, name, code, avg) => ({ id, name, code, invited: 6, depth: id === 'root' ? 0 : 1, visible: true, n: 6, index: { avg, rating: 'mid' }, axes: Object.fromEntries(AX.map((a) => [a, axis(avg, 'mid')])), items: bank.items.map((q) => ({ id: q.id, avg, positive: 50 })) });
  const root = unit('root', '示範公司', undefined, 3.5);
  const report = { bank, minGroup: 5, groupBy: 'unit', surveyType: 'psysafe', invited: 16, settings: DEFAULT_PSYSAFE_SETTINGS, total: root, units: [root, unit('甲隊', '甲隊', '團隊 1', 3.4), { id: '丙隊', name: '丙隊', visible: false, invited: 0, depth: 1 }], leaders: [{ team: '甲隊', answered: true, mine: {}, gaps: Object.fromEntries(AX.map((a) => [a, 0.7])), maxGap: 0.7, flagged: AX }, { team: '丙隊', answered: true, hidden: true }] };
  it('教練報告：熱度表、主管落差、客戶版只有代號、沒有團隊名稱與主管落差', async () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="report-portal"></div>'); vi.spyOn(api, 'engagementCall').mockResolvedValue({ report });
    render(<EngagementReport survey={{ id: 's1', orgName: '示範公司', title: '第一次', status: 'closed', surveyType: 'psysafe', startDate: '2027-01-01', endDate: '2027-01-10' }} />);
    const heat = await screen.findByRole('region', { name: '各團隊熱度表' }); expect(within(heat).getByText('甲隊')).toBeInTheDocument(); expect(within(heat).getByText('人數不足，不顯示')).toBeInTheDocument(); expect(screen.getByRole('region', { name: '主管看法落差' })).toHaveTextContent('最大差距 0.7'); expect(document.body.textContent).not.toContain('受邀 0 人'); expect(screen.getByRole('region', { name: '文字題' })).toBeInTheDocument();
    fireEvent.click(within(heat).getByRole('button', { name: '開啟客戶版報告' })); const portal = document.getElementById('report-portal'); await waitFor(() => expect(portal.textContent).toContain('團隊 1')); expect(portal.textContent).not.toMatch(/甲隊|丙隊|團隊 2|主管自評|看法落差/);
  });
  it('匯出 Excel 的分組叫「團隊」', () => { const [s] = reportSheets(report); expect(s.sheet).toBe('團隊'); expect(s.data.at(-1)).toEqual(['丙隊', '', '人數不足，不顯示']); });
});
