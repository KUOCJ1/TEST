import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ProfilePage from '../survey/profile/ProfilePage.jsx';

// 學員可在個人設定關閉 AI 小幫手（preferences.aiAssistant === false 即關閉）。
const auth = vi.hoisted(() => ({ value: {} }));
vi.mock('../survey/auth/useAuth', () => ({ useAuth: () => auth.value }));
vi.mock('../survey/api/client', () => ({ api: { assessments: async () => [], exportMyData: vi.fn(), lineStatus: async () => ({ enabled: false, linked: false }) } }));
vi.mock('../survey/pwa/InstallPrompt.jsx', () => ({ default: () => null }));

describe('個人設定：AI 小幫手開關', () => {
  it('預設開啟；切換後以 aiAssistant: false 儲存', async () => {
    const updateProfile = vi.fn().mockResolvedValue({});
    auth.value = { user: { id: 'u1', name: '小明', email: 'a@b.co', role: 'user', preferences: {} }, updateProfile, requestDeletion: vi.fn() };
    render(<ProfilePage />);
    const sw = await screen.findByRole('switch', { name: /顯示 AI 小幫手/ });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(sw);
    await waitFor(() => expect(updateProfile).toHaveBeenCalled());
    expect(updateProfile.mock.calls[0][0].preferences).toMatchObject({ aiAssistant: false });
  });

  it('已關閉時開關顯示為關', async () => {
    auth.value = { user: { id: 'u1', name: '小明', email: 'a@b.co', role: 'user', preferences: { aiAssistant: false } }, updateProfile: vi.fn(), requestDeletion: vi.fn() };
    render(<ProfilePage />);
    expect(await screen.findByRole('switch', { name: /顯示 AI 小幫手/ })).toHaveAttribute('aria-checked', 'false');
  });
});
