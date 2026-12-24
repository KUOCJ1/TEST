import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import CoachingSessionsSection from '../survey/coach/CoachingSessionsSection.jsx';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';

// C3-1：編輯會談的畫面。只送「有改的欄位」；有人繳反思後日期與參與者鎖定。
const m = vi.hoisted(() => ({ groupSessions: vi.fn(), updateSession: vi.fn(), createSession: vi.fn(), deleteSession: vi.fn(), replyReflection: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api: m }));
beforeEach(() => Object.values(m).forEach((f) => f.mockReset()));

const members = [{ id: 'u1', name: '王小明' }, { id: 'u2', name: '李小華' }, { id: 'u3', name: '張三' }];
const group = { id: 'g1', name: '客戶乙班' };
const base = {
  id: 's1', groupId: 'g1', type: 'team', typeLabel: '團隊教練', title: '授權與交辦', focus: '練習一對一回饋',
  sessionDate: '2027-01-05T04:00:00.000Z', dueAt: '2027-01-08T04:00:00.000Z', locked: false,
  participants: [
    { userId: 'u1', name: '王小明', status: 'pending', reflection: null },
    { userId: 'u2', name: '李小華', status: 'pending', reflection: null },
  ],
  feedback: { count: 0, avg: null, insufficient: true, pendingClose: false },
};

function mount(session = base, showToast = vi.fn()) {
  m.groupSessions.mockResolvedValue([session]);
  render(<ConfirmProvider><CoachingSessionsSection group={group} members={members} showToast={showToast} /></ConfirmProvider>);
  return showToast;
}
const openEdit = async (title = '授權與交辦') => fireEvent.click(await screen.findByRole('button', { name: `編輯會談「${title}」` }));

