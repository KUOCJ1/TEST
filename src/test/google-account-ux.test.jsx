import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext } from '../survey/auth/authContextObject';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import TrialLock from '../survey/trial/TrialLock';
import { SetPasswordPrompt } from '../survey/profile/ProfilePage';
import MyLearningPage from '../survey/learning/MyLearningPage';

// Google 登入後的收尾（2026-12-18）：設定密碼、功能鎖縮成一行、我的學習的順序。

const { api } = vi.hoisted(() => ({
  api: { requestSetPassword: vi.fn(), myGoals: vi.fn(), myReadingList: vi.fn(), myPractice: vi.fn(), myReflections: vi.fn() },
}));
vi.mock('../survey/api/client', () => ({ api }));
beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.myGoals.mockResolvedValue([]);
  api.myReadingList.mockResolvedValue([]);
  api.myPractice.mockResolvedValue(null);
  api.myReflections.mockResolvedValue([]);
});

describe('Google 帳號的「設定密碼」', () => {
  it('說明沒有密碼、不再要人找管理員；按下去寄信，成功後顯示「已寄出」並可再寄一次', async () => {
    api.requestSetPassword.mockResolvedValue({ ok: true });
    render(<SetPasswordPrompt email="boss@gmail.com" />);
    expect(screen.getByText(/你是用 Google 帳號登入，目前沒有密碼/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('管理員');
    expect(document.body.textContent).toContain('boss@gmail.com');
    fireEvent.click(screen.getByRole('button', { name: '設定密碼（寄信到我的 Email）' }));
    expect(await screen.findByRole('status')).toHaveTextContent('已寄出');
    expect(api.requestSetPassword).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '再寄一次' }));
    await waitFor(() => expect(api.requestSetPassword).toHaveBeenCalledTimes(2));
  });

  it('沒有設定寄信（503）時顯示原因與聯絡信箱', async () => {
    api.requestSetPassword.mockRejectedValue(new Error('系統目前無法寄信，請寫信到 info@rong-rise.com 請我們協助設定密碼。'));
    render(<SetPasswordPrompt email="boss@gmail.com" />);
    fireEvent.click(screen.getByRole('button', { name: '設定密碼（寄信到我的 Email）' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('info@rong-rise.com');
  });
});

describe('功能鎖說明縮成一行', () => {
  it('inline：一行淡色小字、含「加入班級後開放」，沒有標題與大卡片', () => {
    render(<TrialLock feature="practice" inline />);
    const note = screen.getByRole('note', { name: /四週微練習（試用帳號未開放）/ });
    expect(note).toHaveTextContent('加入班級後開放');
    expect(note.className).toContain('text-xs');
    expect(screen.queryByRole('heading')).toBeNull();
  });
});

describe('我的學習（試用帳號）', () => {
  it('進行中目標與學習清單在最上面，功能鎖只有一行、排在它們之後', async () => {
    render(
      <AuthContext.Provider value={{ user: { id: 'u', role: 'user', trial: true } }}>
        <MemoryRouter><ConfirmProvider><MyLearningPage /></ConfirmProvider></MemoryRouter>
      </AuthContext.Provider>,
    );
    const goals = await screen.findByRole('heading', { name: /進行中目標/ });
    const list = screen.getByRole('heading', { name: /學習清單/ });
    const lock = screen.getByRole('note', { name: /四週微練習（試用帳號未開放）/ });
    const before = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(goals, list)).toBe(true);
    expect(before(list, lock)).toBe(true);
    expect(lock).toHaveTextContent('加入班級後開放');
    expect(screen.queryByText(/完整版功能$/)).toBeNull(); // 沒有舊的大卡片標題
  });
});
