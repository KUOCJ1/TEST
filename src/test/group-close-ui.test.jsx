import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import GroupListPanel from '../survey/coach/GroupListPanel';
import ArchivedGroupsSection from '../survey/admin/ArchivedGroupsSection';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { useConfirm } from '../survey/components/useConfirm';

// A2：教練「刪除班別」改成「結案並封存」；管理員的封存清單可解除封存（只限教練結案）與永久刪除。
const m = vi.hoisted(() => ({
  assessments: vi.fn(), groupCloseSummary: vi.fn(), closeGroup: vi.fn(), adminArchivedGroups: vi.fn(), adminUnarchiveGroup: vi.fn(), adminDeleteArchivedGroup: vi.fn(),
}));
vi.mock('../survey/api/client', () => ({ api: m }));

const group = { id: 'g1', name: '現有班', assessmentId: 'ai-competency', memberIds: ['a', 'b'], phase: 'ended' };

describe('教練端：結案並封存', () => {
  beforeEach(() => { Object.values(m).forEach((f) => f.mockReset()); m.assessments.mockResolvedValue([]); });

  it('按鈕寫「結案並封存」（不是刪除）；確認視窗列出影響的數量；確認後呼叫結案並從列表移除', async () => {
    m.groupCloseSummary.mockResolvedValue({ members: 2, submissions: 5, sessions: 1, openInvites: 3 });
    m.closeGroup.mockResolvedValue({ ok: true, archived: true });
    const confirm = vi.fn().mockResolvedValue(true);
    const props = { groups: [group], setGroups: vi.fn(), selectedGroupId: null, onSelectGroup: vi.fn(), onGroupDeleted: vi.fn(), showToast: vi.fn(), confirm, onCompareCohorts: vi.fn() };
    render(<GroupListPanel {...props} />);
    expect(screen.queryByRole('button', { name: /刪除班別/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '結案並封存' }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    const arg = confirm.mock.calls[0][0];
    expect(arg.title).toContain('結案並封存');
    expect(arg.message).toContain('2 位成員');
    expect(arg.message).toContain('5 筆作答');
    expect(arg.message).toContain('1 場會談');
    expect(arg.message).toContain('3 筆未完成的邀請');
    expect(arg.message).toMatch(/資料全部保留/);
    await waitFor(() => expect(m.closeGroup).toHaveBeenCalledWith('g1'));
    expect(props.onGroupDeleted).toHaveBeenCalledWith('g1');
  });

  it('C2 檢查清單：從沒產出過客戶版報告，確認視窗會寫出來，並提供「先產報告」', async () => {
    m.groupCloseSummary.mockResolvedValue({ members: 2, submissions: 5, sessions: 1, openInvites: 0, lastClientReportAt: null });
    const confirm = vi.fn().mockResolvedValue(false);
    render(<GroupListPanel groups={[group]} setGroups={vi.fn()} selectedGroupId={null} onSelectGroup={vi.fn()} onGroupDeleted={vi.fn()} onOpenReport={vi.fn()} showToast={vi.fn()} confirm={confirm} onCompareCohorts={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '結案並封存' }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    const arg = confirm.mock.calls[0][0];
    expect(arg.message).toContain('這班還沒有產出過客戶版報告');
    expect(arg.extraAction).toEqual({ label: '先產報告' });
  });

  it('C2 檢查清單：有產出過就寫最後一次的日期（YYYY/MM/DD）', async () => {
    m.groupCloseSummary.mockResolvedValue({ members: 2, submissions: 5, sessions: 1, openInvites: 0, lastClientReportAt: '2026-12-18T05:30:00.000Z' });
    const confirm = vi.fn().mockResolvedValue(false);
    render(<GroupListPanel groups={[group]} setGroups={vi.fn()} selectedGroupId={null} onSelectGroup={vi.fn()} onGroupDeleted={vi.fn()} onOpenReport={vi.fn()} showToast={vi.fn()} confirm={confirm} onCompareCohorts={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '結案並封存' }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(confirm.mock.calls[0][0].message).toContain('這班最後一次產出客戶版報告是 2026/12/18');
    expect(confirm.mock.calls[0][0].message).not.toContain('還沒有產出過');
  });

  it('C2 按「先產報告」：開這個班的報告，不結案、不封存', async () => {
    m.groupCloseSummary.mockResolvedValue({ members: 2, submissions: 5, sessions: 1, openInvites: 0, lastClientReportAt: null });
    const confirm = vi.fn().mockResolvedValue('extra');
    const onOpenReport = vi.fn();
    render(<GroupListPanel groups={[group]} setGroups={vi.fn()} selectedGroupId={null} onSelectGroup={vi.fn()} onGroupDeleted={vi.fn()} onOpenReport={onOpenReport} showToast={vi.fn()} confirm={confirm} onCompareCohorts={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '結案並封存' }));
    await waitFor(() => expect(onOpenReport).toHaveBeenCalledWith('g1'));
    expect(m.closeGroup).not.toHaveBeenCalled();
  });

  it('沒有 onOpenReport 時（其他入口）不顯示「先產報告」，結案流程照舊', async () => {
    m.groupCloseSummary.mockResolvedValue({ members: 0, submissions: 0, sessions: 0, openInvites: 0 });
    const confirm = vi.fn().mockResolvedValue(false);
    render(<GroupListPanel groups={[group]} setGroups={vi.fn()} selectedGroupId={null} onSelectGroup={vi.fn()} onGroupDeleted={vi.fn()} showToast={vi.fn()} confirm={confirm} onCompareCohorts={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '結案並封存' }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(confirm.mock.calls[0][0].extraAction).toBeUndefined();
  });

  it('取消確認：不呼叫結案', async () => {
    m.groupCloseSummary.mockResolvedValue({ members: 0, submissions: 0, sessions: 0, openInvites: 0 });
    const confirm = vi.fn().mockResolvedValue(false);
    render(<GroupListPanel groups={[group]} setGroups={vi.fn()} selectedGroupId={null} onSelectGroup={vi.fn()} onGroupDeleted={vi.fn()} showToast={vi.fn()} confirm={confirm} onCompareCohorts={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '結案並封存' }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(m.closeGroup).not.toHaveBeenCalled();
  });
});

describe('管理員：封存班級清單', () => {
  const closed = { id: 'c1', name: '教練結案班', companyName: 'A 公司', assessmentName: 'AI 職能', memberCount: 4, archivedAt: '2026-12-01T00:00:00Z', archivedReason: 'closed_by_coach', canUnarchive: true, members: [] };
  const retired = { id: 'r1', name: '題庫下架班', companyName: 'B 公司', assessmentName: 'L9D', memberCount: 2, archivedAt: '2026-12-02T00:00:00Z', archivedReason: 'retired_assessment', canUnarchive: false, members: [] };
  const mount = () => render(<ConfirmProvider><ArchivedGroupsSection /></ConfirmProvider>);

  it('兩種原因都顯示；只有「教練結案」的班有「解除封存」；每列都有「永久刪除」', async () => {
    m.adminArchivedGroups.mockResolvedValue([closed, retired]);
    mount();
    expect(await screen.findByText(/原因：教練結案/)).toBeInTheDocument();
    expect(screen.getByText(/原因：題庫下架/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '解除封存' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: '永久刪除' })).toHaveLength(2);
  });

  it('解除封存：確認後呼叫 API 並從清單移除', async () => {
    m.adminArchivedGroups.mockResolvedValue([closed]);
    m.adminUnarchiveGroup.mockResolvedValue({ ok: true });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: '解除封存' }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: '解除封存' })).toHaveLength(2)); // 列表按鈕＋確認視窗的按鈕
    fireEvent.click(screen.getAllByRole('button', { name: '解除封存' }).at(-1));
    await waitFor(() => expect(m.adminUnarchiveGroup).toHaveBeenCalledWith('c1'));
  });
});

