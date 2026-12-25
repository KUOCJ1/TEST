import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { currentBank } from '../../server/src/lib/engagementBank.js';
import { parseRosterText, reportSheets, HIDDEN } from '../survey/engagement/engagementText';
import EngageAnswerPage from '../survey/engagement/EngageAnswerPage';
import RosterPanel from '../survey/engagement/RosterPanel';
import ActionsPanel from '../survey/engagement/ActionsPanel';
import UnitActionPrintable from '../survey/engagement/UnitActionPrintable';
import { api } from '../survey/api/client';
import { reportableUrl } from '../survey/utils/gaTracking';

const bank = currentBank();
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

describe('名單與匯出', () => {
  it('貼上 Excel 或 CSV：略過欄名與空白列，少的欄位補空字串', () => {
    const want = [{ name: '甲', email: 'a@x.co', dept: '營運', team: '一課', level: '主管' }, { name: '乙', email: '', dept: '業務', team: '', level: '' }];
    expect(parseRosterText('姓名\tEmail\t部門\t課別\t層級\n甲\ta@x.co\t營運\t一課\t主管\n\n乙\t\t業務')).toEqual(want);
    expect(parseRosterText('甲,a@x.co,營運,一課,主管\r\n乙,,業務')).toEqual(want);
  });
  it('彙總 Excel：被遮的單位只有受邀人數，公式字元加單引號', () => {
    const axes = { engage: { avg: 3.5, positive: 40 }, support: { avg: 2.1, positive: 10 } }; const items = bank.items.map((q) => ({ id: q.id, avg: 3, positive: 50 }));
    const report = { bank, groupBy: 'unit', units: [{ id: 'root', name: '=示範', depth: 0, visible: true, invited: 20, n: 10, axes, items }, { id: 'A', name: '小組', depth: 1, visible: false, invited: 6 }] };
    expect(reportSheets(report).map((x) => x.sheet)).toEqual(['單位', '各題']); expect(reportSheets({ ...report, groupBy: 'level' })[0].sheet).toBe('層級'); const [units, all] = reportSheets(report);
    expect(units.data[1].slice(0, 5)).toEqual(["'=示範", 20, 10, 50, 3.5]); expect(units.data[2]).toEqual(['小組', 6, HIDDEN]);
    expect(all.data).toHaveLength(25); expect(JSON.stringify(all.data)).not.toContain('小組');
  });
  it('填答網址不會回報給 GA', () => { expect(reportableUrl('https://assess.rong-rise.com/engage#abc')).toBeNull(); expect(reportableUrl('https://assess.rong-rise.com/engage')).toBeNull(); expect(reportableUrl('https://assess.rong-rise.com/engagement/123')).toBeNull(); });
});

describe('名單核准', () => {
  const data = (o = {}, isAdmin = false) => ({ survey: { id: 's', status: 'draft', groupBy: 'unit', endDate: '2027-01-10', bankApproved: true, ...o }, invitees: [], sending: null, isAdmin, roster: { rev: 3, total: 6, withoutEmail: 1, domains: [{ domain: 'free.example', n: 4 }, { domain: 'corp.example', n: 1 }] } });
  it('教練送審；送審後只能收回，不能自己核准', async () => {
    const call = vi.fn().mockResolvedValue({}); const confirm = vi.fn().mockResolvedValue(true);
    const { rerender } = render(<RosterPanel data={data()} call={call} confirm={confirm} />); fireEvent.click(screen.getByRole('button', { name: '鎖定名單並送審' }));
    await waitFor(() => expect(call).toHaveBeenCalledWith('/launch', 'POST', { rosterRev: 3 })); expect(confirm.mock.calls[0][0].message).toContain('管理員核准後');
    rerender(<RosterPanel data={data({ status: 'pending' })} call={call} confirm={confirm} />); expect(screen.queryByRole('button', { name: /送審$/ })).toHaveTextContent('收回送審'); expect(screen.queryByRole('button', { name: /寄出邀請/ })).toBeNull();
  });
  it('管理員看得到人數、網域分布、沒有 Email 的人數，可以核准或退回', () => {
    render(<RosterPanel data={data({ status: 'pending' }, true)} call={vi.fn()} confirm={vi.fn()} />);
    for (const t of ['6 人', '1 人', 'free.example：4 人']) expect(screen.getByText(t)).toBeInTheDocument(); expect(screen.getByRole('button', { name: '核准名單並準備發送' })).toBeEnabled(); expect(screen.getByRole('button', { name: '退回修改' })).toBeEnabled();
  });
  it('複測不能換分法', () => { render(<RosterPanel data={data({ previousId: 'p' })} call={vi.fn()} confirm={vi.fn()} />); for (const r of screen.getAllByRole('radio')) expect(r).toBeDisabled(); });
});

