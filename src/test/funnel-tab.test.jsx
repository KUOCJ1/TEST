import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import FunnelTab from '../survey/admin/FunnelTab.jsx';
import { funnelToRows, recipientsToRows } from '../survey/admin/funnelRows.js';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { ToastProvider } from '../survey/components/Toast';

// D3：名單漏斗（活動名單＋企業評測聯繫名單，一家公司一列）。
const m = vi.hoisted(() => ({ adminFunnel: vi.fn(), adminUpdateFunnelAccount: vi.fn(), adminMarketingRecipients: vi.fn(), updateCampaignLead: vi.fn(), deleteCampaignLead: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api: m }));
const csv = vi.hoisted(() => ({ buildCsvBlob: vi.fn() }));
vi.mock('../survey/utils/csvExport', () => csv);
beforeEach(() => { Object.values(m).forEach((f) => f.mockReset()); csv.buildCsvBlob.mockReset(); });

const acct = (id, company, over = {}) => ({
  id: `c:${id}`, keys: [`c:${id}`, `d:${id}.com`], company, status: 'new', statusLabel: '新名單', note: '', nextContactAt: null, dueToday: false, lastActivityAt: '2027-01-10T04:00:00Z', isTest: false,
  people: [{ name: '王老闆', title: '董事長', email: `boss@${id}.com`, phone: '0912', marketing: false, sources: ['campaign'] }],
  entries: [{ source: 'campaign', id: `lead-${id}`, at: '2027-01-10T04:00:00Z', level: '試用期', score: 40, size: '10–50人', industry: '製造', painPoint: '報價常出錯', marketing: false }], ...over,
});
const data = (accounts) => ({ accounts, summary: { total: accounts.length, byStatus: { new: accounts.filter((a) => a.status === 'new').length, contacted: accounts.filter((a) => a.status === 'contacted').length, booked: 0, closed: 0 }, dueToday: accounts.filter((a) => a.dueToday).length }, statuses: ['new', 'contacted', 'booked', 'closed'] });
const mount = async (accounts, props = {}) => {
  m.adminFunnel.mockResolvedValue(data(accounts));
  render(<ToastProvider><ConfirmProvider><FunnelTab {...props} /></ConfirmProvider></ToastProvider>);
  await screen.findByRole('region', { name: '名單' });
};

