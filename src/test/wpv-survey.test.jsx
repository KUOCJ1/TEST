import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { currentBank } from '../../server/src/lib/wpvBank.js';
import { SELF_CARE_TIPS, noticeOf, preventionList } from '../../server/src/lib/wpv.js';
import EngageAnswerPage from '../survey/engagement/EngageAnswerPage';
import EngagementPage from '../survey/engagement/EngagementPage';
import EngagementReport from '../survey/engagement/EngagementReport';
import RosterPanel from '../survey/engagement/RosterPanel';
import { reportSheets, signed } from '../survey/engagement/engagementText';
import { resetFeatures } from '../survey/hooks/useFeatures';
import { api } from '../survey/api/client';

const bank = currentBank();
const NOTICE = noticeOf('人資窗口 分機 100');
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); resetFeatures(); window.history.replaceState(null, '', '/'); document.getElementById('report-portal')?.remove(); });

describe('健檢填答頁', () => {
  let calls;
  const form = (o = {}) => ({ orgName: '示範公司', endDate: '2027-01-10', surveyType: 'wpv', minutes: 7, commentMax: 100, open: [], items: bank.items.map(({ id, text, na }) => ({ id, text, ...(na ? { na } : {}) })),
    notice: NOTICE, tips: SELF_CARE_TIPS, naLabel: bank.naLabel, experience: bank.experience, frequency: bank.frequency, skipLabel: bank.skipLabel, source: bank.source, ...o });
  const start = async (o) => {
    calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, opt) => { calls.push({ url, body: JSON.parse(opt.body) }); return { ok: true, json: async () => (url.endsWith('/open') ? form(o) : { ok: true }) }; }));
    window.history.replaceState(null, '', '/engage#CODE.0.0'); render(<EngageAnswerPage />);
    return screen.findByRole('button', { name: '我了解，開始填答' });
  };
  beforeEach(() => { window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; });
  const likert = (i) => { for (const g of screen.queryAllByRole('radiogroup', { name: (n) => bank.items.some((q) => q.text === n) })) fireEvent.click(within(g).getAllByRole('radio')[i]); };
  const freq = (label) => { for (const q of bank.experience) fireEvent.click(within(screen.getByRole('radiogroup', { name: q.text })).getByRole('radio', { name: label })); };
  const next = () => fireEvent.click(screen.getByRole('button', { name: '下一頁' }));

  it('說明頁、每一頁頁尾、送出頁都有同一段求助資訊；送出頁有三點提醒', async () => {
    const go = await start(); expect(screen.getByText(NOTICE)).toBeInTheDocument(); expect(screen.getByText(/大約 7 分鐘/)).toBeInTheDocument();
    fireEvent.click(go);
    let pages = 1;
    for (; screen.queryByRole('button', { name: '下一頁' }); pages += 1) { expect(screen.getByText(NOTICE)).toBeInTheDocument(); likert(3); next(); }
    expect(pages).toBeGreaterThan(2); expect(screen.getByText(NOTICE)).toBeInTheDocument();
    freq('從未'); fireEvent.click(screen.getByRole('button', { name: '匿名送出' }));
    await screen.findByText('已經送出，謝謝你'); expect(screen.getByText(NOTICE)).toBeInTheDocument(); for (const t of SELF_CARE_TIPS) expect(screen.getByText(t)).toBeInTheDocument();
    const { answers } = calls.at(-1).body; expect(answers['D1-1']).toBe(4); expect(answers.X1).toBe(0); expect(answers).not.toHaveProperty('X7');
  });
  it('這一頁沒答完不能往下；D4 可以選「很少接觸外部人員」', async () => {
    fireEvent.click(await start()); next(); expect(screen.getByRole('alert')).toHaveTextContent('還有 5 題');
    for (let i = 0; i < 3; i += 1) { likert(4); next(); }
    const na = screen.getAllByRole('radio', { name: bank.naLabel }); expect(na).toHaveLength(4); na.forEach((x) => fireEvent.click(x)); next(); expect(screen.queryByRole('radio', { name: bank.naLabel })).toBeNull();
  });
  it('來源題只在 X1–X5 有經歷時出現；選「不想回答」會清掉其他選項；改回從未就不送', async () => {
    fireEvent.click(await start()); while (screen.queryByRole('button', { name: '下一頁' })) { likert(3); next(); }
    freq('從未'); expect(screen.queryByRole('group', { name: bank.source.text })).toBeNull();
    fireEvent.click(within(screen.getByRole('radiogroup', { name: bank.experience[5].text })).getByRole('radio', { name: '一兩次' })); expect(screen.queryByRole('group', { name: bank.source.text })).toBeNull();
    const x1 = within(screen.getByRole('radiogroup', { name: bank.experience[0].text })); fireEvent.click(x1.getByRole('radio', { name: '一兩次' }));
    const src = () => within(screen.getByRole('group', { name: (n) => n.includes(bank.source.text) }));
    fireEvent.click(screen.getByRole('button', { name: '匿名送出' })); expect(screen.getByRole('alert')).toHaveTextContent('還有 1 題');
    fireEvent.click(src().getByRole('checkbox', { name: '主管' })); fireEvent.click(src().getByRole('checkbox', { name: '不想回答' })); expect(src().getByRole('checkbox', { name: '主管' })).not.toBeChecked();
    fireEvent.click(src().getByRole('checkbox', { name: '同事' })); expect(src().getByRole('checkbox', { name: '不想回答' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: '匿名送出' })); await screen.findByText('已經送出，謝謝你'); expect(calls.at(-1).body.answers.X7).toEqual(['peer']);
  });
});

