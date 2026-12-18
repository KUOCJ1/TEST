import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AuthContext } from '../survey/auth/authContextObject';
import ProfileGate from '../survey/auth/ProfileGate';
import LoginPage from '../survey/auth/LoginPage';
import { COMPANY_SIZE_OPTIONS } from '../survey/auth/profileFields';
import { COMPANY_SIZE_OPTIONS as SERVER_SIZES, PROFILE_FIELDS } from '../../server/src/lib/profile.js';
import { POLICY_VERSION } from '../survey/legal/policy';

// Google 登入與第一次登入的會員資料（Sprint 52）。

const { api } = vi.hoisted(() => ({ api: { authProviders: vi.fn(), linkGoogle: vi.fn() } }));
vi.mock('../survey/api/client', () => ({ api }));
beforeEach(() => { api.authProviders.mockReset(); api.linkGoogle.mockReset(); });

describe('會員資料頁', () => {
  it('選項與伺服器一致', () => {
    expect(COMPANY_SIZE_OPTIONS).toEqual(SERVER_SIZES);
    expect(Object.entries(PROFILE_FIELDS).filter(([, f]) => f.required).map(([k]) => k)).toEqual(['company', 'title']);
  });

  it('姓名從帳號帶入；必填與同意齊全才能送出；送出姓名、資料與同意', async () => {
    const completeOnboarding = vi.fn().mockResolvedValue({});
    const user = { name: '王老闆', email: 'boss@gmail.com', consent: null, profile: {} };
    render(<AuthContext.Provider value={{ user, completeOnboarding, logout: vi.fn() }}><ProfileGate /></AuthContext.Provider>);
    expect(screen.getByLabelText(/^姓名/)).toHaveValue('王老闆');
    expect(screen.getByDisplayValue('boss@gmail.com')).toHaveAttribute('readonly');
    const done = screen.getByRole('button', { name: '完成，開始使用' });
    fireEvent.change(screen.getByLabelText(/^公司／組織/), { target: { value: '範例商行' } });
    fireEvent.change(screen.getByLabelText(/^職稱/), { target: { value: '總經理' } });
    expect(done).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /隱私權政策/ }));
    fireEvent.change(screen.getByLabelText(/^公司人數/), { target: { value: '10–50人' } });
    fireEvent.click(done);
    await waitFor(() => expect(completeOnboarding).toHaveBeenCalled());
    const body = completeOnboarding.mock.calls[0][0];
    expect(body.acceptPolicy).toBe(true);
    expect(body.name).toBe('王老闆');
    expect(body.profile).toMatchObject({ company: '範例商行', title: '總經理', companySize: '10–50人' });
  });

  it('已同意現行政策的舊帳號：不再出現同意勾選', () => {
    const user = { name: '舊學員', email: 'a@b.co', consent: { version: POLICY_VERSION }, profile: {} };
    render(<AuthContext.Provider value={{ user, completeOnboarding: vi.fn(), logout: vi.fn() }}><ProfileGate /></AuthContext.Provider>);
    expect(screen.queryByRole('checkbox', { name: /隱私權政策/ })).toBeNull();
  });
});