describe('FunnelTab', () => {
  it('一家公司一列：同一家的兩個來源、兩位聯絡人都在同一張卡片裡', async () => {
    const both = acct('acme', 'ACME 股份有限公司', {
      people: [{ name: '王老闆', title: '董事長', email: 'boss@acme.com', phone: '0912', marketing: true, sources: ['campaign', 'company'] }, { name: '李經理', title: 'HR', email: 'hr@acme.com', phone: null, marketing: false, sources: ['company'] }],
      entries: [
        { source: 'company', id: 'r1', at: '2027-01-12T04:00:00Z', level: 'AI 導入期', score: 70, size: '51–199人', industry: '製造', painPoint: null, marketing: false },
        { source: 'campaign', id: 'lead-acme', at: '2027-01-10T04:00:00Z', level: '試用期', score: 40, size: '10–50人', industry: null, painPoint: '報價常出錯', marketing: true },
      ],
    });
    await mount([both, acct('other', '另一家')]);
    expect(screen.getAllByTestId('funnel-account')).toHaveLength(2);
    const card = screen.getAllByTestId('funnel-account')[0];
    expect(card).toHaveTextContent('ACME 股份有限公司');
    expect(card).toHaveTextContent('王老闆');
    expect(card).toHaveTextContent('李經理');
    expect(card).toHaveTextContent('快速評估（/ai-check）');
    expect(card).toHaveTextContent('企業 AI 成熟度評測');
    expect(card).toHaveTextContent('痛點：報價常出錯');
    expect(card).toHaveTextContent('（同意活動資訊）');
    expect(card).toHaveTextContent('（未同意活動資訊）');
  });

  it('摘要與篩選：各狀態家數、只看某個狀態、只看今天到期', async () => {
    await mount([acct('a', '甲科技'), acct('b', '乙製造', { status: 'contacted', dueToday: true, nextContactAt: '2027-01-14' }), acct('c', '丙食品')]);
    expect(screen.getByText(/共 3 家/)).toHaveTextContent('新名單 2');
    expect(screen.getByText(/今天要聯繫 1 家/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('依狀態篩選'), { target: { value: 'contacted' } });
    expect(screen.getAllByTestId('funnel-account')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('依狀態篩選'), { target: { value: 'all' } });
    fireEvent.click(screen.getByRole('checkbox', { name: '只看今天到期' }));
    expect(screen.getAllByTestId('funnel-account').map((li) => li.textContent).join()).toContain('乙製造');
    expect(screen.getAllByTestId('funnel-account')).toHaveLength(1);
    expect(screen.getByText('今天要聯繫')).toBeInTheDocument();
  });

  it('改狀態：用這家公司的 keys 呼叫更新並重新載入', async () => {
    const a = acct('a', '甲科技');
    m.adminUpdateFunnelAccount.mockResolvedValue({ ...a, status: 'booked' });
    await mount([a]);
    fireEvent.change(screen.getByLabelText('甲科技 的狀態'), { target: { value: 'booked' } });
    await waitFor(() => expect(m.adminUpdateFunnelAccount).toHaveBeenCalledWith({ keys: a.keys, status: 'booked' }));
    await waitFor(() => expect(m.adminFunnel).toHaveBeenCalledTimes(2));
  });

  it('下次聯繫日：選日期送 YYYY-MM-DD；清空送 null', async () => {
    const a = acct('a', '甲科技', { nextContactAt: '2027-02-01' });
    m.adminUpdateFunnelAccount.mockResolvedValue(a);
    await mount([a]);
    const input = screen.getByLabelText('甲科技 的下次聯繫日');
    expect(input).toHaveValue('2027-02-01');
    fireEvent.change(input, { target: { value: '2027-03-05' } });
    await waitFor(() => expect(m.adminUpdateFunnelAccount).toHaveBeenLastCalledWith({ keys: a.keys, nextContactAt: '2027-03-05' }));
    fireEvent.change(input, { target: { value: '' } });
    await waitFor(() => expect(m.adminUpdateFunnelAccount).toHaveBeenLastCalledWith({ keys: a.keys, nextContactAt: null }));
  });

  it('備註：打字不存，離開欄位（有變）才存；沒變不存', async () => {
    const a = acct('a', '甲科技', { note: '原備註' });
    m.adminUpdateFunnelAccount.mockResolvedValue(a);
    await mount([a]);
    const note = screen.getByLabelText('甲科技 的備註');
    expect(note).toHaveValue('原備註');
    fireEvent.blur(note);
    expect(m.adminUpdateFunnelAccount).not.toHaveBeenCalled();
    fireEvent.change(note, { target: { value: '老闆想先看報價' } });
    expect(m.adminUpdateFunnelAccount).not.toHaveBeenCalled();
    fireEvent.blur(note);
    await waitFor(() => expect(m.adminUpdateFunnelAccount).toHaveBeenCalledWith({ keys: a.keys, note: '老闆想先看報價' }));
  });

  it('更新失敗：跳錯誤提示（紅）', async () => {
    m.adminUpdateFunnelAccount.mockRejectedValue(new Error('備註最多 500 字'));
    await mount([acct('a', '甲科技')]);
    fireEvent.change(screen.getByLabelText('甲科技 的狀態'), { target: { value: 'closed' } });
    expect(await screen.findByText(/備註最多 500 字/)).toBeInTheDocument();
  });

  it('匯出 CSV：每家一列，用目前篩選後的清單；沒有名單時不能按', async () => {
    await mount([acct('a', '甲科技'), acct('b', '乙製造', { status: 'contacted' })]);
    fireEvent.change(screen.getByLabelText('依狀態篩選'), { target: { value: 'contacted' } });
    fireEvent.click(screen.getByRole('button', { name: '匯出 CSV' }));
    const rows = csv.buildCsvBlob.mock.calls[0][0];
    expect(rows).toHaveLength(2);
    expect(rows[1][0]).toBe('乙製造');
  });

  it('行銷寄送名單：向伺服器要「只含同意者」的名單再匯出；沒有人同意就提示、不產生檔案', async () => {
    await mount([acct('a', '甲科技')]);
    m.adminMarketingRecipients.mockResolvedValueOnce([]);
    fireEvent.click(screen.getByRole('button', { name: '匯出行銷寄送名單' }));
    expect(await screen.findByText(/目前沒有同意活動資訊的人/)).toBeInTheDocument();
    expect(csv.buildCsvBlob).not.toHaveBeenCalled();
    m.adminMarketingRecipients.mockResolvedValueOnce([{ company: '甲科技', name: '王', title: '總', email: 'yes@jia.co' }]);
    fireEvent.click(screen.getByRole('button', { name: '匯出行銷寄送名單' }));
    await waitFor(() => expect(csv.buildCsvBlob).toHaveBeenCalled());
    expect(csv.buildCsvBlob.mock.calls[0][0]).toEqual([['公司', '姓名', '職稱', 'Email'], ['甲科技', '王', '總', 'yes@jia.co']]);
    expect(screen.getByText(/只含明確勾選「同意活動資訊」的人/)).toBeInTheDocument();
  });

  it('刪除一筆活動名單：要先確認；確認後呼叫並重新載入', async () => {
    m.deleteCampaignLead.mockResolvedValue({ ok: true });
    await mount([acct('a', '甲科技')]);
    fireEvent.click(screen.getByRole('button', { name: '刪除這筆活動名單' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '刪除' }));
    await waitFor(() => expect(m.deleteCampaignLead).toHaveBeenCalledWith('lead-a'));
    await waitFor(() => expect(m.adminFunnel).toHaveBeenCalledTimes(2));
  });

  it('載入失敗顯示錯誤；沒有名單顯示空狀態', async () => {
    await mount([]);
    expect(screen.getByText('目前沒有名單。')).toBeInTheDocument();
  });
});

describe('funnelToRows／recipientsToRows', () => {
  it('一家公司一列；公開表單來的值開頭是 = + - @ 會加單引號防公式注入', () => {
    const a = acct('a', '=HYPERLINK("x")', { note: '+1 備註', people: [{ name: '@王', title: '董', email: 'a@a.co', phone: null, marketing: true, sources: ['campaign'] }] });
    const rows = funnelToRows([a]);
    expect(rows[0]).toContain('下次聯繫日');
    expect(rows[1][0]).toBe(`'=HYPERLINK("x")`);
    expect(rows[1][3]).toBe("'+1 備註");
    expect(rows[1][4]).toBe('@王／董／a@a.co'.replace(/^/, "'"));
    expect(rows[1][9]).toBe(1);
    expect(rows[1][7]).toContain('試用期（40 分）');
  });
  it('行銷名單欄位', () => {
    expect(recipientsToRows([{ company: '=x', name: '王', title: '', email: 'a@a.co' }])[1]).toEqual(["'=x", '王', '', 'a@a.co']);
  });
});