describe('建立與名單', () => {
  it('依種類分頁：沒開的種類不出現；健檢必填申訴窗口，開放題預設關閉', async () => {
    vi.spyOn(api, 'features').mockResolvedValue({ engagement: true, wpv: true });
    const listSpy = vi.spyOn(api, 'engagementList').mockImplementation(async (t) => ({ surveys: [], isAdmin: true, surveyType: t, bank: { ...bank, approved: false }, coaches: [] }));
    const create = vi.spyOn(api, 'engagementCreate').mockResolvedValue({ id: 'x' }); vi.spyOn(api, 'engagementSettings').mockResolvedValue({ provisional: true, redBelow: 3, greenFrom: 3.8, priorityRate: 0.1, watchRate: 0.2 });
    render(<MemoryRouter initialEntries={['/engagement?type=wpv']}><EngagementPage /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: '職場不法侵害風險健檢' })).toBeInTheDocument(); expect(listSpy).toHaveBeenLastCalledWith('wpv');
    expect(screen.getByRole('tab', { name: '敬業度調查' })).toBeInTheDocument(); expect(await screen.findByRole('heading', { name: '切點設定（暫定）' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '建立調查' }));
    const contact = screen.getByLabelText(/公司申訴窗口/); expect(contact).toBeRequired(); expect(contact).toHaveAttribute('maxlength', '200'); expect(screen.getByRole('checkbox', { name: /開放題/ })).not.toBeChecked();
    fireEvent.change(screen.getByLabelText('組織名稱'), { target: { value: '示範' } }); fireEvent.change(screen.getByLabelText('場次名稱'), { target: { value: '一' } }); fireEvent.change(contact, { target: { value: '人資' } });
    fireEvent.click(screen.getByRole('button', { name: '建立' })); await waitFor(() => expect(create).toHaveBeenCalled()); expect(create.mock.calls[0][0]).toMatchObject({ surveyType: 'wpv', companyContact: '人資', openEnabled: false });
  });
  it('人數不足用伺服器給的理由，按鈕停用', () => {
    render(<RosterPanel data={{ survey: { id: 's', surveyType: 'wpv', status: 'draft', groupBy: 'unit', endDate: '2027-01-10', bankApproved: true, minInvited: 10, launchable: '名單要滿 10 人才能發出。', companyContact: '人資' }, invitees: [], sending: null, isAdmin: true, roster: { rev: 1, total: 9, withoutEmail: 9, domains: [] } }} call={vi.fn()} confirm={vi.fn()} />);
    expect(screen.getByText('名單要滿 10 人才能發出。')).toBeInTheDocument(); expect(screen.getByRole('button', { name: '核准名單並準備發送' })).toBeDisabled();
  });
});

