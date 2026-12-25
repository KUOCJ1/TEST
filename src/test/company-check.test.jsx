import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

// 專用入口 /company-check：同意要先勾、Google 一鍵、Email 連結、點連結登入；入口帳號只看得到企業 AI 成熟度評測。
const api = {
  authProviders: vi.fn(() => Promise.resolve({ googleClientId: 'cid.apps.googleusercontent.com' })),
  requestEntryLink: vi.fn(() => Promise.resolve({ ok: true })),
};
const auth = {
  loginWithGoogle: vi.fn(() => Promise.resolve({ user: {} })),
  loginWithEntryLink: vi.fn(() => Promise.resolve({ user: {}, created: true })),
};
vi.mock('../survey/api/client', () => ({ api }));
vi.mock('../survey/account/MyDataCard', () => ({ default: () => <div>我的資料卡</div> }));
vi.mock('../survey/auth/useAuth', () => ({ useAuth: () => auth }));
// Google 的按鈕是外部腳本：換成一顆會交出 credential 的按鈕。
vi.mock('../survey/auth/GoogleSignInButton', () => ({
  default: ({ onCredential }) => <button type="button" onClick={() => onCredential('google-cred')}>用 Google 繼續</button>,
}));
const { default: CompanyCheckPage } = await import('../survey/marketing/CompanyCheckPage.jsx');
const { default: EntryShell } = await import('../survey/companyMaturity/EntryShell.jsx');

const mount = () => render(<MemoryRouter><CompanyCheckPage /></MemoryRouter>);
const agree = () => fireEvent.click(screen.getByRole('checkbox', { name: /隱私權政策/ }));
const typeEmail = (v = 'boss@company.com') => fireEvent.change(screen.getByLabelText(/用 Email 開始/), { target: { value: v } });

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, '', '/company-check');
  api.requestEntryLink.mockImplementation(() => Promise.resolve({ ok: true }));
  auth.loginWithGoogle.mockImplementation(() => Promise.resolve({ user: {} }));
  auth.loginWithEntryLink.mockImplementation(() => Promise.resolve({ user: {}, created: true }));
});

