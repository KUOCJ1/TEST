import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { resetFeatures } from '../survey/hooks/useFeatures';
import { ToastProvider } from '../survey/components/Toast';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { ClientViewersCard, ClientViewersNotice } from '../survey/clientPm/ClientViewers';
import ClientProgressPage from '../survey/clientPm/ClientProgressPage';
import ClientPmPanel from '../survey/clientPm/ClientPmPanel';
import ClientPmUsage from '../survey/clientPm/ClientPmUsage';
import { buildWorkspaces, splitForBottomNav, activeItemId } from '../survey/navModel';

const api = vi.hoisted(() => Object.fromEntries(['features', 'clientPmViewers', 'clientPm', 'clientPmGroup', 'previewClientRemind', 'sendClientRemind', 'setClientDigest', 'projectClientPms', 'inviteClientPm', 'updateClientPm', 'clientPmUsage'].map((k) => [k, vi.fn()])));
vi.mock('../survey/api/client', () => ({ api }));
beforeEach(() => { resetFeatures(); vi.clearAllMocks(); api.features.mockResolvedValue({ clientPm: true }); });
const group = { id: 'g1', name: '一班', assessmentName: 'AI 職能', phase: 'pre', open: true, endDate: '2027-01-10', total: 3, completed: 1, notJoined: 1 };
const people = [
  { ref: 'a', name: '學員甲', email: 'a@b.co', joined: true, completed: true, lastRemindedOn: null, canRemind: false, remindNote: '' },
  { ref: 'b', name: '學員乙', email: 'b@b.co', joined: true, completed: false, lastRemindedOn: null, canRemind: true, remindNote: '' },
  { ref: 'c', name: '學員丙', email: 'c@b.co', joined: false, completed: false, lastRemindedOn: '2026-12-29', canRemind: false, remindNote: '7 天內已提醒過，1/5 之後可以再提醒' },
];

