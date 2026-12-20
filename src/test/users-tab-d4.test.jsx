import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import UsersTab from '../survey/admin/UsersTab.jsx';
import { useConfirm } from '../survey/components/useConfirm';
import { AuthContext } from '../survey/auth/useAuth';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { ToastProvider } from '../survey/components/Toast';

// D4：用戶管理多了最近使用日／班級數／兩步驟驗證、依班級與測試資料篩選；設為管理者要輸入對方 Email。
const m = vi.hoisted(() => ({ setUserRole: vi.fn(), setUserDisabled: vi.fn(), adminMarkTestUser: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api: m }));
beforeEach(() => { Object.values(m).forEach((f) => f.mockReset()); });

const U = (id, name, over = {}) => ({ id, name, email: `${id}@x.co`, role: 'user', lastActiveDay: null, groupIds: [], twoFactorEnabled: false, ...over });
const groups = [{ id: 'g1', name: '甲班' }, { id: 'g2', name: '乙班' }];
const mount = (users, props = {}) => {
  const onUserChanged = vi.fn();
  render(
    <AuthContext.Provider value={{ user: { id: 'me', role: 'admin' } }}>
      <ToastProvider><ConfirmProvider><UsersTab users={users} groups={groups} onUserChanged={onUserChanged} {...props} /></ConfirmProvider></ToastProvider>
    </AuthContext.Provider>,
  );
  return onUserChanged;
};

describe('用戶管理：每列的最近使用日、班級數、兩步驟驗證', () => {
  it('顯示最近使用日（只有日期）、所屬班級數、兩步驟驗證狀態；沒用過寫「還沒有」', () => {
    mount([U('a', '小明', { lastActiveDay: '2027-01-09', groupIds: ['g1', 'g2'], twoFactorEnabled: true }), U('b', '小華')]);
    const metas = screen.getAllByTestId('user-meta').map((e) => e.textContent);
    expect(metas[0]).toContain('最近使用：2027/01/09');
    expect(metas[0]).toContain('2 個班級');
    expect(metas[0]).toContain('兩步驟驗證：已啟用');
    expect(metas[1]).toContain('最近使用：還沒有');
    expect(metas[1]).toContain('0 個班級');
    expect(metas[1]).toContain('兩步驟驗證：未啟用');
  });
});

describe('用戶管理：篩選', () => {
  const users = [U('a', '小明', { groupIds: ['g1'] }), U('b', '小華', { groupIds: ['g1', 'g2'] }), U('c', '小美', { groupIds: [] }), U('t', '測試帳號', { isTest: true })];
  const names = () => screen.getAllByTestId('user-meta').map((e) => e.closest('li').textContent);

  it('依班級篩選：只留那個班的成員；選回「全部」恢復', () => {
    mount(users);
    fireEvent.change(screen.getByLabelText('依班級篩選'), { target: { value: 'g2' } });
    expect(names()).toHaveLength(1);
    expect(names()[0]).toContain('小華');
    fireEvent.change(screen.getByLabelText('依班級篩選'), { target: { value: 'g1' } });
    expect(names()).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('依班級篩選'), { target: { value: '' } });
    expect(names()).toHaveLength(4);
  });

  it('沒有班級資料就不顯示班級篩選', () => {
    render(<AuthContext.Provider value={{ user: { id: 'me', role: 'admin' } }}><ToastProvider><ConfirmProvider><UsersTab users={users} groups={[]} onUserChanged={() => {}} /></ConfirmProvider></ToastProvider></AuthContext.Provider>);
    expect(screen.queryByLabelText('依班級篩選')).toBeNull();
  });

  it('測試資料：有測試帳號時才出現「測試資料」篩選，可以只看測試帳號；角色篩選照舊', () => {
    mount(users);
    fireEvent.click(screen.getByRole('button', { name: /測試資料（1）/ }));
    expect(names()).toHaveLength(1);
    expect(names()[0]).toContain('測試帳號');
    fireEvent.click(screen.getByRole('button', { name: /一般用戶/ }));
    expect(names().length).toBeGreaterThanOrEqual(3);
  });

  it('沒有測試帳號（預設隱藏時）就沒有這個篩選鈕', () => {
    mount([U('a', '小明')]);
    expect(screen.queryByRole('button', { name: /測試資料（/ })).toBeNull();
  });
});

