import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import CoachingSessionsSection, { NotesPanel } from '../survey/coach/CoachingSessionsSection.jsx';
import { carryOverFocus } from '../survey/utils/sessionCarryOver.js';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';

// C3-2：教練筆記與下次焦點。
const m = vi.hoisted(() => ({ groupSessions: vi.fn(), updateSession: vi.fn(), createSession: vi.fn(), deleteSession: vi.fn(), replyReflection: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api: m }));
beforeEach(() => Object.values(m).forEach((f) => f.mockReset()));

const session = (over = {}) => ({
  id: 's1', groupId: 'g1', type: 'one-on-one', typeLabel: '一對一教練', title: '授權與交辦', focus: '', coachNotes: '', nextFocus: '', notesUpdatedAt: null,
  sessionDate: '2027-01-05T04:00:00.000Z', dueAt: '2027-01-08T04:00:00.000Z', locked: false,
  participants: [{ userId: 'u1', name: '王小明', status: 'pending', reflection: null }],
  feedback: { count: 0, avg: null, insufficient: true, pendingClose: false }, ...over,
});

describe('carryOverFocus：建立下一場會談時帶入哪一段「下次焦點」', () => {
  const s = (id, type, date, uid, next) => ({ id, type, sessionDate: date, nextFocus: next, title: id, participants: [{ userId: uid }] });
  const all = [s('a', 'one-on-one', '2027-01-01', 'u1', '第一次的下次焦點'), s('b', 'one-on-one', '2027-02-01', 'u1', '最近一次的下次焦點'), s('c', 'one-on-one', '2027-03-01', 'u2', '別人的'), s('d', 'team', '2027-03-05', 'u1', '團隊的'), s('e', 'one-on-one', '2027-04-01', 'u1', '')];

  it('一對一：同一位學員、最近一場「有填」下次焦點的（沒填的不算）', () => {
    const r = carryOverFocus(all, 'one-on-one', ['u1']);
    expect(r.text).toBe('最近一次的下次焦點');
    expect(r.from.id).toBe('b');
  });
  it('一對一：換一位學員只看那位學員自己的；沒選或選了多位都不帶入', () => {
    expect(carryOverFocus(all, 'one-on-one', ['u2']).text).toBe('別人的');
    expect(carryOverFocus(all, 'one-on-one', ['u9'])).toBeNull();
    expect(carryOverFocus(all, 'one-on-one', [])).toBeNull();
    expect(carryOverFocus(all, 'one-on-one', ['u1', 'u2'])).toBeNull();
  });
  it('團隊：只看團隊會談，不被一對一的筆記混進來', () => {
    expect(carryOverFocus(all, 'team', ['u1', 'u2']).text).toBe('團隊的');
    expect(carryOverFocus(all.filter((x) => x.type !== 'team'), 'team', ['u1'])).toBeNull();
  });
  it('沒有任何會談：null', () => { expect(carryOverFocus([], 'team', ['u1'])).toBeNull(); expect(carryOverFocus(undefined, 'team', [])).toBeNull(); });
});

