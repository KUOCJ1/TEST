import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { parseManagerRoster } from '../survey/utils/managerRoster';
import { resetFeatures } from '../survey/hooks/useFeatures';
import MyManagersCard from '../survey/team/MyManagersCard';
import TeamPage from '../survey/team/TeamPage';
import { SummaryCard } from '../survey/team/TeamMemberPage';

const api = vi.hoisted(() => ({ features: vi.fn(), myManagers: vi.fn(), setManagerShare: vi.fn(), team: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api }));
beforeEach(() => { resetFeatures(); vi.clearAllMocks(); api.features.mockResolvedValue({ manager: true }); });
const manager = (shared) => ({ id: 'm1', managerName: '主管甲', groupName: '一班', assessments: [{ id: 'disc', name: 'DISC', shared }] });

describe('主管角色', () => {
  it('名單解析：逗號與 Tab、略過標題列', () => {
    expect(parseManagerRoster('學員姓名,學員 Email,主管姓名,主管 Email\n甲, a@b.co ,乙,c@d.co\n丙\te@f.co\t丁\tg@h.co\n')).toEqual([
      { learnerName: '甲', learnerEmail: 'a@b.co', managerName: '乙', managerEmail: 'c@d.co' }, { learnerName: '丙', learnerEmail: 'e@f.co', managerName: '丁', managerEmail: 'g@h.co' }]);
  });
  it('學員的分享預設不勾；勾選與取消都立即送出', async () => {
    api.myManagers.mockResolvedValue([manager(false)]); api.setManagerShare.mockResolvedValueOnce(manager(true)).mockResolvedValueOnce(manager(false));
    render(<MyManagersCard />);
    const box = await screen.findByRole('checkbox', { name: /DISC/ }); expect(box).not.toBeChecked();
    fireEvent.click(box); await waitFor(() => expect(box).toBeChecked()); expect(api.setManagerShare).toHaveBeenCalledWith('m1', 'disc', true);
    fireEvent.click(box); await waitFor(() => expect(box).not.toBeChecked()); expect(api.setManagerShare).toHaveBeenLastCalledWith('m1', 'disc', false);
  });
  it('開關關閉：不出現、不查詢', async () => {
    api.features.mockResolvedValue({ manager: false }); const { container } = render(<MyManagersCard />);
    await waitFor(() => expect(api.features).toHaveBeenCalled()); expect(container).toBeEmptyDOMElement(); expect(api.myManagers).not.toHaveBeenCalled();
  });
  it('我的團隊：多個班可以切換，沒有平均與排名', async () => {
    const m = (id, g, completed) => ({ learnerId: id, name: `學員${id}`, email: `${id}@b.co`, group: { id: g, name: `${g}班` }, assessment: { name: 'AI 職能', completed }, sharedCount: 0 });
    api.team.mockResolvedValue([m('1', 'A', true), m('2', 'B', false)]);
    render(<MemoryRouter><TeamPage /></MemoryRouter>);
    fireEvent.change(await screen.findByLabelText('班級'), { target: { value: 'A' } });
    expect(screen.getByText('學員1')).toBeInTheDocument(); expect(screen.queryByText('學員2')).toBeNull();
    expect(document.body.textContent).not.toMatch(/平均|排名/);
  });
  it('我的團隊：逾期、30 天沒更新的待辦；完成率與下一個到期日；沒有計畫不顯示', async () => {
    const m = (id, planProgress, plan = 'confirmed') => ({ learnerId: id, name: `學員${id}`, email: `${id}@b.co`, group: { id: 'A', name: 'A班' }, assessment: { name: 'AI 職能', completed: true }, plan, planProgress, sharedCount: 0 });
    api.team.mockResolvedValue([m('1', { done: 1, total: 4, nextDue: '2026-12-01', overdue: true, stale: true }), m('2', { done: 3, total: 4, nextDue: '2027-02-01', overdue: false, stale: true }), m('3', null, 'none')]);
    render(<MemoryRouter><TeamPage /></MemoryRouter>); const todo = await screen.findByRole('region', { name: '待辦' });
    expect(todo).toHaveTextContent('有逾期行動：1 位'); expect(todo).toHaveTextContent('超過 30 天沒更新：2 位');
    const [a, b, c] = screen.getAllByRole('listitem').filter((x) => /^學員/.test(x.textContent)); expect(a).toHaveTextContent('完成 1／4 個行動（25%）'); expect(a).toHaveTextContent('已逾期'); expect(b).toHaveTextContent('下一個到期日'); expect(b).not.toHaveTextContent('已逾期'); expect(c).not.toHaveTextContent(/到期日|個行動/);
  });
  it('羅盤他評不足時不顯示數字也不顯示人數；風格附上不作為人事依據', () => {
    const { rerender } = render(<SummaryCard s={{ kind: 'compass', name: '羅盤', completed: true, completedAt: '2026-12-01', dimensions: [{ id: 'a', name: '構面A', percent: 40 }], others: null }} />);
    expect(screen.getByText(/他評目前無法顯示，所以只列自評/)).toBeInTheDocument(); expect(document.body.textContent).not.toMatch(/他評 \d|\d 位/);
    rerender(<SummaryCard s={{ kind: 'style', name: 'DISC', completed: true, completedAt: '2026-12-01', style: '某風格', dimensions: [], note: '不作為人事決定的依據' }} />);
    expect(screen.getByText(/不作為人事決定/)).toBeInTheDocument();
  });
});