const axes = (over = {}) => ({ ...Object.fromEntries(bank.axes.map((a) => [a.id, { avg: 3.4, positive: 40, light: 'yellow' }])), D5: { avg: 2.4, positive: 15, light: 'red' }, ...over });
const items = (hidden = []) => bank.items.map((q) => (hidden.includes(q.axis) ? { id: q.id, hidden: true } : { id: q.id, avg: 3, positive: 50 }));
const report = (o = {}) => {
  const total = { id: 'root', name: '示範公司', depth: 0, visible: true, invited: 40, n: 30, axes: axes(), items: items() };
  return { bank, surveyType: 'wpv', minGroup: 5, groupBy: 'unit', invited: 40, total, units: [total, { id: '甲', name: '甲部', depth: 1, visible: true, invited: 20, n: 15, axes: axes({ D4: { hidden: true } }), items: items(['D4']) }, { id: '乙', name: '乙部', depth: 1, visible: false, invited: 6 }],
    settings: { provisional: true, redBelow: 3, greenFrom: 3.8, priorityRate: 0.1, watchRate: 0.2 }, prevention: preventionList(40),
    experience: { any: '30%–34%', monthly: '10%–14%', items: bank.experience.map((q) => ({ id: q.id, any: '5%–9%', monthly: '0%–4%' })), sources: [{ id: 'manager', label: '主管', share: '15%–19%' }] },
    overall: { id: 'priority', label: '需優先處理', reasons: ['紅燈：申訴管道的認知與信任'] }, bookingUrl: 'https://booking.example/x', ...o };
};
const survey = { id: 's', surveyType: 'wpv', orgName: '示範公司', title: '第一次', status: 'closed', groupBy: 'unit', startDate: '2027-01-01', endDate: '2027-01-10', openEnabled: false };

describe('健檢報告', () => {
  const show = async (r = report(), s = survey) => { vi.spyOn(api, 'engagementCall').mockResolvedValue({ report: r }); render(<EngagementReport survey={s} />); await screen.findByRole('region', { name: '整體判讀' }); };
  it('教練版：判讀與理由、六構面燈號（暫定）、經歷只有區間、來源、預防措施', async () => {
    await show(); const main = document.body;
    expect(within(screen.getByRole('region', { name: '整體判讀' })).getByText('需優先處理')).toBeInTheDocument(); expect(main).toHaveTextContent('紅燈：申訴管道的認知與信任'); expect(main).toHaveTextContent(/切點.*暫定/);
    const exp = screen.getByRole('region', { name: '經歷與來源' }); expect(exp).toHaveTextContent('30%–34%'); expect(exp).toHaveTextContent('主管'); expect(exp).not.toHaveTextContent(/\d+ 人有/);
    expect(screen.getByRole('region', { name: '預防措施' })).toHaveTextContent('防治規範'); expect(screen.queryByRole('region', { name: '文字題' })).toBeNull();
  });
  it('經歷不到門檻：只寫不顯示', async () => { await show(report({ experience: { hidden: true, min: 10 } })); expect(screen.getByRole('region', { name: '經歷與來源' })).toHaveTextContent('不到 10 人'); });
  it('客戶版 A4：封面說明、沒有開放題；預約按鈕要勾選客戶同意才出現', async () => {
    document.body.appendChild(Object.assign(document.createElement('div'), { id: 'report-portal' }));
    await show(report(), { ...survey, openEnabled: true }); expect(screen.getByRole('region', { name: '文字題' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '開啟客戶版報告' })); const portal = document.getElementById('report-portal');
    expect(portal).toHaveTextContent('本報告為職場氛圍與預防準備的整體盤點，不是個案調查，也不是職場霸凌的認定'); expect(portal).not.toHaveTextContent('文字題'); expect(portal).not.toHaveTextContent(bank.open[0].text);
    expect(portal).toHaveTextContent('乙部人數不足，不顯示'); expect(within(portal).queryByRole('link', { name: /預約/ })).toBeNull();
    fireEvent.click(within(portal).getByRole('checkbox', { name: /客戶同意/ })); expect(within(portal).getByRole('link', { name: /預約/ })).toHaveAttribute('href', 'https://booking.example/x');
  });
  it('不是「需優先處理」就沒有預約選項', async () => {
    document.body.appendChild(Object.assign(document.createElement('div'), { id: 'report-portal' }));
    await show(report({ overall: { id: 'watch', label: '需要留意', reasons: [] }, bookingUrl: undefined })); fireEvent.click(screen.getByRole('button', { name: '開啟客戶版報告' })); expect(screen.queryByRole('checkbox', { name: /客戶同意/ })).toBeNull();
  });
  it('匯出：隱藏的構面寫人數不足；經歷只有區間', () => {
    const sheets = reportSheets(report()); expect(sheets.map((s) => s.sheet)).toEqual(['單位', '各題', '經歷（全公司）']);
    expect(sheets[0].data[2]).toContain('人數不足，不顯示'); expect(JSON.stringify(sheets[2].data)).toContain('5%–9%'); expect(signed(null)).toBe('—');
  });
});
