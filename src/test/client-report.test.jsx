import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { resetFeatures } from '../survey/hooks/useFeatures';
import { ToastProvider } from '../survey/components/Toast';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import ClientReport from '../survey/clientPm/ClientReport';
import ClientReportRelease from '../survey/clientPm/ClientReportRelease';
import ClientProgressPage from '../survey/clientPm/ClientProgressPage';
import * as ai from '../survey/data/assessments/ai-competency.js';
import { buildResult } from '../survey/utils/scoring';
import { aggregateStats } from '../survey/utils/analytics';
import { buildPrePost, supportsPrePost } from '../survey/utils/prePost';
import { buildClientReport } from '../../server/src/lib/clientReport.js';

const api = vi.hoisted(() => Object.fromEntries(['features', 'clientPm', 'clientPmGroup', 'clientPmReport', 'previewClientRoster', 'importClientRoster', 'removeClientMember', 'restoreClientMember', 'setClientManager', 'groupClientReport', 'releaseClientReport', 'withdrawClientReport'].map((k) => [k, vi.fn()])));
vi.mock('../survey/api/client', () => ({ api }));
let portal;
beforeEach(() => { resetFeatures(); vi.clearAllMocks(); api.features.mockResolvedValue({ clientPm: true, clientPmManage: true }); portal = document.createElement('div'); portal.id = 'report-portal'; document.body.appendChild(portal); });
afterEach(() => portal.remove());

const score = (base) => { const answers = Object.fromEntries(ai.DIMENSIONS.flatMap((d, i) => d.questions.map((q, j) => [q.id, Math.max(1, Math.min(5, base + ((i + j) % 3) - 1))]))); return buildResult(answers, ai); };
const people = ['甲', '乙', '丙', '丁'].map((n, i) => ({ id: `u${i}`, name: `學員${n}`, email: `${i}@b.co`, role: 'user' }));
const group = { id: 'g', name: '一班', companyName: '客戶甲', assessmentId: 'ai-competency', startDate: '2026-01-01', endDate: '2026-02-01', memberIds: people.map((p) => p.id), publishedAt: '2026-02-02', groupComment: '整體很投入', groupTips: [] };
const subs = people.flatMap((p, i) => [['pre', 2 + (i % 2), '2026-01-02'], ['post', 3 + (i % 2), '2026-01-20']].map(([phase, v, at]) => ({ id: `${p.id}${phase}`, userId: p.id, rateeId: p.id, raterType: 'self', assessmentId: 'ai-competency', groupId: 'g', phase, createdAt: `${at}T00:00:00Z`, result: score(v) })));
const built = () => buildClientReport({ data: { users: people, submissions: subs, groups: [group], memberInvites: [], clientReports: [] } }, group);

describe('給窗口的彙總報告', () => {
  it('伺服器算的彙總和教練看到的客戶版報告同一組數字', () => {
    expect(supportsPrePost(ai)).toBe(true);
    const { data } = built(); const stats = aggregateStats(subs, ai); const pp = buildPrePost(subs, ai, people).paired;
    expect(data).toMatchObject({ respondents: stats.respondents, avgTotal: stats.avgTotal, avgPercent: stats.avgPercent, memberCount: 4 });
    for (const d of stats.dimensionAverages) expect(data.dimensions.find((x) => x.id === d.id).percent).toBe(d.percent);
    if (data.levels) for (const l of stats.levelDistribution) expect(data.levels[l.id] ?? 0).toBe(l.count);
    expect(data.prePost).toMatchObject({ n: pp.n, preTotal: pp.pre.mean, postTotal: pp.post.mean, delta: pp.delta.mean, improved: null });
    for (const d of pp.dimensions) expect(data.prePost.dimensions.find((x) => x.id === d.id)).toMatchObject({ pre: d.pre, post: d.post, delta: d.delta });
  });
  it('版面：摘要、總覽、前後比較都有；沒有姓名、排名、內部版標示，頁尾是給公司的用語', () => {
    const { data } = built(); render(<ClientReport data={data} releasedAt="2026-02-03T00:00:00Z" onClose={() => {}} />);
    const t = portal.textContent; for (const k of ['給管理者的一頁摘要', '班級整體落點總覽', '課前課後比較', '客戶甲', '不作考績或人事決定']) expect(t).toContain(k);
    for (const p of people) expect(t).not.toContain(p.name); expect(t).not.toMatch(/成員排名|教練內部版|授權教練|undefined|NaN|null/);
    if (!data.levels) expect(t).not.toMatch(/落點等級人數分佈|整體落點分布/);
    expect(document.title).toContain('客戶版');
  });
  it('教練：不能發布時說明原因；發布前要確認，並提醒檢查評語', async () => {
    const { data } = built(); api.groupClientReport.mockImplementation(async (id) => (id === 'g' ? { releasedAt: null, viewers: ['王窗口'], blocked: null, preview: data } : { releasedAt: null, viewers: [], blocked: '施測還沒結束。請在截止後再發布。', preview: null })); api.releaseClientReport.mockResolvedValue({});
    render(<ConfirmProvider><ClientReportRelease groups={[{ id: 'g', name: '一班' }, { id: 'h', name: '二班' }]} showToast={() => {}} /></ConfirmProvider>);
    expect(await screen.findByText(/施測還沒結束/)).toBeInTheDocument(); expect(screen.queryByRole('button', { name: '發布 二班 的報告' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '發布 一班 的報告' })); const dlg = await screen.findByRole('alertdialog'); expect(dlg).toHaveTextContent('沒有提到個人'); expect(api.releaseClientReport).not.toHaveBeenCalled();
    fireEvent.click(within(dlg).getByRole('button', { name: '發布' })); await waitFor(() => expect(api.releaseClientReport).toHaveBeenCalledWith('g'));
  });
});

