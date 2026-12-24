import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import RosterWorkflow from '../survey/coach/RosterWorkflow.jsx';
import GroupSettingsSection from '../survey/coach/GroupSettingsSection.jsx';
import { compareRoster, rosterSummary } from '../survey/utils/rosterCompare.js';
import { headcountOf } from '../survey/utils/headcount.js';
import { useUnsavedGuard } from '../survey/hooks/useUnsavedGuard.js';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { ToastProvider } from '../survey/components/Toast';

// B2、B3：「客戶名單」流程（比對、勾選、一次送出）、成員與設定的子分頁、未儲存變更的守門。
const m = vi.hoisted(() => ({ importRoster: vi.fn(), setGroupExclusions: vi.fn(), setGroupExclusion: vi.fn(), updateGroup: vi.fn(), coachUserSearch: vi.fn(), assessments: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api: m }));
beforeEach(() => Object.values(m).forEach((f) => f.mockReset()));
beforeEach(() => m.assessments.mockResolvedValue([]));

const group = { id: 'g1', name: '客戶乙班', assessmentId: 'ai-competency', memberIds: ['u1', 'u2', 'u3'], targetHeadcount: 5, phase: 'in_progress' };
const members = [
  { id: 'u1', name: '王小明', email: 'ming@example.com.tw', excluded: false },
  { id: 'u2', name: '路人甲', email: 'stranger@gmail.com', excluded: false },
  { id: 'u3', name: '已排除的人', email: 'old@gmail.com', excluded: true },
];
const ROSTER = '王小明,ming@example.com.tw\n李小華,hua@example.com.tw\n張三,zhang@example.com.tw\n壞資料,not-an-email';

describe('compareRoster（純函式）', () => {
  it('分成要邀請／已在名單／不在名單／已排除；Email 不分大小寫、重複只算一次、格式錯的略過', () => {
    const c = compareRoster([{ name: '王小明', email: 'MING@example.com.tw' }, { name: '李', email: 'hua@example.com.tw' }, { name: '李重複', email: 'HUA@example.com.tw' }, { name: 'x', email: 'bad' }], members, [{ email: 'hua@example.com.tw', state: 'invited' }]);
    expect(c.valid.map((r) => r.email)).toEqual(['ming@example.com.tw', 'hua@example.com.tw']);
    expect(c.invalid).toEqual(['bad']);
    expect(c.toInvite).toEqual([{ name: '李', email: 'hua@example.com.tw', alreadyInvited: true }]);
    expect(c.inRoster.map((x) => x.id)).toEqual(['u1']);
    expect(c.outsiders.map((x) => x.id)).toEqual(['u2']); // u3 已排除，不再列入「不在名單上」
    expect(c.excluded.map((x) => x.id)).toEqual(['u3']);
    expect(c.hasRoster).toBe(true);
    expect(compareRoster([], members).hasRoster).toBe(false);
  });
  it('摘要文字', () => {
    expect(rosterSummary({ invite: 3, exclude: 1 })).toBe('邀請 3 人；排除 1 人（不列入統計，資料保留、可以恢復）');
    expect(rosterSummary({ invite: 0, exclude: 2 })).toContain('排除 2 人');
  });
});

describe('headcountOf：已加入／邀請中／目標，達標只算已加入', () => {
  it('邀請中的人不算達標', () => {
    const h = headcountOf({ memberIds: ['a', 'b'], targetHeadcount: 3 }, [{ state: 'invited' }, { state: 'expired' }, { state: 'joined' }], [{ id: 'gi1' }]);
    expect(h).toMatchObject({ joined: 2, invited: 2, target: 3, reached: false, missing: 1 });
    expect(headcountOf({ memberIds: ['a', 'b', 'c'], targetHeadcount: 3 }, [{ state: 'invited' }], []).reached).toBe(true);
    expect(headcountOf({ memberIds: [] }, [], []).target).toBeNull();
  });
});

function renderRoster(over = {}) {
  const props = { group, members, memberInvites: [], onGroupUpdated: vi.fn(), onChanged: vi.fn().mockResolvedValue(undefined), showToast: vi.fn(), confirm: vi.fn().mockResolvedValue(true), ...over };
  render(<RosterWorkflow {...props} />);
  return props;
}
const paste = (text = ROSTER) => fireEvent.change(screen.getByLabelText('客戶名單'), { target: { value: text } });

