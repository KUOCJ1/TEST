import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AuditLogTab from '../survey/admin/AuditLogTab.jsx';
import RaterRevealTab from '../survey/admin/RaterRevealTab.jsx';

const m = vi.hoisted(() => ({ adminAuditLog: vi.fn(), revealRaters: vi.fn(), revealCandidates: vi.fn() }));
const mobileFlag = vi.hoisted(() => ({ value: false }));
vi.mock('../survey/hooks/useIsMobile', () => ({ useIsMobile: () => mobileFlag.value }));
vi.mock('../survey/api/client', () => ({ api: m }));

beforeEach(() => { Object.values(m).forEach((f) => f.mockReset()); mobileFlag.value = false; });

describe('稽核紀錄分頁', () => {
  it('列出紀錄（動作用白話名稱），可用動作篩選與載入更多', async () => {
    m.adminAuditLog.mockResolvedValueOnce({
      entries: [{ id: '1', ts: '2026-10-18T10:00:00.000Z', actorEmail: 'admin@x.co', action: 'view_rater_identity', rateeId: 'r1', reason: '客訴調查需要確認評分者的真實身分與評分依據' }],
      actions: ['view_rater_identity', 'delete_group'], hasMore: true,
    });
    render(<AuditLogTab />);
    expect(await screen.findByRole('cell', { name: '還原評分者身分' })).toBeInTheDocument();
    // 理由整段獨立顯示（D4），不混在 key: value 裡被截斷
    expect(screen.getByText('理由：').parentElement).toHaveTextContent('理由：客訴調查需要確認評分者的真實身分與評分依據');
    expect(screen.queryByText(/reason:/)).toBeNull();
    m.adminAuditLog.mockResolvedValueOnce({ entries: [{ id: '2', ts: '2026-10-17T10:00:00.000Z', actorEmail: 'a@x.co', action: 'delete_group' }], actions: [], hasMore: false });
    fireEvent.click(screen.getByRole('button', { name: '載入更多' }));
    expect(await screen.findByRole('cell', { name: '刪除班級' })).toBeInTheDocument();
    expect(m.adminAuditLog).toHaveBeenLastCalledWith({ action: '', actor: '', before: '2026-10-18T10:00:00.000Z' });
    expect(screen.queryByRole('button', { name: '載入更多' })).not.toBeInTheDocument();
  });

  it('沒有紀錄時顯示說明；載入失敗顯示錯誤', async () => {
    m.adminAuditLog.mockResolvedValueOnce({ entries: [], actions: [], hasMore: false });
    const { unmount } = render(<AuditLogTab />);
    expect(await screen.findByText('還沒有紀錄。')).toBeInTheDocument();
    unmount();
    m.adminAuditLog.mockRejectedValueOnce(new Error('需要管理員權限'));
    render(<AuditLogTab />);
    expect(await screen.findByRole('alert')).toHaveTextContent('需要管理員權限');
  });
});

