import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';
import LoginPage from '../survey/auth/LoginPage';
import { AuthContext } from '../survey/auth/authContextObject';
import { ToastContext } from '../survey/components/useToast';

// 登入入口的網址與流程（Sprint 53 第一批）。

const { api } = vi.hoisted(() => ({
  api: {
    session: vi.fn(), authProviders: vi.fn(), publicJoinInfo: vi.fn(), publicInviteInfo: vi.fn(),
    forgotPassword: vi.fn(), login: vi.fn(), register: vi.fn(), googleLogin: vi.fn(), logout: vi.fn(),
  },
}));
vi.mock('../survey/api/client', () => ({ api }));

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.session.mockResolvedValue(null);
  api.authProviders.mockResolvedValue({ googleClientId: null });
});
afterEach(() => { delete window.google; });

const renderApp = (path) => render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);

describe('路由：每個登入入口都有自己的網址', () => {
  it('/login 直接是登入；/register 是註冊（兩條路：我自己註冊／我有邀請碼）；/join 是輸入邀請碼', async () => {
    const a = renderApp('/login');
    expect(await screen.findByRole('tab', { name: '登入' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: '登入帳號' })).toBeInTheDocument();
    a.unmount();
    const b = renderApp('/register');
    expect(await screen.findByRole('tab', { name: '註冊' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('radio', { name: '我自己註冊' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('button', { name: '建立帳號並開始' })).toBeInTheDocument();
    b.unmount();
    renderApp('/join');
    expect(await screen.findByRole('radio', { name: '我有邀請碼' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('form', { name: '輸入邀請碼' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '建立帳號並開始' })).toBeNull();
  });

  it('切換分頁用網址（replace，返回鍵不會卡在上一個分頁）：登入 ⇄ 註冊 ⇄ 邀請碼', async () => {
    renderApp('/login');
    fireEvent.click(await screen.findByRole('tab', { name: '註冊' }));
    expect(await screen.findByRole('radio', { name: '我自己註冊' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: '我有邀請碼' }));
    expect(await screen.findByRole('form', { name: '輸入邀請碼' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '登入' }));
    expect(await screen.findByRole('button', { name: '登入帳號' })).toBeInTheDocument();
  });

  it('/join/:代碼：10 碼是個人邀請碼、8 碼是班級報到碼；各自顯示「你正在加入…」並查對應的資訊', async () => {
    api.publicInviteInfo.mockResolvedValue({ groupName: 'AI 實戰班', companyName: '榕耀', coachName: '王教練', assessmentName: 'AI 職能評測', email: 'ming@x.co', name: '小明', expiresAt: '2099-01-01T00:00:00Z', accountExists: false });
    const a = renderApp('/join/abcd-234567');
    expect(await screen.findByText(/王教練邀請你加入班級/)).toBeInTheDocument();
    expect(api.publicInviteInfo).toHaveBeenCalledWith('ABCD234567');
    expect(screen.getByDisplayValue('ming@x.co')).toHaveAttribute('readonly');
    a.unmount();
    api.publicJoinInfo.mockResolvedValue({ groupName: '週三班', companyName: '', assessmentId: 'disc', assessmentName: 'DISC', phase: 'in_progress', emailDomains: [], full: false });
    renderApp('/join/ABCD2345');
    expect(await screen.findByText('你正在加入班級')).toBeInTheDocument();
    expect(screen.getByText(/週三班/)).toBeInTheDocument();
    expect(api.publicJoinInfo).toHaveBeenCalledWith('ABCD2345');
  });

  it('舊連結 ?invite=、?join= 照常有效', async () => {
    api.publicInviteInfo.mockRejectedValue(Object.assign(new Error('邀請無效'), { code: 'INVITE_NOT_FOUND' }));
    window.history.pushState({}, '', '/?invite=ABCD234567'); // 舊連結的代碼從 window.location 讀
    renderApp('/');
    expect(await screen.findByText('這個邀請無法使用')).toBeInTheDocument();
    expect(api.publicInviteInfo).toHaveBeenCalledWith('ABCD234567');
    window.history.pushState({}, '', '/');
  });

  it('已登入的人開到 /login 會回到系統，不停在登入頁', async () => {
    api.session.mockResolvedValue({ id: 'u1', name: '甲', email: 'a@b.co', role: 'admin', consent: { version: '9999' } });
    renderApp('/login');
    await waitFor(() => expect(screen.queryByRole('tab', { name: '登入' })).toBeNull());
  });
});

const wrap = (ui, { toast = vi.fn(), auth = {} } = {}) => render(
  <ToastContext.Provider value={toast}>
    <AuthContext.Provider value={{ user: null, login: vi.fn(), register: vi.fn(), loginWithGoogle: vi.fn(), ...auth }}>{ui}</AuthContext.Provider>
  </ToastContext.Provider>,
);

describe('文案：只顯示對應目前情境的一句說法', () => {
  it('沒有矛盾的「第一次使用請先註冊」；Email 登入只有忘記密碼的提示；Email 註冊沒有多餘的灰框', async () => {
    const { unmount } = wrap(<LoginPage />);
    const hint = await screen.findByTestId('mode-hint');
    expect(hint).toHaveTextContent('忘記密碼？');
    expect(document.body.textContent).not.toContain('第一次使用請先');
    expect(document.body.textContent).not.toContain('請聯絡你的教練或管理員協助重設');
    unmount();
    wrap(<LoginPage route="register" />);
    fireEvent.click(await screen.findByRole('tab', { name: '註冊' }));
    expect(screen.queryByTestId('mode-hint')).toBeNull();
  });

  it('有 Google 時第一句只講 Google（第一次會補資料並同意）；點「改用 Email」後換成 Email 的說明', async () => {
    window.google = { accounts: { id: { initialize: vi.fn(), renderButton: vi.fn() } } };
    api.authProviders.mockResolvedValue({ googleClientId: 'cid' });
    wrap(<LoginPage />);
    expect(await screen.findByTestId('mode-hint')).toHaveTextContent('第一次用 Google 登入，會先請你補充公司與職稱並同意條款');
    fireEvent.click(screen.getByRole('button', { name: /改用 Email 登入或註冊/ }));
    expect(screen.getByTestId('mode-hint')).toHaveTextContent('忘記密碼？');
  });

  it('底部有隱私權政策與服務條款連結和「繼續即代表你已閱讀並同意」', async () => {
    wrap(<LoginPage />);
    expect(await screen.findByText(/繼續即代表你已閱讀並同意/)).toBeInTheDocument();
    const links = screen.getAllByRole('link', { name: '隱私權政策' });
    expect(links.length).toBeGreaterThan(0);
    expect(links[0]).toHaveAttribute('href', expect.stringContaining('privacy'));
    expect(screen.getAllByRole('link', { name: '服務條款' })[0]).toHaveAttribute('href', expect.stringContaining('terms'));
  });
});

describe('忘記密碼', () => {
  it('從登入頁進入，輸入 Email 寄重設連結；回應不透露帳號是否存在', async () => {
    api.forgotPassword.mockResolvedValue({ ok: true });
    wrap(<LoginPage />);
    fireEvent.change(await screen.findByPlaceholderText('you@example.com'), { target: { value: 'a@b.co' } });
    fireEvent.click(screen.getByRole('button', { name: '寄重設連結到我的 Email' }));
    const form = await screen.findByRole('form', { name: '忘記密碼' });
    expect(screen.getByDisplayValue('a@b.co')).toBeInTheDocument(); // 帶入剛輸入的 Email
    fireEvent.submit(form);
    expect(await screen.findByRole('status')).toHaveTextContent('如果這個 Email 有註冊');
    expect(api.forgotPassword).toHaveBeenCalledWith('a@b.co');
  });

  it('沒有設定寄信（503）時顯示原因與聯絡信箱 info@rong-rise.com；/forgot-password 有自己的網址', async () => {
    api.forgotPassword.mockRejectedValue(new Error('系統目前無法寄信，請寫信到 info@rong-rise.com 請我們協助重設。'));
    renderApp('/forgot-password');
    fireEvent.change(await screen.findByPlaceholderText('you@example.com'), { target: { value: 'a@b.co' } });
    fireEvent.click(screen.getByRole('button', { name: '寄送重設連結' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('info@rong-rise.com');
    fireEvent.click(screen.getByRole('button', { name: '回到登入' }));
    expect(await screen.findByRole('button', { name: '登入帳號' })).toBeInTheDocument();
  });
});

describe('Google：此 Email 已用密碼註冊', () => {
  it('顯示明確指引、切到 Email 登入並帶入 Email，提供「忘記密碼」；已驗證自動連結時提示一聲', async () => {
    let callback;
    window.google = { accounts: { id: { initialize: (o) => { callback = o.callback; }, renderButton: vi.fn() } } };
    api.authProviders.mockResolvedValue({ googleClientId: 'cid' });
    const err = Object.assign(new Error('這個 Email 已經用密碼註冊過了。請先用 Email 和密碼登入（忘記密碼可以寄重設連結），登入後到「個人設定」按「連結 Google 帳號」。'), { code: 'LINK_REQUIRES_VERIFIED_EMAIL', email: 'boss@gmail.com' });
    const loginWithGoogle = vi.fn().mockRejectedValueOnce(err).mockResolvedValueOnce({ linkedExisting: true });
    const toast = vi.fn();
    wrap(<LoginPage />, { toast, auth: { loginWithGoogle } });
    await waitFor(() => expect(window.google.accounts.id.renderButton).toHaveBeenCalled());
    callback({ credential: 'tok' });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('先用 Email 和密碼登入');
    expect(screen.getByDisplayValue('boss@gmail.com')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '登入帳號' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /忘記密碼？寄重設連結到這個 Email/ })).toBeInTheDocument();
    callback({ credential: 'tok2' });
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining('連結到你原本的帳號'), 'success'));
  });

  it('帶著邀請碼用 Google 註冊：邀請碼一起送給伺服器', async () => {
    let callback;
    window.google = { accounts: { id: { initialize: (o) => { callback = o.callback; }, renderButton: vi.fn() } } };
    api.authProviders.mockResolvedValue({ googleClientId: 'cid' });
    const loginWithGoogle = vi.fn().mockResolvedValue({ joinedGroup: { id: 'g1', assessmentId: 'disc' } });
    const onInviteResult = vi.fn();
    const info = { groupName: 'AI 實戰班', companyName: '', coachName: '王教練', assessmentName: 'AI', email: 'ming@x.co', name: '小明', expiresAt: '2099-01-01T00:00:00Z', accountExists: false };
    wrap(<LoginPage inviteCode="ABCD234567" inviteInfo={info} onInviteResult={onInviteResult} />, { auth: { loginWithGoogle } });
    await waitFor(() => expect(window.google.accounts.id.renderButton).toHaveBeenCalled());
    callback({ credential: 'tok' });
    await waitFor(() => expect(loginWithGoogle).toHaveBeenCalledWith({ credential: 'tok', inviteCode: 'ABCD234567' }));
    await waitFor(() => expect(onInviteResult).toHaveBeenCalledWith({ joinedGroup: { id: 'g1', assessmentId: 'disc' }, inviteError: null }));
  });
});
