import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CoachWorkbench from '../survey/coach/CoachWorkbench.jsx';
import { closeGroupFlow } from '../survey/coach/closeGroupFlow.js';
import { api } from '../survey/api/client';

// 補強：「結案並封存」要找得到、手機點得到。所有入口共用同一支流程，確認視窗內容只有一份。
vi.mock('../survey/components/useToast', () => ({ useToast: () => vi.fn() }));
vi.mock('../survey/api/client', () => ({
  api: { coachWorkbench: vi.fn(), groupCloseSummary: vi.fn(), closeGroup: vi.fn() },
}));

const summary = { members: 4, submissions: 9, sessions: 2, openInvites: 1, lastClientReportAt: null };

describe('closeGroupFlow（所有結案入口共用）', () => {
  let confirm; let onClosed; let onError; let onOpenReport; let showToast;
  beforeEach(() => {
    vi.clearAllMocks();
    api.groupCloseSummary.mockResolvedValue(summary);
    api.closeGroup.mockResolvedValue({ ok: true, archived: true });
    confirm = vi.fn().mockResolvedValue(true);
    onClosed = vi.fn(); onError = vi.fn(); onOpenReport = vi.fn(); showToast = vi.fn();
  });

  it('確認視窗：列出影響數量與報告檢查（C2），確認後封存並通知呼叫端', async () => {
    const r = await closeGroupFlow('g1', { confirm, onClosed, onError, showToast });
    const arg = confirm.mock.calls[0][0];
    expect(arg.title).toBe('結案並封存這個班？');
    expect(arg.confirmLabel).toBe('結案並封存');
    expect(arg.message).toContain('4 位成員');
    expect(arg.message).toContain('9 筆作答');
    expect(arg.message).toContain('還沒有產出過客戶版報告');
    expect(api.closeGroup).toHaveBeenCalledWith('g1');
    expect(onClosed).toHaveBeenCalledWith('g1');
    expect(showToast).toHaveBeenCalled();
    expect(r).toBe('closed');
  });

  it('有產出過報告時寫最後一次的日期', async () => {
    api.groupCloseSummary.mockResolvedValue({ ...summary, lastClientReportAt: '2026-12-10T08:00:00.000Z' });
    await closeGroupFlow('g1', { confirm, onClosed });
    expect(confirm.mock.calls[0][0].message).toContain('最後一次產出客戶版報告是');
    expect(confirm.mock.calls[0][0].message).toContain('2026');
  });

  it('給了 onOpenReport 才有「先產報告」；按下去開報告、不結案', async () => {
    confirm.mockResolvedValue('extra');
    const r = await closeGroupFlow('g1', { confirm, onClosed, onOpenReport });
    expect(confirm.mock.calls[0][0].extraAction).toEqual({ label: '先產報告' });
    expect(onOpenReport).toHaveBeenCalledWith('g1');
    expect(api.closeGroup).not.toHaveBeenCalled();
    expect(onClosed).not.toHaveBeenCalled();
    expect(r).toBe('report');
  });

  it('沒給 onOpenReport 時不顯示「先產報告」；取消則什麼都不做', async () => {
    confirm.mockResolvedValue(false);
    const r = await closeGroupFlow('g1', { confirm, onClosed });
    expect(confirm.mock.calls[0][0].extraAction).toBeUndefined();
    expect(api.closeGroup).not.toHaveBeenCalled();
    expect(r).toBe('cancelled');
  });

  it('封存失敗：交給 onError，不呼叫 onClosed', async () => {
    api.closeGroup.mockRejectedValue(new Error('已有進行中的作答'));
    const r = await closeGroupFlow('g1', { confirm, onClosed, onError });
    expect(onError).toHaveBeenCalledWith('已有進行中的作答');
    expect(onClosed).not.toHaveBeenCalled();
    expect(r).toBe('failed');
  });

  it('摘要載入失敗不擋結案（只是少一行說明）', async () => {
    api.groupCloseSummary.mockRejectedValue(new Error('x'));
    const r = await closeGroupFlow('g1', { confirm, onClosed });
    expect(r).toBe('closed');
    expect(confirm.mock.calls[0][0].message).toContain('封存後資料全部保留');
  });
});

describe('工作台「可以結案了」每一列的「結案並封存」按鈕', () => {
  beforeEach(() => vi.clearAllMocks());
  const data = { groups: [], mailConfigured: true, closable: [{ id: 'c1', name: '舊班', companyName: '甲公司', endedDaysAgo: 45 }] };

  it('有 onCloseGroup 時每列都有按鈕（含班名的無障礙名稱），按下去帶班級 id', async () => {
    api.coachWorkbench.mockResolvedValue(data);
    const onCloseGroup = vi.fn();
    const onOpen = vi.fn();
    render(<CoachWorkbench onOpenGroup={onOpen} onCloseGroup={onCloseGroup} />);
    const btn = await screen.findByRole('button', { name: '結案並封存 舊班' });
    expect(btn).toHaveTextContent('結案並封存');
    fireEvent.click(btn);
    expect(onCloseGroup).toHaveBeenCalledWith('c1');
    fireEvent.click(screen.getByRole('button', { name: '去看 舊班' }));
    expect(onOpen).toHaveBeenCalledWith('c1');
  });

  it('沒傳 onCloseGroup 時只有「去看」（不憑空多出按鈕）', async () => {
    api.coachWorkbench.mockResolvedValue(data);
    render(<CoachWorkbench onOpenGroup={() => {}} />);
    await screen.findByRole('button', { name: '去看 舊班' });
    await waitFor(() => expect(screen.queryByRole('button', { name: /結案並封存/ })).toBeNull());
  });
});

describe('手機版工作台（收合）的標題', () => {
  it('有可以結案的班時，標題寫「N 個班可結案」，不能只寫「沒有待辦」', async () => {
    vi.resetModules();
    vi.doMock('../survey/hooks/useIsMobile', () => ({ useIsMobile: () => true }));
    const { default: Mobile } = await import('../survey/coach/CoachWorkbench.jsx');
    const { api: a } = await import('../survey/api/client');
    a.coachWorkbench.mockResolvedValue({ groups: [], mailConfigured: true, closable: [{ id: 'c1', name: '舊班', companyName: '', endedDaysAgo: 40 }] });
    render(<Mobile onOpenGroup={() => {}} onCloseGroup={() => {}} />);
    const summary = await screen.findByText('今天要做什麼');
    expect(summary.closest('summary')).toHaveTextContent('1 個班可結案');
    expect(summary.closest('summary')).not.toHaveTextContent('沒有待辦');
    vi.doUnmock('../survey/hooks/useIsMobile');
  });
});