describe('編輯會談', () => {
  it('每場會談都有編輯入口；打開後帶入目前的主題、焦點、日期、期限與參與者', async () => {
    mount();
    await openEdit();
    const form = screen.getByRole('region', { name: /編輯會談/ });
    expect(within(form).getByLabelText('主題')).toHaveValue('授權與交辦');
    expect(within(form).getByLabelText(/本次焦點/)).toHaveValue('練習一對一回饋');
    expect(within(form).getByLabelText('會談日期')).toHaveValue('2027-01-05');
    expect(within(form).getByLabelText('繳交期限')).toHaveValue('2027-01-08');
    expect(within(form).getByRole('checkbox', { name: '王小明' })).toBeChecked();
    expect(within(form).getByRole('checkbox', { name: '李小華' })).toBeChecked();
    expect(within(form).getByRole('checkbox', { name: '張三' })).not.toBeChecked();
  });

  it('只改主題：只送 title；成功後列表顯示新主題、跳提示、表單收起', async () => {
    const showToast = mount();
    m.updateSession.mockResolvedValue({ ...base, title: '新主題' });
    await openEdit();
    fireEvent.change(screen.getByLabelText('主題'), { target: { value: '新主題' } });
    fireEvent.click(screen.getByRole('button', { name: '儲存變更' }));
    await waitFor(() => expect(m.updateSession).toHaveBeenCalledWith('s1', { title: '新主題' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('已更新會談'));
    expect(await screen.findByRole('heading', { name: '新主題' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /編輯會談/ })).toBeNull();
  });

  it('改日期：送 sessionDate（不送沒碰的 dueAt，讓伺服器依規則重算期限）；顯示期限會跟著重算的說明', async () => {
    mount();
    m.updateSession.mockResolvedValue(base);
    await openEdit();
    fireEvent.change(screen.getByLabelText('會談日期'), { target: { value: '2027-01-12' } });
    expect(screen.getByText(/期限原本是預設的.*自動跟著重算/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '儲存變更' }));
    await waitFor(() => expect(m.updateSession).toHaveBeenCalled());
    const body = m.updateSession.mock.calls[0][1];
    expect(Object.keys(body)).toEqual(['sessionDate']);
    expect(new Date(body.sessionDate).getFullYear()).toBe(2027);
    expect(body.dueAt).toBeUndefined();
  });

  it('改期限：只送 dueAt', async () => {
    mount();
    m.updateSession.mockResolvedValue(base);
    await openEdit();
    fireEvent.change(screen.getByLabelText('繳交期限'), { target: { value: '2027-01-20' } });
    fireEvent.click(screen.getByRole('button', { name: '儲存變更' }));
    await waitFor(() => expect(m.updateSession).toHaveBeenCalled());
    expect(Object.keys(m.updateSession.mock.calls[0][1])).toEqual(['dueAt']);
  });

  it('改參與者（團隊）：加一位、拿掉一位 → 送 participantIds；提示新加入的人會收到通知', async () => {
    const showToast = mount();
    m.updateSession.mockResolvedValue({ ...base, participants: [{ userId: 'u2', name: '李小華', status: 'pending', reflection: null }, { userId: 'u3', name: '張三', status: 'pending', reflection: null }] });
    await openEdit();
    fireEvent.click(screen.getByRole('checkbox', { name: '王小明' }));
    fireEvent.click(screen.getByRole('checkbox', { name: '張三' }));
    fireEvent.click(screen.getByRole('button', { name: '儲存變更' }));
    await waitFor(() => expect(m.updateSession).toHaveBeenCalled());
    const body = m.updateSession.mock.calls[0][1];
    expect(Object.keys(body)).toEqual(['participantIds']);
    expect([...body.participantIds].sort()).toEqual(['u2', 'u3']);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('已更新會談；新加入的 1 位學員會收到會後反思通知'));
  });

  it('一對一用單選：只能選一位', async () => {
    mount({ ...base, type: 'one-on-one', typeLabel: '一對一教練', participants: [{ userId: 'u1', name: '王小明', status: 'pending', reflection: null }] });
    await openEdit();
    const form = screen.getByRole('region', { name: /編輯會談/ });
    expect(within(form).getAllByRole('radio')).toHaveLength(3);
    expect(within(form).queryAllByRole('checkbox')).toHaveLength(0);
    fireEvent.click(within(form).getByRole('radio', { name: '李小華' }));
    expect(within(form).getByRole('radio', { name: '王小明' })).not.toBeChecked();
    expect(within(form).getByText(/參與學員（1）/)).toBeInTheDocument();
  });

  it('沒有任何變更：不呼叫 API，提示「沒有變更」並收起', async () => {
    const showToast = mount();
    await openEdit();
    fireEvent.click(screen.getByRole('button', { name: '儲存變更' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('沒有變更'));
    expect(m.updateSession).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: /編輯會談/ })).toBeNull();
  });

  it('取消：收起、不呼叫 API；主題清空不能儲存', async () => {
    mount();
    await openEdit();
    fireEvent.change(screen.getByLabelText('主題'), { target: { value: '   ' } });
    expect(screen.getByRole('button', { name: '儲存變更' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(screen.queryByRole('region', { name: /編輯會談/ })).toBeNull();
    expect(m.updateSession).not.toHaveBeenCalled();
  });

  it('伺服器擋下（例如別人剛好繳了反思）：表單留著，顯示原因', async () => {
    mount();
    m.updateSession.mockRejectedValue(new Error('已經有學員繳交會後反思，會談日期與參與者不能再更改'));
    await openEdit();
    fireEvent.change(screen.getByLabelText('會談日期'), { target: { value: '2027-02-01' } });
    fireEvent.click(screen.getByRole('button', { name: '儲存變更' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('不能再更改');
    expect(screen.getByRole('region', { name: /編輯會談/ })).toBeInTheDocument();
  });
});

describe('編輯會談：已經有人繳反思 → 日期與參與者鎖定', () => {
  const lockedSession = { ...base, locked: true, participants: [{ userId: 'u1', name: '王小明', status: 'submitted', reflection: { insight: 'x', action: 'y', support: '', submittedAt: '2027-01-06T00:00:00Z' } }, { userId: 'u2', name: '李小華', status: 'pending', reflection: null }] };

  it('日期與參與者停用並說明原因；主題、焦點、期限仍可改，而且只送有改的欄位（不送日期與參與者）', async () => {
    mount(lockedSession);
    m.updateSession.mockResolvedValue({ ...lockedSession, title: '鎖定後改主題' });
    await openEdit();
    const form = screen.getByRole('region', { name: /編輯會談/ });
    expect(within(form).getByRole('note')).toHaveTextContent('會談日期與參與者已鎖定');
    expect(within(form).getByLabelText('會談日期')).toBeDisabled();
    expect(within(form).getByRole('checkbox', { name: '王小明' })).toBeDisabled();
    expect(within(form).getByLabelText('主題')).toBeEnabled();
    expect(within(form).getByLabelText('繳交期限')).toBeEnabled();
    fireEvent.change(within(form).getByLabelText('主題'), { target: { value: '鎖定後改主題' } });
    fireEvent.click(within(form).getByRole('button', { name: '儲存變更' }));
    await waitFor(() => expect(m.updateSession).toHaveBeenCalledWith('s1', { title: '鎖定後改主題' }));
  });
});
