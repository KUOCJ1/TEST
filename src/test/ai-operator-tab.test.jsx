import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

const m = vi.hoisted(() => ({
  operatorKeys: vi.fn(), operatorCreateKey: vi.fn(), operatorRevokeKey: vi.fn(),
  operatorApprovals: vi.fn(), operatorApprove: vi.fn(), operatorReject: vi.fn(), operatorActivity: vi.fn(),
}));
vi.mock('../survey/api/client', () => ({ api: m }));
vi.mock('../survey/utils/format', async (orig) => ({ ...(await orig()), copyToClipboard: vi.fn().mockResolvedValue(true) }));

import AiOperatorTab from '../survey/admin/AiOperatorTab';

const LIMITS = { maxActive: 3, defaultTtlDays: 90, maxTtlDays: 180, perMinute: 60, writesPerMinute: 20 };
const info = (over = {}) => ({ enabled: true, totpEnabled: true, ipAllowlist: false, limits: LIMITS, keys: [], ...over });
const NOW = '2026-12-20T10:00:00.000Z';
const key = (over = {}) => ({ id: 'k1', name: 'Claude 營運', prefix: 'aiop_ab12', status: 'active', daysLeft: 80, expiresAt: NOW, lastUsedAt: null, lastUsedIp: null, revokedAt: null, ...over });

beforeEach(() => {
  Object.values(m).forEach((f) => f.mockReset());
  m.operatorKeys.mockResolvedValue(info());
  m.operatorApprovals.mockResolvedValue({ approvals: [] });
  m.operatorActivity.mockResolvedValue({ callsToday: 0, lastCallAt: null, recent: [] });
});

describe('AI 營運員分頁', () => {
  it('總開關關閉時說明只能從伺服器開啟', async () => {
    m.operatorKeys.mockResolvedValue(info({ enabled: false }));
    render(<AiOperatorTab />);
    expect(await screen.findByText(/營運員功能：已關閉/)).toBeInTheDocument();
    expect(screen.getByText(/AI_OPERATOR_ENABLED=true/)).toBeInTheDocument();
  });

  it('沒有啟用兩步驟驗證時，不給產生金鑰的表單', async () => {
    m.operatorKeys.mockResolvedValue(info({ totpEnabled: false }));
    render(<AiOperatorTab />);
    expect(await screen.findByText(/必須先啟用兩步驟驗證/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '產生金鑰' })).toBeNull();
  });

  it('產生金鑰：明文只顯示一次，關閉後就消失', async () => {
    m.operatorCreateKey.mockResolvedValue({ token: 'aiop_testtoken_value', key: key() });
    render(<AiOperatorTab />);
    fireEvent.change(await screen.findByLabelText(/名稱/), { target: { value: 'Claude 營運' } });
    fireEvent.change(screen.getByLabelText(/驗證碼/), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: '產生金鑰' }));
    expect(await screen.findByTestId('operator-token')).toHaveTextContent('aiop_testtoken_value');
    expect(m.operatorCreateKey).toHaveBeenCalledWith({ name: 'Claude 營運', ttlDays: 90, totpCode: '123456' });
    fireEvent.click(screen.getByRole('button', { name: '我已存好，關閉' }));
    expect(screen.queryByTestId('operator-token')).toBeNull();
  });

  it('金鑰列表只顯示前綴與到期，撤銷前要確認', async () => {
    m.operatorKeys.mockResolvedValue(info({ keys: [key()] }));
    m.operatorRevokeKey.mockResolvedValue({ ok: true });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<AiOperatorTab />);
    expect(await screen.findByText(/aiop_ab12…/)).toBeInTheDocument();
    expect(screen.getByText(/80 天後到期/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '撤銷' }));
    await waitFor(() => expect(m.operatorRevokeKey).toHaveBeenCalledWith('k1'));
    expect(confirm).toHaveBeenCalled();
    confirm.mockRestore();
  });

  it('待核准：顯示白話說明，核准與拒絕各打對的 API', async () => {
    m.operatorApprovals.mockResolvedValue({ approvals: [{ id: 'a1', status: 'pending', kindLabel: '結案並封存班級', summary: '封存「示範班」（12 人）', keyName: 'Claude 營運', createdAt: NOW, expiresAt: NOW }] });
    m.operatorApprove.mockResolvedValue({ ok: true });
    m.operatorReject.mockResolvedValue({ ok: true });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<AiOperatorTab />);
    expect(await screen.findByText('封存「示範班」（12 人）')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '拒絕' }));
    await waitFor(() => expect(m.operatorReject).toHaveBeenCalledWith('a1'));
    fireEvent.click(screen.getByRole('button', { name: '核准並執行' }));
    await waitFor(() => expect(m.operatorApprove).toHaveBeenCalledWith('a1'));
    confirm.mockRestore();
  });
});