describe('窗口管理名單', () => {
  const g = { id: 'g1', name: '一班', assessmentName: 'AI 職能', phase: 'pre', open: true, endDate: null, total: 1, completed: 0, notJoined: 0 };
  const one = { ref: 'b', name: '學員乙', email: 'b@b.co', joined: true, completed: false, lastRemindedOn: null, canRemind: true, remindNote: '', manager: null };
  const open = async (view) => {
    api.clientPm.mockResolvedValue({ digestOff: false, projects: [{ name: '專案一', groups: [g], waiting: [] }] }); api.clientPmGroup.mockResolvedValue(view);
    render(<ConfirmProvider><ToastProvider><ClientProgressPage /></ToastProvider></ConfirmProvider>);
    fireEvent.click(await screen.findByRole('button', { name: '查看 一班 的名單' })); await screen.findByRole('list', { name: '學員名單' });
  };
  it('沒有授權：看不到新增、移出、指派', async () => {
    await open({ group: g, people: [one] }); expect(screen.queryByRole('button', { name: '新增學員' })).toBeNull(); expect(screen.queryByRole('button', { name: /移出|直屬主管/ })).toBeNull();
  });
  it('新增要先預覽才寄；移出要確認、可恢復；更換主管要確認', async () => {
    const view = { group: g, people: [{ ...one, manager: { name: '舊主管', email: 'o@b.co', accepted: true } }], manage: { managers: true, removed: [{ ref: 'z', name: '移出的人', email: 'z@b.co' }] } };
    await open(view); for (const k of ['importClientRoster', 'removeClientMember', 'restoreClientMember']) api[k].mockResolvedValue({ ...view, invited: 1, sent: 1, failed: 0 });
    api.previewClientRoster.mockResolvedValue({ rows: [{ line: 1, name: '新人', email: 'n@b.co', action: 'new' }, { line: 2, name: '壞', email: 'x', action: 'error', error: 'Email 格式不正確' }] });
    fireEvent.click(screen.getByRole('button', { name: '新增學員' })); fireEvent.change(screen.getByRole('textbox', { name: /貼上名單/ }), { target: { value: '新人,n@b.co\n壞,x' } }); fireEvent.click(screen.getByRole('button', { name: '預覽' }));
    expect(await screen.findByRole('list', { name: '名單預覽' })).toHaveTextContent('Email 格式不正確'); expect(api.importClientRoster).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '寄出 1 封邀請' })); await waitFor(() => expect(api.importClientRoster).toHaveBeenCalled());
    fireEvent.click(await screen.findByRole('button', { name: '移出 學員乙' })); const dlg = await screen.findByRole('alertdialog'); expect(dlg).toHaveTextContent('資料不會刪除'); fireEvent.click(within(dlg).getByRole('button', { name: '移出' })); await waitFor(() => expect(api.removeClientMember).toHaveBeenCalledWith('g1', 'b'));
    fireEvent.click(screen.getByRole('button', { name: '恢復 移出的人' })); await waitFor(() => expect(api.restoreClientMember).toHaveBeenCalledWith('g1', 'z'));
    api.setClientManager.mockRejectedValueOnce(Object.assign(new Error('目前的主管是 舊主管。確定要更換嗎？'), { code: 'REASSIGN_CONFIRM' })).mockResolvedValueOnce({ ...view, mailed: true });
    fireEvent.click(screen.getByRole('button', { name: '設定 學員乙 的直屬主管' })); fireEvent.change(screen.getByLabelText('主管 Email'), { target: { value: 'n@c.co' } }); fireEvent.click(screen.getByRole('button', { name: '儲存' }));
    fireEvent.click(await screen.findByRole('button', { name: '更換' })); await waitFor(() => expect(api.setClientManager).toHaveBeenLastCalledWith('g1', expect.objectContaining({ ref: 'b', managerEmail: 'n@c.co', confirmReassign: true })));
  });
});