describe('設為管理者：要輸入對方的 Email 才能送出', () => {
  const target = U('boss', '王老闆', { email: 'Boss@Acme.com' });
  const openDialog = async () => {
    const onChanged = mount([target]);
    fireEvent.change(screen.getByLabelText('變更 王老闆 的角色'), { target: { value: 'admin' } });
    const dlg = await screen.findByRole('alertdialog');
    return { dlg, onChanged };
  };

  it('確認按鈕一開始不能按；輸入錯的 Email 仍不能按；輸入正確（不分大小寫、前後空白不計）才能按', async () => {
    const { dlg } = await openDialog();
    const ok = within(dlg).getByRole('button', { name: '確定變更' });
    expect(within(dlg).getByLabelText(/請輸入對方的 Email（Boss@Acme.com）/)).toBeInTheDocument();
    expect(ok).toBeDisabled();
    fireEvent.change(within(dlg).getByLabelText(/請輸入對方的 Email/), { target: { value: 'someone@else.com' } });
    expect(ok).toBeDisabled();
    fireEvent.change(within(dlg).getByLabelText(/請輸入對方的 Email/), { target: { value: '  boss@acme.com ' } });
    expect(ok).toBeEnabled();
  });

  it('輸入正確後送出才呼叫 API；取消就不呼叫', async () => {
    m.setUserRole.mockResolvedValue({ id: 'boss', name: '王老闆', role: 'admin' });
    const { dlg, onChanged } = await openDialog();
    fireEvent.click(within(dlg).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(m.setUserRole).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('變更 王老闆 的角色'), { target: { value: 'admin' } });
    const d2 = await screen.findByRole('alertdialog');
    fireEvent.change(within(d2).getByLabelText(/請輸入對方的 Email/), { target: { value: 'boss@acme.com' } });
    fireEvent.click(within(d2).getByRole('button', { name: '確定變更' }));
    await waitFor(() => expect(m.setUserRole).toHaveBeenCalledWith('boss', 'admin'));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('改成教練（不是管理者）不需要輸入 Email，照舊一鍵確認', async () => {
    m.setUserRole.mockResolvedValue({ id: 'boss', role: 'coach' });
    mount([target]);
    fireEvent.change(screen.getByLabelText('變更 王老闆 的角色'), { target: { value: 'coach' } });
    const dlg = await screen.findByRole('alertdialog');
    expect(within(dlg).queryByLabelText(/請輸入對方的 Email/)).toBeNull();
    expect(within(dlg).getByRole('button', { name: '確定變更' })).toBeEnabled();
  });

  it('按 Enter 也要輸入正確才送出', async () => {
    const { dlg } = await openDialog();
    const input = within(dlg).getByLabelText(/請輸入對方的 Email/);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'boss@acme.com' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });
});

describe('ConfirmDialog 的 requireText 不影響其他呼叫端', () => {
  function Probe({ opts, onResult }) {
    const confirm = useConfirm();
    return <button type="button" onClick={async () => onResult(await confirm(opts))}>開</button>;
  }
  it('沒傳 requireText：沒有輸入框、確認鈕可以直接按；傳了則每次開啟都重新清空輸入', async () => {
    const onResult = vi.fn();
    const { rerender } = render(<ConfirmProvider><Probe opts={{ message: '確定？' }} onResult={onResult} /></ConfirmProvider>);
    fireEvent.click(screen.getByText('開'));
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: '確定' }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(true));
    rerender(<ConfirmProvider><Probe opts={{ message: '很危險', requireText: { value: 'ok@x.co', label: '輸入 Email' } }} onResult={onResult} /></ConfirmProvider>);
    fireEvent.click(screen.getByText('開'));
    fireEvent.change(await screen.findByLabelText('輸入 Email'), { target: { value: 'ok@x.co' } });
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(onResult).toHaveBeenLastCalledWith(false));
    fireEvent.click(screen.getByText('開'));
    expect(await screen.findByLabelText('輸入 Email')).toHaveValue('');
  });
});