describe('全體提醒（D-21）與改善門檻（D-22）', () => {
  const live = (sending, status = 'open') => ({ survey: { id: 's', status, groupBy: 'unit', endDate: '2027-01-10' }, invitees: [], isAdmin: false, roster: {}, sending: { withEmail: 0, withoutEmail: 0, mailConfigured: true, toRemind: 0, ...sending } });
  it('先說明再寄，分批寄完；寄過或尚未開始就沒有按鈕', async () => {
    const call = vi.fn().mockResolvedValueOnce({ sent: 20, failed: 0, remaining: 5 }).mockResolvedValueOnce({ sent: 5, failed: 0, remaining: 0 }); const confirm = vi.fn().mockResolvedValue(true);
    const { rerender } = render(<RosterPanel data={live({ toRemind: 25 })} call={call} confirm={confirm} />); fireEvent.click(screen.getByRole('button', { name: '提醒全體（25 人）' }));
    expect(await screen.findByText('已寄出 25 封提醒。')).toBeInTheDocument(); expect(call.mock.calls).toEqual([['/remind'], ['/remind']]); expect(confirm.mock.calls[0][0].message).toMatch(/已經填過的人也會收到.*不含連結.*只能寄一次/);
    for (const d of [live({}), live({ toRemind: 25 }, 'scheduled')]) { rerender(<RosterPanel data={d} call={call} confirm={confirm} />); expect(screen.queryByRole('button', { name: /提醒全體/ })).toBeNull(); }
  });
  const data = { survey: { id: 's', orgName: '示範', title: '一', status: 'closed', groupBy: 'unit', startDate: '2026-12-01', endDate: '2026-12-10' }, bank, units: [{ id: 'root', name: '示範' }], notes: [], actions: [], improveDelta: 0.3 };
  it('行動頁與列印報告都註明門檻是參考值，數字用伺服器給的', async () => {
    render(<ActionsPanel data={data} call={vi.fn()} confirm={vi.fn()} />); expect(screen.getByText(/平均差 0.3 分以上.*參考值/)).toBeInTheDocument(); cleanup();
    vi.spyOn(api, 'engagementCall').mockResolvedValue({ report: { units: [] } }); const portal = Object.assign(document.createElement('div'), { id: 'report-portal' }); document.body.appendChild(portal);
    render(<UnitActionPrintable data={data} unitId="root" unitName="示範" onClose={vi.fn()} />); await waitFor(() => expect(portal).toHaveTextContent(/平均差 0.3 分以上.*參考值/)); cleanup(); portal.remove();
  });
});

describe('匿名填答頁', () => {
  let calls;
  beforeEach(() => {
    calls = []; window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {};
    vi.stubGlobal('fetch', vi.fn(async (url, opt) => { calls.push({ url, opt, body: JSON.parse(opt.body) }); return { ok: true, json: async () => (url.endsWith('/open') ? { orgName: '示範公司', endDate: '2027-01-10', items: bank.items.map(({ id, text }) => ({ id, text })), open: bank.open, commentMax: 500 } : { ok: true }) }; }));
    window.history.replaceState(null, '', '/engage#CODE.0.0');
  });
  it('先說明無法刪除與修改；沒答完不能送；不帶 cookie；送出後清掉網址裡的代碼', async () => {
    render(<EngageAnswerPage />);
    fireEvent.click(await screen.findByRole('button', { name: '我了解，開始填答' }));
    fireEvent.click(screen.getByRole('button', { name: '匿名送出' })); expect(screen.getByRole('alert')).toHaveTextContent('還有 24 題');
    for (const r of screen.getAllByRole('radiogroup')) fireEvent.click(r.querySelectorAll('input')[3]);
    fireEvent.click(screen.getByRole('button', { name: '匿名送出' })); await screen.findByText('已經送出，謝謝你');
    const last = calls.at(-1); expect(last.body.code).toBe('CODE.0.0'); expect(Object.values(last.body.answers)).toEqual(Array(24).fill(4));
    expect(calls.every((c) => c.opt.credentials === 'omit' && !c.url.includes('CODE'))).toBe(true); expect(window.location.hash).toBe('');
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('CODE');
  });
  it('說明列出：不能修改、下載、刪除；保存 1 年', async () => { render(<EngageAnswerPage />); expect(await screen.findByText(/無法單獨查詢、下載或刪除/)).toBeInTheDocument(); expect(screen.getByText(/截止滿 1 年後刪除/)).toBeInTheDocument(); expect(document.body.textContent).not.toMatch(/查不出|IP|無法得知|完全匿名/); });
  it('網址沒有代碼：直接說明，不呼叫伺服器', async () => { window.history.replaceState(null, '', '/engage'); render(<EngageAnswerPage />); await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('連結不完整')); expect(calls).toHaveLength(0); });
});
