import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import UsersTab from '../survey/admin/UsersTab';
import CampaignLeadsTab from '../survey/admin/CampaignLeadsTab';
import { AuthContext } from '../survey/auth/useAuth';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { ToastProvider } from '../survey/components/Toast';

// A5：測試資料預設排除在名單與數字之外；可手動標記／取消。
const m = vi.hoisted(() => ({ adminMarkTestUser: vi.fn(), campaignLeads: vi.fn(), updateCampaignLead: vi.fn(), deleteCampaignLead: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api: m }));

beforeEach(() => Object.values(m).forEach((f) => f.mockReset()));

const lead = (id, company, extra = {}) => ({
  id, createdAt: '2026-12-10T00:00:00Z', status: 'new', note: '', contact: { company, name: '王', title: '總經理', size: '10–50人', email: `${id}@x.co`, phone: '0912' },
  result: { level: { name: '導入期' }, score: 60, dimensions: [{ name: '策略', average: 3 }] }, consent: { marketing: false }, source: {}, ...extra,
});

describe('活動名單的測試資料', () => {
  const leads = [lead('l1', '真客戶'), lead('l2', '小賀測試', { isTest: true }), lead('l3', '另一個真客戶')];
  it('預設不列測試名單、數字不含測試；並說明另有幾筆未計入', async () => {
    m.campaignLeads.mockResolvedValue(leads);
    render(<ToastProvider><ConfirmProvider><CampaignLeadsTab /></ConfirmProvider></ToastProvider>);
    expect(await screen.findByText(/共 2 筆/)).toBeInTheDocument();
    expect(screen.getByText(/另有 1 筆測試資料未計入/)).toBeInTheDocument();
    expect(screen.queryByText(/小賀測試/)).toBeNull();
  });
  it('打開「顯示測試資料」才列出，並標示；可以手動標記與取消', async () => {
    m.campaignLeads.mockResolvedValue(leads);
    m.updateCampaignLead.mockImplementation((id, body) => Promise.resolve({ ...leads.find((l) => l.id === id), ...body }));
    render(<ToastProvider><ConfirmProvider><CampaignLeadsTab showTest /></ConfirmProvider></ToastProvider>);
    expect(await screen.findByText(/共 3 筆/)).toBeInTheDocument();
    expect(screen.getByText('測試資料')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: '標記為測試' })[0]);
    await waitFor(() => expect(m.updateCampaignLead).toHaveBeenCalledWith('l1', { isTest: true }));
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
