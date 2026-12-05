import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ProfilePage from '../survey/profile/ProfilePage.jsx';
import AutoRemindToggle from '../survey/coach/AutoRemindToggle.jsx';

const auth = vi.hoisted(() => ({ value: {} }));
const m = vi.hoisted(() => ({
  lineStatus: vi.fn(), lineCreateCode: vi.fn(), lineUnlink: vi.fn(), updateGroup: vi.fn(),
}));
vi.mock('../survey/auth/useAuth', () => ({ useAuth: () => auth.value }));
vi.mock('../survey/api/client', () => ({ api: { assessments: async () => [], exportMyData: vi.fn(), ...m } }));
vi.mock('../survey/pwa/InstallPrompt.jsx', () => ({ default: () => null }));

const asUser = () => { auth.value = { user: { id: 'u1', name: '小明', email: 'a@b.co', role: 'user', preferences: {} }, updateProfile: vi.fn(), requestDeletion: vi.fn() }; };

describe('個人設定：LINE 提醒', () => {
  it('伺服器沒啟用 LINE 時整張卡片不出現', async () => {
    asUser(); m.lineStatus.mockResolvedValue({ enabled: false, linked: false });
    render(<ProfilePage />);
    await screen.findByText('通知偏好');
    expect(screen.queryByText('LINE 提醒')).not.toBeInTheDocument();
  });

  it('產生綁定碼 → 顯示 8 碼；已綁定時可解除', async () => {
    asUser(); m.lineStatus.mockResolvedValue({ enabled: true, linked: false });
    m.lineCreateCode.mockResolvedValue({ code: 'ABCD2345', expiresInSeconds: 600 });
    const { unmount } = render(<ProfilePage />);
    fireEvent.click(await screen.findByRole('button', { name: '產生綁定碼' }));
    expect(await screen.findByText('ABCD2345')).toBeInTheDocument();
    unmount();

    m.lineStatus.mockResolvedValue({ enabled: true, linked: true }); m.lineUnlink.mockResolvedValue({ ok: true });
    render(<ProfilePage />);
    fireEvent.click(await screen.findByRole('button', { name: '解除綁定' }));
    await waitFor(() => expect(m.lineUnlink).toHaveBeenCalled());
    expect(await screen.findByRole('button', { name: '產生綁定碼' })).toBeInTheDocument();
  });

  it('通知偏好說明提到每週最多 1 則', async () => {
    asUser(); m.lineStatus.mockResolvedValue({ enabled: false });
    render(<ProfilePage />);
    expect(await screen.findByText(/每週最多寄 1 則/)).toBeInTheDocument();
  });
});

describe('教練：班級自動提醒開關', () => {
  it('顯示彙總次數；切換以 autoRemind 儲存；沒有任何名單', async () => {
    m.updateGroup.mockResolvedValue({ id: 'g1', autoRemind: false });
    const onUpdated = vi.fn();
    render(<AutoRemindToggle group={{ id: 'g1', autoRemind: true, reminderSummary: { enabled: true, sent: 7, lastAt: '2026-12-10T04:00:00Z' } }} onGroupUpdated={onUpdated} showToast={vi.fn()} />);
    expect(screen.getByText(/目前已自動提醒 7 人次/)).toBeInTheDocument();
    expect(screen.getByText(/看不到名單/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(m.updateGroup).toHaveBeenCalledWith('g1', { autoRemind: false }));
    expect(onUpdated).toHaveBeenCalled();
  });

  it('既有班級沒有這個欄位＝關閉', () => {
    render(<AutoRemindToggle group={{ id: 'g1' }} onGroupUpdated={vi.fn()} showToast={vi.fn()} />);
    expect(screen.getByRole('checkbox')).not.toBeChecked();
  });
});
