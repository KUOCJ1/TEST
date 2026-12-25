import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { itemFromGoal } from '../survey/team/planText';
import { resetFeatures } from '../survey/hooks/useFeatures';
import AddToPlanButton from '../survey/team/AddToPlanButton';
import MyPlanPage from '../survey/team/MyPlanPage';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { ToastProvider } from '../survey/components/Toast';
import ManagerPlanSection from '../survey/team/ManagerPlanSection';
import PlanNotes from '../survey/team/PlanNotes';
import PlanPrintable from '../survey/team/PlanPrintable';

const api = vi.hoisted(() => ({ features: vi.fn(), myPlans: vi.fn(), myGoals: vi.fn(), savePlanDraft: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api }));
vi.mock('../survey/auth/useAuth', () => ({ useAuth: () => ({ user: { name: '林學員' } }) }));

const item = { id: 'i', goal: '目標一', metric: '指標一', support: '', dueDate: '2027-01-31', dimensionId: 'd', dimensionName: '構面一', baseline: 37, actions: [{ id: 'a', text: '行動一', doneAt: null }] };
const plan = (o = {}) => ({ id: 'p', status: 'submitted', rev: 3, content: { startDate: '2026-12-24', endDate: '2027-06-24', items: [item] }, versions: [], notes: [{ id: 'n', text: '追蹤內容' }], ...o });
const member = { name: '林學員', group: { name: '一班' } };
beforeEach(() => { document.body.innerHTML = '<div id="report-portal"></div>'; });

describe('個人發展計畫', () => {
  it('從發展目標帶入：只有目標、構面、行動文字', () => {
    const r = itemFromGoal({ dimensionId: 'd', dimensionName: '構面', text: 'T', baselineAverage: 2.1, actions: [{ id: 'x', text: 'A', done: true }], checkins: [{ text: '私人筆記' }] });
    expect(r).toEqual({ dimensionId: 'd', dimensionName: '構面', goal: 'T', metric: '', support: '', dueDate: '', actions: [{ text: 'A' }] });
  });
  it('主管：確認會帶版本號；退回一定要寫意見；沒有可以改文字的欄位', async () => {
    const onDecide = vi.fn().mockResolvedValue();
    render(<ManagerPlanSection plan={plan()} member={member} onDecide={onDecide} />);
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '確認計畫' })); await waitFor(() => expect(onDecide).toHaveBeenCalledWith({ decision: 'confirmed', rev: 3, note: '' }));
    fireEvent.click(screen.getByRole('button', { name: '退回並附上意見' })); expect(screen.getByRole('button', { name: '退回給成員修改' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/您的意見/), { target: { value: '再具體' } }); fireEvent.click(screen.getByRole('button', { name: '退回給成員修改' }));
    await waitFor(() => expect(onDecide).toHaveBeenLastCalledWith({ decision: 'returned', rev: 3, note: '再具體' }));
  });
  it('列印版：檔名符合規則；不含分數與追蹤紀錄', () => {
    render(<PlanPrintable plan={plan({ status: 'confirmed', confirmedAt: '2026-12-25' })} name="林學員" groupName="一班" managerName="王主管" onClose={() => {}} />);
    expect(document.title).toMatch(/^一班_發展計畫_林學員_\d{8}$/);
    const t = document.getElementById('report-portal').textContent; expect(t).toContain('目標一'); expect(t).not.toMatch(/37|分數|追蹤內容/);
  });
});

describe('結果頁「加入發展計畫」', () => {
  const eligible = { groupId: 'g1', groupName: '一班', managerName: '王主管', assessmentId: 'ai-competency' };
  const data = (o = {}) => ({ eligible: [eligible], plans: [], defaults: { startDate: '2026-12-24', endDate: '2027-06-24' }, ...o });
  const mount = () => render(<ToastProvider><ConfirmProvider><MemoryRouter initialEntries={['/']}><Routes><Route path="/" element={<AddToPlanButton assessmentId="ai-competency" dimension={{ id: 'd9', name: '弱構面' }} />} /><Route path="/my-plan" element={<MyPlanPage />} /></Routes></MemoryRouter></ConfirmProvider></ToastProvider>);
  beforeEach(() => { resetFeatures(); vi.clearAllMocks(); api.features.mockResolvedValue({ manager: true }); api.myGoals.mockResolvedValue([]); });
  it('沒有主管、開關關閉都不出現', async () => {
    api.myPlans.mockResolvedValue(data({ eligible: [] })); const { unmount } = mount(); await waitFor(() => expect(api.myPlans).toHaveBeenCalled()); expect(screen.queryByRole('link')).toBeNull(); unmount();
    resetFeatures(); vi.clearAllMocks(); api.features.mockResolvedValue({ manager: false }); mount(); await waitFor(() => expect(api.features).toHaveBeenCalled()); expect(screen.queryByRole('link')).toBeNull(); expect(api.myPlans).not.toHaveBeenCalled();
  });
  it('有主管：打開計畫並帶入構面，還沒存檔、不會自動送出', async () => {
    api.myPlans.mockResolvedValue(data()); mount(); fireEvent.click(await screen.findByRole('link', { name: '把「弱構面」加入發展計畫' }));
    expect(await screen.findByLabelText('對應構面（選填）')).toHaveValue('d9'); expect(screen.getByText('有尚未儲存的變更')).toBeInTheDocument(); expect(api.savePlanDraft).not.toHaveBeenCalled();
  });
  it('已有內容：加在後面；滿 3 項會說明，不動原內容', async () => {
    const c = (n) => ({ startDate: '2026-12-24', endDate: '2027-06-24', items: Array.from({ length: n }, (_, i) => ({ ...item, id: `i${i}` })) });
    api.myPlans.mockResolvedValue(data({ plans: [{ ...plan({ status: 'confirmed', content: c(1), confirmedAt: '2026-12-25' }), groupId: 'g1' }] })); const { unmount } = mount(); fireEvent.click(await screen.findByRole('link', { name: /加入發展計畫/ })); expect(await screen.findAllByLabelText('對應構面（選填）')).toHaveLength(2); unmount();
    api.myPlans.mockResolvedValue(data({ plans: [{ ...plan({ status: 'confirmed', content: c(3), confirmedAt: '2026-12-25' }), groupId: 'g1' }] })); mount(); fireEvent.click(await screen.findByRole('link', { name: /加入發展計畫/ })); expect(await screen.findByText(/計畫已經有 3 項/)).toBeInTheDocument(); expect(screen.queryByLabelText('對應構面（選填）')).toBeNull();
  });
});

describe('追蹤紀錄', () => {
  it('能寫的地方先說明換主管後新主管看得到（D-13）；只能查看時不顯示', () => {
    const { rerender } = render(<PlanNotes notes={[]} hint="" onAdd={vi.fn()} />); expect(screen.getByText('換主管後，新主管看得到這些紀錄。')).toBeInTheDocument();
    rerender(<PlanNotes notes={[]} hint="" />); expect(screen.queryByText(/換主管後/)).toBeNull();
  });
});