describe('教練筆記面板', () => {
  const setup = (over = {}, extra = {}) => {
    const onSaved = vi.fn(); const showToast = vi.fn();
    render(<NotesPanel session={session(over)} onSaved={onSaved} showToast={showToast} {...extra} />);
    return { onSaved, showToast };
  };

  it('標明「只有你與管理員看得到」；沒內容時預設收起、沒變更不能儲存', () => {
    setup();
    expect(screen.getByText('只有你與管理員看得到')).toBeInTheDocument();
    expect(screen.getByText('教練筆記與下次焦點').closest('details')).not.toHaveAttribute('open');
    expect(screen.getByRole('button', { name: '儲存筆記' })).toBeDisabled();
  });

  it('已有內容就展開，並標示「已有紀錄」', () => {
    setup({ coachNotes: '之前寫的', nextFocus: '授權' });
    expect(screen.getByText(/（已有紀錄）/).closest('details')).toHaveAttribute('open');
    expect(screen.getByLabelText('教練筆記')).toHaveValue('之前寫的');
    expect(screen.getByLabelText('下次焦點')).toHaveValue('授權');
  });

  it('輸入後出現「有尚未儲存的變更」與字數、登記給離開前的守門；儲存只送兩個筆記欄位並跳提示', async () => {
    const guard = { setDirty: vi.fn(), isDirty: vi.fn(), clear: vi.fn(), confirmLeave: vi.fn() };
    const saved = session({ coachNotes: '新筆記', nextFocus: '新焦點' });
    m.updateSession.mockResolvedValue(saved);
    const { onSaved, showToast } = setup({}, { guard });
    fireEvent.click(screen.getByText('教練筆記與下次焦點'));
    fireEvent.change(screen.getByLabelText('教練筆記'), { target: { value: '  新筆記  ' } });
    fireEvent.change(screen.getByLabelText('下次焦點'), { target: { value: '新焦點' } });
    expect(screen.getByText('有尚未儲存的變更')).toBeInTheDocument();
    expect(screen.getByText('7／4000')).toBeInTheDocument();
    expect(guard.setDirty).toHaveBeenLastCalledWith('session-notes-s1', true);
    fireEvent.click(screen.getByRole('button', { name: '儲存筆記' }));
    await waitFor(() => expect(m.updateSession).toHaveBeenCalledWith('s1', { coachNotes: '  新筆記  ', nextFocus: '新焦點' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
    expect(showToast).toHaveBeenCalledWith('已儲存教練筆記');
  });

  it('儲存失敗：顯示原因，留在原地，內容不消失', async () => {
    m.updateSession.mockRejectedValue(new Error('教練筆記最多 4000 字'));
    setup();
    fireEvent.click(screen.getByText('教練筆記與下次焦點'));
    fireEvent.change(screen.getByLabelText('教練筆記'), { target: { value: '我寫的內容' } });
    fireEvent.click(screen.getByRole('button', { name: '儲存筆記' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('最多 4000 字');
    expect(screen.getByLabelText('教練筆記')).toHaveValue('我寫的內容');
  });

  it('離開面板時撤掉「未儲存」登記，不會一直卡著提示', () => {
    const guard = { setDirty: vi.fn(), isDirty: vi.fn(), clear: vi.fn(), confirmLeave: vi.fn() };
    const { unmount } = render(<NotesPanel session={session()} onSaved={() => {}} guard={guard} />);
    fireEvent.change(screen.getByLabelText('教練筆記'), { target: { value: 'x' } });
    unmount();
    expect(guard.setDirty).toHaveBeenLastCalledWith('session-notes-s1', false);
  });
});

describe('建立下一場會談：帶入上次的下次焦點', () => {
  const previous = session({ id: 'prev', title: '上一場', sessionDate: '2027-01-05T04:00:00.000Z', nextFocus: '練習先聽完再回應' });
  const members = [{ id: 'u1', name: '王小明' }, { id: 'u2', name: '李小華' }];
  const mount = (prefill) => {
    m.groupSessions.mockResolvedValue([previous]);
    render(<ConfirmProvider><CoachingSessionsSection group={{ id: 'g1', name: '班' }} members={members} prefill={prefill} showToast={vi.fn()} /></ConfirmProvider>);
  };

  it('一對一（從成員抽屜安排）：自動帶入同一位學員上一場的下次焦點，並提醒學員看得到這一欄', async () => {
    mount({ userId: 'u1', title: '一對一：王小明' });
    const focus = await screen.findByLabelText(/本次焦點/);
    await waitFor(() => expect(focus).toHaveValue('練習先聽完再回應'));
    expect(screen.getByRole('note')).toHaveTextContent('已帶入上一場（2027/01/05「上一場」）的「下次焦點」');
    expect(screen.getByRole('note')).toHaveTextContent('學員填反思時看得到');
  });

  it('改選另一位學員：沒有他的紀錄就不帶入；選回來又帶入', async () => {
    mount({ userId: 'u1', title: '一對一' });
    const focus = await screen.findByLabelText(/本次焦點/);
    await waitFor(() => expect(focus).toHaveValue('練習先聽完再回應'));
    fireEvent.click(screen.getByRole('radio', { name: '李小華' }));
    expect(focus).toHaveValue('');
    expect(screen.queryByRole('note')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: '王小明' }));
    expect(focus).toHaveValue('練習先聽完再回應');
  });

  it('教練一動手改就以教練輸入為準（不再被帶入覆蓋）；送出的是教練改過的內容', async () => {
    m.createSession.mockResolvedValue(session({ id: 'new', participants: [{ userId: 'u1', name: '王小明', status: 'pending', reflection: null }] }));
    mount({ userId: 'u1', title: '一對一' });
    const focus = await screen.findByLabelText(/本次焦點/);
    await waitFor(() => expect(focus).toHaveValue('練習先聽完再回應'));
    fireEvent.change(focus, { target: { value: '改成別的焦點' } });
    expect(screen.queryByRole('note')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: '李小華' }));
    expect(focus).toHaveValue('改成別的焦點');
    fireEvent.click(screen.getByRole('radio', { name: '王小明' }));
    fireEvent.click(screen.getByRole('button', { name: '建立會談' }));
    await waitFor(() => expect(m.createSession).toHaveBeenCalled());
    expect(m.createSession.mock.calls[0][1].focus).toBe('改成別的焦點');
  });

  it('沒改就送出：送出的是帶入的內容；成員抽屜明確帶來的焦點優先於帶入', async () => {
    m.createSession.mockResolvedValue(session({ id: 'new' }));
    mount({ userId: 'u1', title: '一對一' });
    await waitFor(() => expect(screen.getByLabelText(/本次焦點/)).toHaveValue('練習先聽完再回應'));
    fireEvent.click(screen.getByRole('button', { name: '建立會談' }));
    await waitFor(() => expect(m.createSession).toHaveBeenCalled());
    expect(m.createSession.mock.calls[0][1].focus).toBe('練習先聽完再回應');
  });

  it('明確帶來的焦點優先', async () => {
    mount({ userId: 'u1', title: '一對一', focus: '抽屜帶來的焦點' });
    const focus = await screen.findByLabelText(/本次焦點/);
    await waitFor(() => expect(focus).toHaveValue('抽屜帶來的焦點'));
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('會談卡片裡有筆記面板（每場一個）', async () => {
    m.groupSessions.mockResolvedValue([previous]);
    render(<ConfirmProvider><CoachingSessionsSection group={{ id: 'g1', name: '班' }} members={members} showToast={vi.fn()} /></ConfirmProvider>);
    const card = (await screen.findByRole('heading', { name: '上一場' })).closest('li');
    expect(within(card).getByText(/教練筆記與下次焦點/)).toBeInTheDocument();
    expect(within(card).getByLabelText('下次焦點')).toHaveValue('練習先聽完再回應');
  });
});