describe('/company-check 入口頁', () => {
  it('說清楚是什麼、多久、拿到什麼；同意框預設沒勾；有 Google 與 Email 兩條路', async () => {
    mount();
    expect(screen.getByRole('heading', { name: '企業 AI 成熟度評測', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('約 9 分鐘')).toBeInTheDocument();
    expect(screen.getByText(/預約諮詢前的深度版/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /5 分鐘快篩/ })).toHaveAttribute('href', '/ai-check');
    expect(screen.getByRole('checkbox', { name: /隱私權政策/ })).not.toBeChecked();
    expect(await screen.findByRole('button', { name: '用 Google 繼續' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '寄登入連結給我' })).toBeInTheDocument();
    // 陌生用戶不用先想密碼、不用先填公司職稱：頁面上沒有這些欄位。
    expect(document.querySelector('input[type=password]')).toBeNull();
    expect(screen.queryByLabelText(/公司／組織/)).toBeNull();
  });

  it('沒勾同意就按「寄登入連結」：不送出、提醒先勾選', async () => {
    mount();
    typeEmail();
    fireEvent.click(screen.getByRole('button', { name: '寄登入連結給我' }));
    expect(await screen.findByText(/請先勾選上面的同意/)).toBeInTheDocument();
    expect(api.requestEntryLink).not.toHaveBeenCalled();
  });

  it('勾同意＋Email：寄出連結（帶入口代號與同意），畫面改成「已寄出」並提醒看垃圾信件匣', async () => {
    mount();
    agree(); typeEmail(' boss@company.com ');
    fireEvent.click(screen.getByRole('button', { name: '寄登入連結給我' }));
    expect(await screen.findByText('登入連結已寄出')).toBeInTheDocument();
    expect(api.requestEntryLink).toHaveBeenCalledWith({ email: 'boss@company.com', entry: 'company-check', acceptPolicy: true });
    expect(screen.getByText(/垃圾信件匣/)).toBeInTheDocument();
  });

  it('寄信失敗（例如沒設定寄信、剛寄過）：顯示伺服器的說明，仍留在表單', async () => {
    api.requestEntryLink.mockImplementation(() => Promise.reject(Object.assign(new Error('剛寄過了，請查看信箱。'), { code: 'ENTRY_LINK_COOLDOWN' })));
    mount();
    agree(); typeEmail();
    fireEvent.click(screen.getByRole('button', { name: '寄登入連結給我' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('剛寄過了');
    expect(screen.getByRole('button', { name: '寄登入連結給我' })).toBeInTheDocument();
  });

  it('Google：已勾同意 → 一次就帶 acceptPolicy 與入口代號；沒勾同意 → 不帶，伺服器回要同意時提醒先勾', async () => {
    mount();
    const g = await screen.findByRole('button', { name: '用 Google 繼續' });
    auth.loginWithGoogle.mockImplementationOnce(() => Promise.resolve({ signupRequired: true, email: 'x@y.co' }));
    fireEvent.click(g);
    await waitFor(() => expect(auth.loginWithGoogle).toHaveBeenCalledWith({ credential: 'google-cred', entry: 'company-check' }));
    expect(await screen.findByText(/請先勾選上面的同意/)).toBeInTheDocument();
    agree();
    fireEvent.click(g);
    await waitFor(() => expect(auth.loginWithGoogle).toHaveBeenLastCalledWith({ credential: 'google-cred', entry: 'company-check', acceptPolicy: true }));
  });

  it('沒設定 Google（沒有 Client ID）：只顯示 Email 這條路', async () => {
    api.authProviders.mockImplementationOnce(() => Promise.resolve({}));
    mount();
    await waitFor(() => expect(api.authProviders).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: '用 Google 繼續' })).toBeNull();
    expect(screen.getByRole('button', { name: '寄登入連結給我' })).toBeInTheDocument();
  });

  it('點信裡的連結（?link=）：驗證並登入；連結失效就說明並讓人重寄', async () => {
    window.history.replaceState({}, '', '/company-check?link=abc123');
    mount();
    expect(screen.getByRole('status')).toHaveTextContent('正在確認連結');
    await waitFor(() => expect(auth.loginWithEntryLink).toHaveBeenCalledWith('abc123'));
  });

  it('連結失效：顯示原因，表單還在可以重寄', async () => {
    auth.loginWithEntryLink.mockImplementation(() => Promise.reject(new Error('這個連結已經失效或用過了，請回到頁面重新寄一封。')));
    window.history.replaceState({}, '', '/company-check?link=old');
    mount();
    expect(await screen.findByText(/這個連結已經失效或用過了/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '寄登入連結給我' })).toBeInTheDocument();
  });
});

describe('入口帳號的介面（EntryShell）', () => {
  const shell = (path, onLogout = vi.fn()) => render(
    <MemoryRouter initialEntries={[path]}>
      <EntryShell userName="王老闆" onLogout={onLogout}><div>企業評測內容</div></EntryShell>
      <Routes><Route path="*" element={null} /></Routes>
    </MemoryRouter>,
  );

  it('只顯示企業評測；沒有側邊導覽與其他分頁，其他網址都導回企業評測；可以登出', () => {
    const onLogout = vi.fn();
    shell('/company-maturity', onLogout);
    expect(screen.getByText('企業評測內容')).toBeInTheDocument();
    for (const name of ['我的評量', '我的分析', '360° 評測', '我的學習', '教練後台', '管理後台']) expect(screen.queryByText(name)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '登出' }));
    expect(onLogout).toHaveBeenCalled();
  });

  it('有「我的資料」入口（下載、刪除帳號），可以回到評測', () => {
    render(
      <MemoryRouter initialEntries={['/company-maturity']}>
        <EntryShell userName="王老闆" onLogout={() => {}}><div>企業評測內容</div></EntryShell>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('link', { name: '我的資料' }));
    expect(screen.getByText('我的資料卡')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: '回到評測' }));
    expect(screen.getByText('企業評測內容')).toBeInTheDocument();
  });

  it('打開 /analysis、/coach、/admin、/home 一律回到企業評測', () => {
    for (const path of ['/home', '/settings', '/analysis', '/360', '/learning', '/coach', '/admin', '/survey/ai-competency']) {
      const { unmount } = shell(path);
      expect(screen.getByText('企業評測內容')).toBeInTheDocument();
      unmount();
    }
  });
});
