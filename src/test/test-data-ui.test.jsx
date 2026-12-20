import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import UsersTab from '../survey/admin/UsersTab';
import FunnelTab from '../survey/admin/FunnelTab';
import { AuthContext } from '../survey/auth/useAuth';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { ToastProvider } from '../survey/components/Toast';

// A5：測試資料預設排除在名單與數字之外；可手動標記／取消。
const m = vi.hoisted(() => ({ adminMarkTestUser: vi.fn(), adminFunnel: vi.fn(), updateCampaignLead: vi.fn(), deleteCampaignLead: vi.fn(), adminUpdateFunnelAccount: vi.fn(), adminMarketingRecipients: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api: m }));

beforeEach(() => Object.values(m).forEach((f) => f.mockReset()));

const account = (id, company, extra = {}) => ({
  id: `c:${id}`, keys: [`c:${id}`], company, status: 'new', statusLabel: '新名單', note: '', nextContactAt: null, dueToday: false, lastActivityAt: '2026-12-10T00:00:00Z', isTest: false,
  people: [{ name: '王', title: '總經理', email: `${id}@x.co`, phone: '0912', marketing: false, sources: ['campaign'] }],
  entries: [{ source: 'campaign', id: `lead-${id}`, at: '2026-12-10T00:00:00Z', level: '導入期', score: 60, size: '10–50人', industry: null, painPoint: null, marketing: false, isTest: false }], ...extra,
});
const summaryOf = (accounts) => ({ total: accounts.length, byStatus: { new: accounts.length, contacted: 0, booked: 0, closed: 0 }, dueToday: 0 });

describe('名單（漏斗）的測試資料', () => {
  const real = [account('a', '真客戶'), account('c', '另一個真客戶')];
  const all = [...real, account('b', '小賀測試', { isTest: true })];
  it('預設只向伺服器要真實資料（不含測試），數字不含測試', async () => {
    m.adminFunnel.mockImplementation((inc) => Promise.resolve({ accounts: inc ? all : real, summary: summaryOf(inc ? all : real) }));
    render(<ToastProvider><ConfirmProvider><FunnelTab /></ConfirmProvider></ToastProvider>);
    expect(await screen.findByText(/共 2 家/)).toBeInTheDocument();
    expect(m.adminFunnel).toHaveBeenCalledWith(false);
    expect(screen.queryByText(/小賀測試/)).toBeNull();
  });
  it('打開「顯示測試資料」才列出並標示；可以手動標記與取消（對這家公司底下的活動名單）', async () => {
    m.adminFunnel.mockImplementation((inc) => Promise.resolve({ accounts: inc ? all : real, summary: summaryOf(inc ? all : real) }));
    m.updateCampaignLead.mockResolvedValue({});
    render(<ToastProvider><ConfirmProvider><FunnelTab showTest /></ConfirmProvider></ToastProvider>);
    expect(await screen.findByText(/共 3 家/)).toBeInTheDocument();
    expect(m.adminFunnel).toHaveBeenCalledWith(true);
    expect(screen.getByText('測試資料')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: '標記為測試' })[0]);
    await waitFor(() => expect(m.updateCampaignLead).toHaveBeenCalledWith('lead-a', { isTest: true }));
  });
});

describe('用戶管理的測試標記與重複帳號提示', () => {
  const U = (id, name, extra = {}) => ({ id, name, email: `${id}@x.co`, role: 'user', ...extra });
  it('顯示「測試資料」與「可能重複帳號」；按鈕切換標記並更新列', async () => {
    m.adminMarkTestUser.mockResolvedValue({ user: { id: 's1', isTest: true } });
    const onChanged = vi.fn();
    const list = [U('s1', '學員一'), U('s2', '陳經理', { isTest: true, possibleDuplicate: true })];
    render(
      <AuthContext.Provider value={{ user: { id: 'me', role: 'admin' } }}>
        <ToastProvider><ConfirmProvider><UsersTab users={list} onUserChanged={onChanged} /></ConfirmProvider></ToastProvider>
      </AuthContext.Provider>,
    );
    expect(screen.getByText('測試資料')).toBeInTheDocument();
    expect(screen.getByText('可能重複帳號')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '標記為測試資料 學員一' }));
    await waitFor(() => expect(m.adminMarkTestUser).toHaveBeenCalledWith('s1', true));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ id: 's1', isTest: true })));
    expect(screen.getByRole('button', { name: '取消測試標記 陳經理' })).toBeInTheDocument();
  });
});
