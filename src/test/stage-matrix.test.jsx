import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import StageMatrix from '../survey/coach/StageMatrix.jsx';
import { filterRows, focusStageOf, columnSummary, overdueColumnsOf } from '../survey/utils/stageMatrix.js';

vi.mock('../survey/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
const api = vi.hoisted(() => ({ groupStageMatrix: vi.fn(), remindGroupMember: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api }));

const col = (id, extra = {}) => ({ id, name: id, type: 'pre', optional: false, startDate: '2027-06-01', endDate: '2027-06-09', state: 'past', countOnly: false, available: true, hidden: false, done: 2, total: 4, overduePeople: 2, daysOverdue: 11, ...extra });
const DATA = {
  columns: [col('課前'), col('課後', { state: 'current', overduePeople: null, daysOverdue: null }), col('目標', { type: 'goal', countOnly: true, overduePeople: null, daysOverdue: null }), col('上課', { type: 'session', available: false, total: null, done: null })],
  rows: [
    { userId: 'u1', name: '甲', lastActiveDay: '2027-06-08', light: 'red', overdueCount: 2, cells: { 課前: 'overdue', 課後: 'overdue', 目標: 'class-only', 上課: 'unrecorded' } },
    { userId: 'u2', name: '乙', lastActiveDay: null, light: 'yellow', overdueCount: 0, cells: { 課前: 'done', 課後: 'soon', 目標: 'class-only', 上課: 'unrecorded' } },
    { userId: 'u3', name: '丙', lastActiveDay: '2027-06-01', light: 'green', overdueCount: 0, cells: { 課前: 'done', 課後: 'current', 目標: 'class-only', 上課: 'unrecorded' } },
  ],
};
const group = { id: 'g1', stages: [] };
const setup = (props = {}) => render(<StageMatrix group={group} memberRows={[{ userId: 'u1' }]} mailConfigured onOpenMember={vi.fn()} onPlanSession={vi.fn()} showToast={vi.fn()} {...props} />);

beforeEach(() => { api.groupStageMatrix.mockReset().mockResolvedValue(DATA); api.remindGroupMember.mockReset(); });

describe('篩選與欄頭規則', () => {
  it('四個篩選：全部／需要關注／有逾期／本階段未完成；姓名搜尋', () => {
    const base = { query: '', stageId: '課後' };
    expect(filterRows(DATA.rows, { ...base, filter: 'all' })).toHaveLength(3);
    expect(filterRows(DATA.rows, { ...base, filter: 'attention' }).map((r) => r.name)).toEqual(['甲', '乙']);
    expect(filterRows(DATA.rows, { ...base, filter: 'overdue' }).map((r) => r.name)).toEqual(['甲']);
    expect(filterRows(DATA.rows, { ...base, filter: 'stage-open' }).map((r) => r.name)).toEqual(['甲', '乙', '丙']);
    expect(filterRows(DATA.rows, { ...base, stageId: '課前', filter: 'stage-open' }).map((r) => r.name)).toEqual(['甲']);
    expect(filterRows(DATA.rows, { ...base, filter: 'all', query: '乙' }).map((r) => r.name)).toEqual(['乙']);
  });
  it('「本階段」：點選的那一站＞進行中的＞下一個未到的', () => {
    expect(focusStageOf(DATA.columns, '課前').id).toBe('課前');
    expect(focusStageOf(DATA.columns, null).id).toBe('課後');
    expect(focusStageOf([col('a', { state: 'past' }), col('b', { state: 'upcoming' })], null).id).toBe('b');
  });
  it('欄頭文字：「6／8，2 人逾期 11 天」；人數不足、沒有資料各有說明', () => {
    expect(columnSummary(col('x', { done: 6, total: 8 }))).toBe('6／8，2 人逾期 11 天');
    expect(columnSummary(col('x', { hidden: true, done: null, total: null }))).toMatch(/少於 3 位/);
    expect(columnSummary(col('上課', { type: 'session', available: false, total: null, done: null }))).toBe('沒有出席資料');
  });
  it('個人逾期的階段', () => {
    expect(overdueColumnsOf(DATA.rows[0], DATA.columns).map((c) => c.id)).toEqual(['課前', '課後']);
  });
});

describe('StageMatrix 畫面', () => {
  it('每位學員一列、每個階段一格；斜紋格寫「僅班級人數」；上課寫「未記錄」；欄頭有彙總', async () => {
    setup();
    await waitFor(() => expect(screen.getByTestId('stage-matrix')).toBeInTheDocument());
    await screen.findByText('甲');
    expect(screen.getByTestId('col-summary-課前')).toHaveTextContent('2／4，2 人逾期 11 天');
    const cells = screen.getAllByTestId('matrix-cell');
    expect(cells).toHaveLength(12);
    expect(cells.filter((c) => c.dataset.state === 'class-only')).toHaveLength(3);
    expect(cells.filter((c) => c.dataset.state === 'unrecorded')).toHaveLength(3);
    expect(screen.getAllByText('僅班級人數').length).toBeGreaterThan(0);
    expect(screen.getByText('需要處理')).toBeInTheDocument();
  });

  it('篩「有逾期」只剩一位；搜尋沒有符合時顯示說明', async () => {
    setup();
    await screen.findByText('甲');
    fireEvent.click(screen.getByTestId('filter-overdue'));
    expect(screen.queryByText('乙')).toBeNull();
    expect(screen.getByText('甲')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('搜尋姓名'), { target: { value: '不存在' } });
    expect(screen.getByTestId('matrix-empty')).toHaveTextContent('沒有符合的學員');
  });

  it('點姓名開側欄：個人時間軸、最後上線日；寄提醒只列逾期的項目', async () => {
    api.remindGroupMember.mockResolvedValue({ sent: 1, stages: ['課前', '課後'] });
    const showToast = vi.fn();
    setup({ showToast });
    fireEvent.click(await screen.findByTestId('row-u1'));
    const panel = screen.getByTestId('person-panel');
    expect(within(panel).getByText(/最後上線日：2027-06-08/)).toBeInTheDocument();
    expect(within(panel).getByText(/信裡只會列：課前、課後/)).toBeInTheDocument();
    expect(within(panel).getByText(/不會顯示個人是否完成/)).toBeInTheDocument();
    fireEvent.click(within(panel).getByTestId('remind-member'));
    await waitFor(() => expect(api.remindGroupMember).toHaveBeenCalledWith('g1', 'u1'));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('已提醒：課前、課後'));
  });

  it('沒有逾期的人：提醒按鈕停用；沒有作答的人沒有「看個人報告」；一對一會談要帶 userId', async () => {
    const onPlanSession = vi.fn();
    setup({ onPlanSession });
    fireEvent.click(await screen.findByTestId('row-u3'));
    const panel = screen.getByTestId('person-panel');
    expect(within(panel).getByTestId('remind-member')).toBeDisabled();
    expect(within(panel).queryByText('看個人報告、寫評語')).toBeNull(); // memberRows 只有 u1
    fireEvent.click(within(panel).getByText('建立一對一會談'));
    expect(onPlanSession).toHaveBeenCalledWith({ userId: 'u3', name: '丙' });
    expect(screen.queryByTestId('person-panel')).toBeNull();
  });

  it('沒設定寄信服務：提醒按鈕停用並說明；Esc 關閉側欄', async () => {
    setup({ mailConfigured: false });
    fireEvent.click(await screen.findByTestId('row-u1'));
    expect(screen.getByTestId('remind-member')).toBeDisabled();
    expect(screen.getByText(/尚未設定寄信服務/)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('person-panel')).toBeNull();
  });

  it('讀取失敗：顯示說明，不當機', async () => {
    api.groupStageMatrix.mockRejectedValue(new Error('網路錯誤'));
    setup();
    expect(await screen.findByText(/暫時讀不到：網路錯誤/)).toBeInTheDocument();
  });
});
