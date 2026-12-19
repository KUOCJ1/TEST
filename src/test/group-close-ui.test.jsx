import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import GroupListPanel from '../survey/coach/GroupListPanel';
import ArchivedGroupsSection from '../survey/admin/ArchivedGroupsSection';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';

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