describe('客戶窗口', () => {
  it('開關關閉：告知、面板、使用情況都不出現也不查詢', async () => {
    api.features.mockResolvedValue({ clientPm: false });
    const { container } = render(<MemoryRouter><ConfirmProvider><ClientViewersNotice /><ClientViewersCard /><ClientPmPanel projectId="p" showToast={() => {}} /><ClientPmUsage /></ConfirmProvider></MemoryRouter>);
    await waitFor(() => expect(api.features).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement(); for (const f of ['clientPmViewers', 'projectClientPms', 'clientPmUsage']) expect(api[f]).not.toHaveBeenCalled();
  });
  it('學員看得到誰看得到我是否完成；沒有窗口就不顯示', async () => {
    api.clientPmViewers.mockResolvedValue([{ name: '王窗口', groupName: '一班' }]);
    render(<MemoryRouter><ClientViewersNotice /><ClientViewersCard /></MemoryRouter>);
    expect(await screen.findByRole('note')).toHaveTextContent('你公司的窗口「王窗口」看得到你是否完成，看不到你的分數與作答');
    expect(await screen.findByRole('region', { name: '公司窗口可以看到什麼' })).toHaveTextContent('不作考績或人事決定');
  });
  it('進度頁：完成率、篩選、預覽後才寄；沒有匯出', async () => {
    api.clientPm.mockResolvedValue({ digestOff: false, projects: [{ name: '專案一', groups: [group], waiting: [{ name: '二班', visibleFrom: '2027-01-03T00:00:00Z' }] }] });
    api.clientPmGroup.mockResolvedValue({ group, people }); api.sendClientRemind.mockResolvedValue({ sent: 1, failed: 0, skipped: [] });
    api.previewClientRemind.mockResolvedValue({ subject: '主旨', text: '內文', recipients: [{ name: '學員乙', email: 'b@b.co' }], skipped: [{ name: '學員丙', reason: '7 天內已提醒過' }] });
    render(<ToastProvider><ClientProgressPage /></ToastProvider>);
    expect(await screen.findByText(/33%/)).toBeInTheDocument(); expect(screen.getByText(/二班/).closest('li')).toHaveTextContent('已經告知學員');
    fireEvent.click(screen.getByRole('button', { name: '查看 一班 的名單' }));
    const list = await screen.findByRole('list', { name: '學員名單' }); expect(within(list).queryByText('學員甲')).toBeNull(); expect(within(list).getByText('學員乙')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '未加入 1' })); expect(within(list).queryByText('學員乙')).toBeNull(); expect(list).toHaveTextContent('1/5 之後可以再提醒');
    fireEvent.click(screen.getByRole('button', { name: '提醒未完成的人（1）' }));
    const pv = await screen.findByRole('region', { name: '提醒信預覽' }); expect(pv).toHaveTextContent('學員乙（b@b.co）'); expect(pv).toHaveTextContent('學員丙：7 天內已提醒過'); expect(pv.querySelector('textarea,input')).toBeNull(); expect(api.sendClientRemind).not.toHaveBeenCalled();
    fireEvent.click(within(pv).getByRole('button', { name: '寄出 1 封' })); await waitFor(() => expect(api.sendClientRemind).toHaveBeenCalledWith('g1', undefined));
    await waitFor(() => expect(api.clientPm).toHaveBeenCalledTimes(2)); expect(document.body.textContent).not.toMatch(/匯出|下載|分數：/);
  });
  it('教練面板：要勾選同一家公司才能開放；敏感評量不能勾；寄不到的人列出來', async () => {
    const base = { mailConfigured: true, noticeDays: 3, choices: [{ id: 'g1', name: '一班', blocked: false }, { id: 'g9', name: '接班班', blocked: true }], clientPms: [] };
    api.projectClientPms.mockResolvedValue(base);
    api.inviteClientPm.mockResolvedValue({ ...base, inviteSent: true, notOpened: 0, clientPms: [{ id: 'x', name: '王窗口', email: 'w@b.co', state: 'pending', expiresAt: '2027-01-10', link: 'L', canEnd: true, otherGroups: 1, groups: [{ id: 'g1', name: '一班', visibleFrom: '2999-01-01', noticeFailed: ['學員丙'] }] }] });
    render(<ConfirmProvider><ClientPmPanel projectId="p" showToast={() => {}} /></ConfirmProvider>);
    fireEvent.click(await screen.findByRole('button', { name: '邀請客戶窗口' })); expect(screen.getByRole('checkbox', { name: /接班班/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('窗口姓名'), { target: { value: '王窗口' } }); fireEvent.change(screen.getByLabelText('窗口 Email'), { target: { value: 'w@b.co' } }); fireEvent.click(screen.getByRole('checkbox', { name: '一班' }));
    const go = screen.getByRole('button', { name: '告知學員並開放' }); expect(go).toBeDisabled(); fireEvent.click(screen.getByRole('checkbox', { name: /全班都屬於/ })); expect(go).toBeEnabled(); fireEvent.click(go);
    await waitFor(() => expect(api.inviteClientPm).toHaveBeenCalledWith('p', { groupIds: ['g1'], sameCompany: true, name: '王窗口', email: 'w@b.co' }));
    expect(await screen.findByText(/請另行告知：學員丙/)).toBeInTheDocument(); expect(screen.getByText(/另有 1 個班/)).toBeInTheDocument();
  });
  it('選單：窗口多一項「專案進度」，手機底部仍不超過 5 項', () => {
    const learn = buildWorkspaces({ hasTeam: true, hasClientPm: true })[0]; expect(learn.items.map((i) => i.id)).toContain('client-progress'); expect(learn.items.length).toBeLessThanOrEqual(8);
    const { shown, more } = splitForBottomNav(learn.items); expect(shown.length + (more.length ? 1 : 0)).toBeLessThanOrEqual(5); expect([...shown, ...more]).toHaveLength(6); expect(shown.length).toBeGreaterThan(0);
    expect(activeItemId({ pathname: '/client-progress' })).toBe('client-progress'); expect(buildWorkspaces({})[0].items.map((i) => i.id)).not.toContain('client-progress');
  });
});