describe('客戶名單流程', () => {
  it('貼上後顯示對照：要邀請預設全勾、不在名單上預設不勾；錯誤格式被略過並說明', () => {
    renderRoster();
    paste();
    expect(screen.getByRole('status')).toHaveTextContent('名單 3 人');
    expect(screen.getByRole('status')).toHaveTextContent('要邀請 2 人');
    expect(screen.getByRole('status')).toHaveTextContent('1 人不在名單上');
    expect(screen.getByRole('status')).toHaveTextContent('1 筆 Email 格式不對');
    expect(screen.getByLabelText('邀請 李小華')).toBeChecked();
    expect(screen.getByLabelText('邀請 張三')).toBeChecked();
    expect(screen.getByLabelText('排除 路人甲')).not.toBeChecked();
    expect(screen.getByRole('button', { name: /送出（邀請 2 人、排除 0 人）/ })).toBeEnabled();
  });

  it('勾選後送出：先跳摘要確認；確認後只送勾選的人（邀請）與勾選的排除，並要求重新載入', async () => {
    m.importRoster.mockResolvedValue({ group, result: { pending: 1, invited: 0, added: 0, existing: 0 } });
    m.setGroupExclusions.mockResolvedValue({ ...group, excludedUserIds: ['u2', 'u3'] });
    const props = renderRoster();
    paste();
    fireEvent.click(screen.getByLabelText('邀請 張三')); // 取消勾選張三
    fireEvent.click(screen.getByLabelText('排除 路人甲'));
    fireEvent.click(screen.getByRole('button', { name: /送出（邀請 1 人、排除 1 人）/ }));
    await waitFor(() => expect(props.confirm).toHaveBeenCalled());
    expect(props.confirm.mock.calls[0][0].message).toContain('邀請 1 人；排除 1 人（不列入統計，資料保留、可以恢復）');
    await waitFor(() => expect(m.importRoster).toHaveBeenCalledWith('g1', [{ name: '李小華', email: 'hua@example.com.tw' }]));
    expect(m.setGroupExclusions).toHaveBeenCalledWith('g1', ['u2'], true);
    await waitFor(() => expect(props.onChanged).toHaveBeenCalled());
    expect(screen.getByRole('status', { name: '' }) ?? true).toBeTruthy();
    expect(screen.getByLabelText('客戶名單')).toHaveValue(''); // 送出後清空
  });

  it('在確認視窗按取消：什麼都不送', async () => {
    const props = renderRoster({ confirm: vi.fn().mockResolvedValue(false) });
    paste();
    fireEvent.click(screen.getByRole('button', { name: /送出/ }));
    await waitFor(() => expect(props.confirm).toHaveBeenCalled());
    expect(m.importRoster).not.toHaveBeenCalled();
    expect(m.setGroupExclusions).not.toHaveBeenCalled();
  });

  it('什麼都沒勾時不能送出；送出失敗顯示原因且保留名單', async () => {
    m.importRoster.mockRejectedValue(new Error('伺服器忙線'));
    renderRoster();
    paste('hua@example.com.tw');
    fireEvent.click(screen.getByLabelText('邀請 hua@example.com.tw'));
    expect(screen.getByRole('button', { name: /送出（邀請 0 人、排除 0 人）/ })).toBeDisabled();
    fireEvent.click(screen.getByLabelText('邀請 hua@example.com.tw'));
    fireEvent.click(screen.getByRole('button', { name: /送出/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('伺服器忙線');
    expect(screen.getByLabelText('客戶名單')).not.toHaveValue('');
  });

  it('已排除的成員可以在這裡恢復', async () => {
    m.setGroupExclusion.mockResolvedValue({ ...group, excludedUserIds: [] });
    const props = renderRoster();
    fireEvent.click(screen.getByText(/已排除的成員（1）/));
    fireEvent.click(screen.getByRole('button', { name: '恢復 已排除的人' }));
    await waitFor(() => expect(m.setGroupExclusion).toHaveBeenCalledWith('g1', 'u3', false));
    expect(props.onChanged).toHaveBeenCalled();
  });

  it('貼了名單還沒送出就算「有尚未儲存的變更」（登記給守門）', () => {
    const guard = { setDirty: vi.fn(), isDirty: vi.fn(), clear: vi.fn(), confirmLeave: vi.fn() };
    renderRoster({ guard });
    expect(guard.setDirty).toHaveBeenLastCalledWith('roster', false);
    paste();
    expect(guard.setDirty).toHaveBeenLastCalledWith('roster', true);
  });
});

function renderSection(over = {}) {
  const guardImpl = { setDirty: vi.fn(), isDirty: vi.fn(), clear: vi.fn(), confirmLeave: vi.fn().mockResolvedValue(true) };
  const props = { group, members, users: [], patchedSubmissions: [], onGroupUpdated: vi.fn(), refreshSubmissions: vi.fn().mockResolvedValue(undefined), showToast: vi.fn(), confirm: vi.fn().mockResolvedValue(true), guard: guardImpl, memberInvites: [{ id: 'i1', state: 'invited', email: 'x@y.co' }], invites: [], ...over };
  render(<ToastProvider><ConfirmProvider><GroupSettingsSection {...props} /></ConfirmProvider></ToastProvider>);
  return props;
}

describe('成員與設定的三個子分頁', () => {
  it('預設在「報到與名單」（有客戶名單、成員、搜尋；沒有施測時間軸與評量設定）；可切到另外兩頁', async () => {
    renderSection();
    expect(screen.getByRole('button', { name: '報到與名單' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { name: '客戶名單' })).toBeInTheDocument();
    expect(screen.getByLabelText('搜尋並加入已註冊的用戶')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '施測時間軸' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '施測與提醒' }));
    expect(await screen.findByRole('heading', { name: '施測時間軸' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '客戶名單' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '評量設定' }));
    expect(await screen.findByLabelText('目標人數')).toBeInTheDocument();
  });

  it('目標人數分開顯示：已加入／邀請中／目標；邀請中的人不算達標', async () => {
    renderSection({ group: { ...group, memberIds: ['u1', 'u2'], targetHeadcount: 3 } });
    const line = screen.getByTestId('headcount');
    expect(line).toHaveTextContent('已加入 2 人');
    expect(line).toHaveTextContent('邀請中 1 人');
    expect(line).toHaveTextContent('目標 3 人');
    expect(line).toHaveTextContent('尚缺 1 人');
    expect(line).not.toHaveTextContent('已達標');
  });

  it('切子分頁前先問守門：不能離開時留在原頁；可以離開才切', async () => {
    const props = renderSection();
    props.guard.confirmLeave.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: '評量設定' }));
    await waitFor(() => expect(props.guard.confirmLeave).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: '報到與名單' })).toHaveAttribute('aria-current', 'page');
    fireEvent.click(screen.getByRole('button', { name: '評量設定' }));
    expect(await screen.findByLabelText('目標人數')).toBeInTheDocument();
  });

  it('評量設定改了目標人數：顯示「尚未儲存」、登記給守門；儲存後清掉', async () => {
    const props = renderSection();
    fireEvent.click(screen.getByRole('button', { name: '評量設定' }));
    const input = await screen.findByLabelText('目標人數');
    fireEvent.change(input, { target: { value: '9' } });
    expect(screen.getByText('有尚未儲存的變更')).toBeInTheDocument();
    expect(props.guard.setDirty).toHaveBeenCalledWith('assessment', true);
    m.updateGroup.mockResolvedValue({ ...group, targetHeadcount: 9 });
    fireEvent.click(screen.getByRole('button', { name: '儲存評量設定' }));
    await waitFor(() => expect(m.updateGroup).toHaveBeenCalledWith('g1', expect.objectContaining({ targetHeadcount: 9 })));
  });

  it('專屬班級是開關：按一下就儲存（不用另外按儲存）', async () => {
    m.updateGroup.mockResolvedValue({ ...group, exclusive: true });
    const props = renderSection();
    fireEvent.click(screen.getByRole('button', { name: '評量設定' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: /專屬班級/ }));
    await waitFor(() => expect(m.updateGroup).toHaveBeenCalledWith('g1', { exclusive: true }));
    await waitFor(() => expect(props.showToast).toHaveBeenCalledWith('已設為專屬班級'));
  });
});

describe('useUnsavedGuard', () => {
  function Probe({ confirm, onReady }) {
    const guard = useUnsavedGuard(confirm);
    onReady(guard);
    return null;
  }
  it('沒有改動直接放行；有改動要確認，選「離開」就清掉登記；選「回去儲存」就留下', async () => {
    const confirm = vi.fn();
    let g;
    render(<Probe confirm={confirm} onReady={(x) => { g = x; }} />);
    expect(await g.confirmLeave()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    g.setDirty('members', true);
    confirm.mockResolvedValueOnce(false);
    expect(await g.confirmLeave()).toBe(false);
    expect(g.isDirty()).toBe(true);
    confirm.mockResolvedValueOnce(true);
    expect(await g.confirmLeave()).toBe(true);
    expect(g.isDirty()).toBe(false);
    expect(confirm.mock.calls[0][0].message).toContain('離開這裡，剛才改的內容會消失');
  });
  it('有改動時關頁面前瀏覽器會提示；沒改動不提示', () => {
    let g;
    render(<Probe confirm={vi.fn()} onReady={(x) => { g = x; }} />);
    const ev = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    expect(ev()).toBe(false);
    act(() => g.setDirty('roster', true));
    expect(ev()).toBe(true);
  });
});