describe('登入頁的 Google 按鈕', () => {
  afterEach(() => { delete window.google; });

  it('沒有設定 Google：維持 Email 表單', async () => {
    api.authProviders.mockResolvedValue({ googleClientId: null });
    render(<AuthContext.Provider value={{ user: null, login: vi.fn(), register: vi.fn(), loginWithGoogle: vi.fn() }}><LoginPage /></AuthContext.Provider>);
    await waitFor(() => expect(api.authProviders).toHaveBeenCalled());
    expect(screen.getByPlaceholderText('you@example.com')).toBeInTheDocument();
    expect(screen.queryByTestId('google-signin')).toBeNull();
  });

  it('有設定 Google：先顯示 Google 按鈕，Email 收在連結後面；拿到 credential 就送出（帶報到碼）', async () => {
    let callback;
    window.google = { accounts: { id: { initialize: (o) => { callback = o.callback; }, renderButton: vi.fn() } } };
    api.authProviders.mockResolvedValue({ googleClientId: 'cid' });
    const loginWithGoogle = vi.fn().mockResolvedValue({});
    render(<AuthContext.Provider value={{ user: null, login: vi.fn(), register: vi.fn(), loginWithGoogle }}><LoginPage joinCode="JOIN1234" /></AuthContext.Provider>);
    expect(await screen.findByTestId('google-signin')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('you@example.com')).toBeNull();
    await waitFor(() => expect(window.google.accounts.id.renderButton).toHaveBeenCalled());
    callback({ credential: 'tok' });
    await waitFor(() => expect(loginWithGoogle).toHaveBeenCalledWith({ credential: 'tok', joinCode: 'JOIN1234' }));
    fireEvent.click(screen.getByRole('button', { name: /改用 Email 登入或註冊/ }));
    expect(screen.getByPlaceholderText('you@example.com')).toBeInTheDocument();
  });

  it('教練開了兩步驟驗證：Google 之後要輸入驗證碼，用同一個 credential 再送一次', async () => {
    let callback;
    window.google = { accounts: { id: { initialize: (o) => { callback = o.callback; }, renderButton: vi.fn() } } };
    api.authProviders.mockResolvedValue({ googleClientId: 'cid' });
    const err = Object.assign(new Error('請輸入驗證碼'), { code: 'TOTP_REQUIRED' });
    const loginWithGoogle = vi.fn().mockRejectedValueOnce(err).mockResolvedValue({});
    render(<AuthContext.Provider value={{ user: null, login: vi.fn(), register: vi.fn(), loginWithGoogle }}><LoginPage /></AuthContext.Provider>);
    await waitFor(() => expect(window.google.accounts.id.renderButton).toHaveBeenCalled());
    callback({ credential: 'tok' });
    fireEvent.change(await screen.findByPlaceholderText('6 位數驗證碼或備用碼'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: '驗證並登入' }));
    await waitFor(() => expect(loginWithGoogle).toHaveBeenLastCalledWith({ credential: 'tok', totpCode: '123456' }));
  });

  it('第一次用 Google：先顯示建立帳號頁（Email 不可改），必填與同意齊全才送出；帶同意、姓名、會員資料與報到碼', async () => {
    let callback;
    window.google = { accounts: { id: { initialize: (o) => { callback = o.callback; }, renderButton: vi.fn() } } };
    api.authProviders.mockResolvedValue({ googleClientId: 'cid' });
    const loginWithGoogle = vi.fn()
      .mockResolvedValueOnce({ signupRequired: true, email: 'boss@gmail.com', name: '王老闆' })
      .mockResolvedValue({});
    render(<AuthContext.Provider value={{ user: null, login: vi.fn(), register: vi.fn(), loginWithGoogle }}><LoginPage joinCode="JOIN1234" /></AuthContext.Provider>);
    await waitFor(() => expect(window.google.accounts.id.renderButton).toHaveBeenCalled());
    callback({ credential: 'tok' });
    const form = await screen.findByRole('form', { name: '用 Google 帳號建立帳號' });
    expect(screen.getByDisplayValue('boss@gmail.com')).toHaveAttribute('readonly');
    expect(screen.getByDisplayValue('王老闆')).toBeInTheDocument();
    const submit = screen.getByRole('button', { name: '同意並建立帳號' });
    fireEvent.change(screen.getByLabelText(/^公司／組織/), { target: { value: '範例商行' } });
    fireEvent.change(screen.getByLabelText(/^職稱/), { target: { value: '總經理' } });
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /隱私權政策/ }));
    fireEvent.submit(form);
    await waitFor(() => expect(loginWithGoogle).toHaveBeenCalledTimes(2));
    expect(loginWithGoogle.mock.calls[1][0]).toMatchObject({
      credential: 'tok', acceptPolicy: true, joinCode: 'JOIN1234', name: '王老闆', profile: { company: '範例商行', title: '總經理' },
    });
  });
});

describe('個人設定：連結 Google 帳號', () => {
  afterEach(() => { delete window.google; });
  it('沒連結過才顯示；連結後重新讀取帳號', async () => {
    let callback;
    window.google = { accounts: { id: { initialize: (o) => { callback = o.callback; }, renderButton: vi.fn() } } };
    api.authProviders.mockResolvedValue({ googleClientId: 'cid' });
    api.linkGoogle.mockResolvedValue({});
    const refreshUser = vi.fn().mockResolvedValue({});
    const { default: LinkGoogleCard } = await import('../survey/profile/LinkGoogleCard');
    const { rerender } = render(<AuthContext.Provider value={{ user: { email: 'a@b.co', googleLinked: false }, refreshUser }}><LinkGoogleCard /></AuthContext.Provider>);
    expect(await screen.findByRole('region', { name: '連結 Google 帳號' })).toHaveTextContent('a@b.co');
    await waitFor(() => expect(window.google.accounts.id.renderButton).toHaveBeenCalled());
    callback({ credential: 'tok' });
    await waitFor(() => expect(refreshUser).toHaveBeenCalled());
    expect(api.linkGoogle).toHaveBeenCalledWith('tok');
    rerender(<AuthContext.Provider value={{ user: { email: 'a@b.co', googleLinked: true }, refreshUser }}><LinkGoogleCard /></AuthContext.Provider>);
    expect(screen.queryByRole('region', { name: '連結 Google 帳號' })).toBeNull();
  });
});