describe('ConfirmDialog：extraAction（第三顆按鈕）', () => {
  function Harness({ opts, onResult }) {
    const confirm = useConfirm();
    return <button type="button" onClick={async () => onResult(await confirm(opts))}>開</button>;
  }
  const mount = (opts, onResult) => render(<ConfirmProvider><Harness opts={opts} onResult={onResult} /></ConfirmProvider>);

  it('傳了 extraAction 才有第三顆，按下去回傳 \'extra\'；確認回 true、取消回 false', async () => {
    const onResult = vi.fn();
    mount({ message: '確定？', confirmLabel: '結案', extraAction: { label: '先產報告' } }, onResult);
    fireEvent.click(screen.getByText('開'));
    fireEvent.click(await screen.findByRole('button', { name: '先產報告' }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith('extra'));
    fireEvent.click(screen.getByText('開'));
    fireEvent.click(await screen.findByRole('button', { name: '結案' }));
    await waitFor(() => expect(onResult).toHaveBeenLastCalledWith(true));
    fireEvent.click(screen.getByText('開'));
    fireEvent.click(await screen.findByRole('button', { name: '取消' }));
    await waitFor(() => expect(onResult).toHaveBeenLastCalledWith(false));
  });

  it('沒傳 extraAction 的呼叫端完全不受影響：沒有第三顆，結果只有 true／false', async () => {
    const onResult = vi.fn();
    mount({ message: '確定？' }, onResult);
    fireEvent.click(screen.getByText('開'));
    await screen.findByRole('alertdialog');
    expect(screen.queryByRole('button', { name: '先產報告' })).toBeNull();
    expect(screen.getAllByRole('button').filter((b) => b.closest('[role="alertdialog"]'))).toHaveLength(2);
  });
});
