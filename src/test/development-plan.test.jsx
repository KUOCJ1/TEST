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
import PlanView from '../survey/team/PlanView';
import TeamMemberPage from '../survey/team/TeamMemberPage';

const api = vi.hoisted(() => ({ features: vi.fn(), myPlans: vi.fn(), myGoals: vi.fn(), savePlanDraft: vi.fn(), addPlanNote: vi.fn(), teamMember: vi.fn(), teamPlan: vi.fn(), addTeamPlanNote: vi.fn() }));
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

describe('單一目標的評語', () => {
  const c = (o = {}) => ({ id: 'c1', by: 'manager', authorName: '王主管', text: '再具體一點', at: '2026-12-25T01:00:00Z', itemId: 'i', goal: '目標一', ...o });
  const content = plan().content;
  it('學員：主管寫了才出現「回覆」；送出帶目標 id', async () => {
    const onComment = vi.fn().mockResolvedValue();
    const { rerender } = render(<PlanView content={content} notes={[]} onComment={onComment} />); expect(screen.queryByRole('button', { name: /回覆/ })).toBeNull();
    rerender(<PlanView content={content} notes={[c()]} onComment={onComment} />); expect(screen.getByText('再具體一點')).toBeInTheDocument(); expect(screen.queryByText(/寫這則時的目標/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '第 1 項回覆' })); expect(screen.getByText(/換主管後，新主管看得到/)).toBeInTheDocument(); expect(screen.getByRole('button', { name: '送出' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('回覆主管'), { target: { value: ' 好的 ' } }); fireEvent.click(screen.getByRole('button', { name: '送出' }));
    await waitFor(() => expect(onComment).toHaveBeenCalledWith('i', '好的')); await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  });
  it('目標改過：標出當時的目標；目標移除：收在下方，仍看得到；唯讀時不能寫', () => {
    render(<PlanView content={content} notes={[c({ goal: '舊目標' }), c({ id: 'c2', itemId: 'gone', goal: '移除的目標', text: '舊評語' })]} />);
    expect(screen.getByText('寫這則時的目標：舊目標')).toBeInTheDocument(); expect(screen.getByText('已移除目標的評語（1）')).toBeInTheDocument(); expect(screen.getByText('寫這則時的目標：移除的目標')).toBeInTheDocument(); expect(screen.queryByRole('button')).toBeNull();
  });
  it('主管：完成的計畫不能寫；沒有傳 notes（教練唯讀版）就完全不出現', () => {
    const { rerender } = render(<ManagerPlanSection plan={plan()} member={member} onDecide={vi.fn()} onComment={vi.fn()} />); expect(screen.getByRole('button', { name: '第 1 項寫評語' })).toBeInTheDocument();
    rerender(<ManagerPlanSection plan={plan({ status: 'done' })} member={member} onDecide={vi.fn()} onComment={vi.fn()} />); expect(screen.queryByRole('button', { name: /寫評語/ })).toBeNull();
    rerender(<PlanView content={content} />); expect(screen.queryByText(/評語/)).toBeNull();
  });
  it('主管送出時計畫剛被改過：換成新內容、留住已經打的字；評語不混進追蹤紀錄分頁', async () => {
    const m = { ...member, email: 'a@b.co', group: { id: 'g1', name: '一班' }, assessment: { name: 'AI', completed: true } };
    api.teamMember.mockResolvedValue({ member: m, summaries: [], notShared: [], remindAgainAt: null });
    api.teamPlan.mockResolvedValueOnce(plan({ status: 'confirmed', notes: [c(), { id: 'n', by: 'learner', authorName: '林學員', text: '一般紀錄', at: '2026-12-25T01:00:00Z' }] })).mockResolvedValue(plan({ rev: 4, status: 'confirmed', notes: [], content: { ...content, items: [{ ...item, goal: '新目標' }] } }));
    api.addTeamPlanNote.mockRejectedValue(Object.assign(new Error('成員剛更新了計畫，請看過新的內容再送出。'), { code: 'PLAN_CHANGED' }));
    render(<ToastProvider><MemoryRouter initialEntries={["/team/x?groupId=g1"]}><Routes><Route path="/team/:learnerId" element={<TeamMemberPage />} /></Routes></MemoryRouter></ToastProvider>);
    fireEvent.click(await screen.findByRole('tab', { name: '追蹤紀錄' })); expect(screen.getByText('一般紀錄')).toBeInTheDocument(); expect(screen.queryByText('再具體一點')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: '發展計畫' })); fireEvent.click(screen.getByRole('button', { name: '第 1 項寫評語' })); fireEvent.change(screen.getByLabelText('給這個目標的評語'), { target: { value: '打到一半' } }); fireEvent.click(screen.getByRole('button', { name: '送出' }));
    expect(await screen.findByText(/新目標/)).toBeInTheDocument(); expect(api.addTeamPlanNote).toHaveBeenCalledWith('x', 'g1', '打到一半', { itemId: 'i', rev: 3 });
    expect(await screen.findByRole('alert')).toHaveTextContent('成員剛更新了計畫'); expect(screen.getByLabelText('給這個目標的評語')).toHaveValue('打到一半');
  });
  it('列印版：預設附上目標評語、可以取消；一般追蹤紀錄不印', () => {
    render(<PlanPrintable plan={plan({ notes: [c(), c({ id: 'c2', itemId: 'gone', goal: '移除的目標' }), { id: 'n', text: '追蹤內容' }] })} name="林學員" groupName="一班" managerName="" onClose={() => {}} />);
    const el = document.getElementById('report-portal'); expect(el.textContent).toContain('再具體一點'); expect(el.textContent).toContain('移除的目標（已移除）'); expect(el.textContent).not.toContain('追蹤內容');
    fireEvent.click(screen.getByLabelText('附上目標評語')); expect(el.textContent).not.toContain('再具體一點');
  });
});