describe('身分還原分頁', () => {
  const candidates = [{ id: 'r1', name: '小明', email: 'm@x.co', raterCount: 3 }, { id: 'r2', name: '小華', email: 'h@x.co', raterCount: 1 }];
  const REASON = '客訴調查需要確認評分者的真實身分與評分依據';

  it('候選名單由伺服器提供：只列有他評資料的人，並顯示他評筆數；不再列全部用戶', async () => {
    m.revealCandidates.mockResolvedValue(candidates);
    render(<RaterRevealTab />);
    expect(await screen.findByRole('option', { name: '小明（m@x.co）・3 筆他評' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /小華/ })).toBeInTheDocument();
    expect(m.revealCandidates).toHaveBeenCalledWith('leadership-compass');
  });

  it('搜尋會縮小候選名單', async () => {
    m.revealCandidates.mockResolvedValue(candidates);
    render(<RaterRevealTab />);
    await screen.findByRole('option', { name: /小明/ });
    fireEvent.change(screen.getByLabelText(/搜尋受評者/), { target: { value: 'h@x' } });
    expect(screen.queryByRole('option', { name: /小明/ })).toBeNull();
    expect(screen.getByRole('option', { name: /小華/ })).toBeInTheDocument();
  });

  it('沒有任何人有他評資料：明說沒有可以還原的對象', async () => {
    m.revealCandidates.mockResolvedValue([]);
    render(<RaterRevealTab />);
    expect(await screen.findByText(/沒有可以還原的對象/)).toBeInTheDocument();
  });

  it('候選名單載入失敗：顯示錯誤', async () => {
    m.revealCandidates.mockRejectedValue(new Error('需要管理員權限'));
    render(<RaterRevealTab />);
    expect(await screen.findByRole('alert')).toHaveTextContent('需要管理員權限');
  });

  it('提醒會留稽核；沒選受評者、理由不到 15 字都不會送出', async () => {
    m.revealCandidates.mockResolvedValue(candidates);
    render(<RaterRevealTab />);
    await screen.findByRole('option', { name: /小明/ });
    expect(screen.getByRole('note')).toHaveTextContent('每次查看都會留下稽核紀錄');
    fireEvent.click(screen.getByRole('button', { name: /還原並查看/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('請先選擇受評者');
    fireEvent.change(screen.getByLabelText('受評者'), { target: { value: 'r1' } });
    fireEvent.change(screen.getByLabelText(/還原理由/), { target: { value: '字'.repeat(14) } });
    fireEvent.click(screen.getByRole('button', { name: /還原並查看/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('至少 15 個字');
    expect(screen.getByText(/必填，至少 15 個字/)).toBeInTheDocument();
    expect(m.revealRaters).not.toHaveBeenCalled();
  });

  it('剛好 15 個字就送出；顯示評分者身分與各構面平均', async () => {
    m.revealCandidates.mockResolvedValue(candidates);
    m.revealRaters.mockResolvedValue({
      ratee: { id: 'r1', name: '小明' },
      submissions: [
        { id: 's', raterType: 'self', userName: '小明' },
        { id: 'p', raterType: 'peer', userName: '同事甲', phase: 'pre', createdAt: '2026-10-10T00:00:00Z', result: { dimensions: [{ subtitle: 'Find', average: 4.25 }] } },
      ],
    });
    render(<RaterRevealTab />);
    await screen.findByRole('option', { name: /小明/ });
    fireEvent.change(screen.getByLabelText('受評者'), { target: { value: 'r1' } });
    fireEvent.change(screen.getByLabelText(/還原理由/), { target: { value: '字'.repeat(15) } });
    fireEvent.click(screen.getByRole('button', { name: /還原並查看/ }));
    expect(await screen.findByText('同事甲')).toBeInTheDocument();
    expect(screen.getByText(/Find 4\.3/)).toBeInTheDocument();
    await waitFor(() => expect(m.revealRaters).toHaveBeenCalledWith('r1', { assessmentId: 'leadership-compass', reason: '字'.repeat(15) }));
    expect(screen.queryByText('小明', { selector: 'td' })).not.toBeInTheDocument();
  });

  it('理由用整句：前後空白去掉再送', async () => {
    m.revealCandidates.mockResolvedValue(candidates);
    m.revealRaters.mockResolvedValue({ ratee: { id: 'r1', name: '小明' }, submissions: [] });
    render(<RaterRevealTab />);
    await screen.findByRole('option', { name: /小明/ });
    fireEvent.change(screen.getByLabelText('受評者'), { target: { value: 'r1' } });
    fireEvent.change(screen.getByLabelText(/還原理由/), { target: { value: `  ${REASON}  ` } });
    fireEvent.click(screen.getByRole('button', { name: /還原並查看/ }));
    await waitFor(() => expect(m.revealRaters).toHaveBeenCalledWith('r1', { assessmentId: 'leadership-compass', reason: REASON }));
  });
});

describe('稽核紀錄的時間欄（DEF-003）', () => {
  it('只顯示一個台灣時間（24 小時制），不再同一格出現兩個時間', async () => {
    m.adminAuditLog.mockResolvedValueOnce({
      entries: [
        { id: 'a', ts: '2026-12-21T00:29:00.000Z', actorEmail: 'a@x.co', action: 'delete_group' }, // 台灣 08:29
        { id: 'b', ts: '2026-12-20T16:05:00.000Z', actorEmail: 'a@x.co', action: 'delete_group' }, // 台灣隔天 00:05，不是 24:05
        { id: 'c', ts: '2026-12-21T13:30:00.000Z', actorEmail: 'a@x.co', action: 'delete_group' }, // 台灣 21:30
      ],
      actions: [], hasMore: false,
    });
    render(<AuditLogTab />);
    expect(await screen.findByText('2026/12/21 08:29')).toBeInTheDocument();
    expect(screen.getByText('2026/12/21 00:05')).toBeInTheDocument();
    expect(screen.getByText('2026/12/21 21:30')).toBeInTheDocument();
    expect(screen.queryByText(/08:29\s+00:29/)).toBeNull();
  });
});

describe('稽核紀錄的時間欄：手機卡片版（DEF-003）', () => {
  it('手機版也只顯示一個台灣時間', async () => {
    mobileFlag.value = true;
    m.adminAuditLog.mockResolvedValueOnce({ entries: [{ id: 'a', ts: '2026-12-21T00:29:00.000Z', actorEmail: 'a@x.co', action: 'delete_group' }], actions: [], hasMore: false });
    render(<AuditLogTab />);
    expect(await screen.findByText('2026/12/21 08:29')).toBeInTheDocument();
    expect(screen.queryByText(/08:29\s+00:29/)).toBeNull();
  });
});
