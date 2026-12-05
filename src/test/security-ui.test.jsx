import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ProfilePage from '../survey/profile/ProfilePage.jsx';
import LoginPage from '../survey/auth/LoginPage.jsx';

const auth = vi.hoisted(() => ({ value: {} }));
const m = vi.hoisted(() => ({
  twoFactorStatus: vi.fn(), twoFactorSetup: vi.fn(), twoFactorEnable: vi.fn(), twoFactorDisable: vi.fn(), logoutAllDevices: vi.fn(),
  lineStatus: vi.fn(), login: vi.fn(),
}));
vi.mock('../survey/auth/useAuth', () => ({ useAuth: () => auth.value }));
vi.mock('../survey/api/client', () => ({ api: { assessments: async () => [], exportMyData: vi.fn(), ...m } }));
vi.mock('../survey/pwa/InstallPrompt.jsx', () => ({ default: () => null }));

beforeEach(() => { Object.values(m).forEach((f) => f.mockReset()); m.lineStatus.mockResolvedValue({ enabled: false }); });
const asRole = (role) => { auth.value = { user: { id: 'u1', name: '小明', email: 'a@b.co', role, preferences: {} }, updateProfile: vi.fn(), requestDeletion: vi.fn(), login: m.login, register: vi.fn() }; };

describe('個人設定：帳號安全', () => {
  it('學員：只有「登出所有其他裝置」，沒有兩步驟驗證', async () => {
    asRole('user'); m.twoFactorStatus.mockResolvedValue({ available: false, enabled: false });
    m.logoutAllDevices.mockResolvedValue({ ok: true });
    render(<ProfilePage />);
    fireEvent.click(await screen.findByRole('button', { name: '登出所有其他裝置' }));
    await waitFor(() => expect(m.logoutAllDevices).toHaveBeenCalled());
    expect(screen.queryByText(/兩步驟驗證（/)).not.toBeInTheDocument();
  });

  it('教練：設定 → 輸入驗證碼啟用 → 只顯示一次備用碼', async () => {
    asRole('coach'); m.twoFactorStatus.mockResolvedValue({ available: true, enabled: false, recoveryRemaining: 0 });
    m.twoFactorSetup.mockResolvedValue({ secret: 'ABCDEFGH', otpauthUrl: 'otpauth://totp/x?secret=ABCDEFGH' });
    m.twoFactorEnable.mockResolvedValue({ ok: true, recoveryCodes: ['AAAAA-BBBBB', 'CCCCC-DDDDD'] });
    render(<ProfilePage />);
    fireEvent.click(await screen.findByRole('button', { name: '開始設定' }));
    expect(await screen.findByText(/密鑰：ABCDEFGH/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('驗證碼'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: '啟用' }));
    expect(await screen.findByText('AAAAA-BBBBB')).toBeInTheDocument();
    expect(screen.getByText(/只會顯示這一次/)).toBeInTheDocument();
    expect(m.twoFactorEnable).toHaveBeenCalledWith('123456');
  });

  it('通知偏好有三個細項開關，預設開啟', async () => {
    asRole('user'); m.twoFactorStatus.mockResolvedValue({ available: false });
    render(<ProfilePage />);
    for (const n of [/作答期限提醒/, /360° 評分提醒/, /課後追蹤問卷提醒/]) expect(await screen.findByRole('switch', { name: n })).toHaveAttribute('aria-checked', 'true');
  });
});

describe('登入：兩步驟驗證', () => {
  it('密碼對、伺服器要驗證碼 → 出現驗證碼欄位 → 帶 totpCode 重送', async () => {
    asRole('user');
    m.login.mockRejectedValueOnce(Object.assign(new Error('請輸入驗證碼'), { code: 'TOTP_REQUIRED' })).mockResolvedValueOnce({});
    render(<LoginPage onBack={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText('you@example.com'), { target: { value: 'c@b.co' } });
    fireEvent.change(screen.getByPlaceholderText('至少 8 碼'), { target: { value: 'abcdef12' } });
    fireEvent.click(screen.getByRole('button', { name: '登入帳號' }));
    const field = await screen.findByPlaceholderText('6 位數驗證碼或備用碼');
    fireEvent.change(field, { target: { value: '654321' } });
    fireEvent.click(screen.getByRole('button', { name: '登入帳號' }));
    await waitFor(() => expect(m.login).toHaveBeenCalledTimes(2));
    expect(m.login.mock.calls[1][0]).toMatchObject({ email: 'c@b.co', totpCode: '654321' });
    expect(m.login.mock.calls[0][0].totpCode).toBeUndefined();
  });
});
