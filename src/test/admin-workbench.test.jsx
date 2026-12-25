import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import AdminWorkbench from '../survey/admin/AdminWorkbench.jsx';

// D1：管理員工作台。數字與狀態來自 /api/admin/workbench，每張卡片一個「前往」按鈕。
const m = vi.hoisted(() => ({ adminWorkbench: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api: m }));
beforeEach(() => { m.adminWorkbench.mockReset(); });

const base = () => ({
  generatedAt: '2026-12-20T06:00:00.000Z',
  funnel: { total: 6, newAccounts: 3, dueToday: 2, due: [{ company: '甲科技', nextContactAt: '2026-12-19', status: 'contacted' }, { company: '乙製造', nextContactAt: '2026-12-20', status: 'new' }] },
  closableGroups: { count: 1, groups: [{ id: 'g1', name: '舊班', companyName: 'X 公司', endedDaysAgo: 45 }] },
  mail: { configured: true, last7d: 0, lastAt: null, lastError: null },
  backup: { known: true, lastBackupAt: '2026-12-20T03:00:00.000Z', ageHours: 3, stale: false, localCount: 14, offsite: 'ok', offsiteAt: '2026-12-20T03:00:00.000Z' },
  admins: [{ id: 'a1', name: '郭老師', twoFactor: true }, { id: 'a2', name: '助理', twoFactor: false }],
  ai: { configured: true, model: 'x', lastSuccess: { at: '2026-12-20T05:00:00.000Z' }, lastFailure: null, consecutiveFailures: 0 },
  assessments: { total: 6, enabled: 4, retired: 2 },
});
const card = (name) => screen.getByRole('region', { name });
const mount = async (data = base()) => {
  m.adminWorkbench.mockResolvedValue(data);
  const onGoto = vi.fn();
  render(<AdminWorkbench onGoto={onGoto} />);
  await screen.findByRole('region', { name: '新名單' });
  return onGoto;
};

describe('AdminWorkbench', () => {
  it('八張卡片：新名單、今天要聯繫、可以結案的班、寄信、資料庫備份、兩步驟驗證、AI 小幫手、題庫啟用狀態', async () => {
    await mount();
    for (const n of ['新名單', '今天要聯繫', '可以結案的班', '寄信', '資料庫備份', '管理員帳號的兩步驟驗證', 'AI 小幫手', '題庫啟用狀態']) expect(card(n)).toBeInTheDocument();
    expect(card('新名單')).toHaveTextContent('3家還沒聯絡');
    expect(card('今天要聯繫')).toHaveTextContent('2家到期');
    expect(card('今天要聯繫')).toHaveTextContent('甲科技');
    expect(card('可以結案的班')).toHaveTextContent('舊班（X 公司）・截止後 45 天');
    expect(card('題庫啟用狀態')).toHaveTextContent('4／4 啟用中');
    expect(card('題庫啟用狀態')).toHaveTextContent('4／4 啟用中'); // 已下架的不計入、也不提（WO-04b）
    expect(card('題庫啟用狀態')).not.toHaveTextContent('已下架');
  });

  it('敬業度名單待核准：有才出現', async () => {
    await mount({ ...base(), engagementPending: 2 }); expect(card('敬業度調查')).toHaveTextContent('待核准 2 場'); expect(within(card('敬業度調查')).getByRole('link')).toHaveAttribute('href', '/engagement');
  });
  it('每張卡片的「前往」按鈕帶到對應的分頁', async () => {
    const onGoto = await mount();
    const go = (card_, label, tab) => { fireEvent.click(within(card(card_)).getByRole('button', { name: label })); expect(onGoto).toHaveBeenLastCalledWith(tab); };
    go('新名單', '前往名單', 'leads');
    go('今天要聯繫', '前往名單', 'leads');
    go('可以結案的班', '前往班別與發佈', 'groups');
    go('寄信', '前往系統狀態', 'system');
    go('資料庫備份', '前往系統狀態', 'system');
    go('管理員帳號的兩步驟驗證', '前往用戶管理', 'users');
    go('AI 小幫手', '前往系統狀態', 'system');
    go('題庫啟用狀態', '前往調整', 'analytics');
  });

  it('一切正常：每張卡都標「正常」類的色調（綠），沒有錯誤色', async () => {
    const d = base();
    d.funnel = { total: 2, newAccounts: 0, dueToday: 0, due: [] };
    d.closableGroups = { count: 0, groups: [] };
    d.admins = [{ id: 'a1', name: '郭老師', twoFactor: true }];
    await mount(d);
    for (const n of ['新名單', '今天要聯繫', '可以結案的班', '寄信', '資料庫備份', '管理員帳號的兩步驟驗證', 'AI 小幫手']) expect(card(n)).toHaveAttribute('data-tone', 'ok');
  });

  it('寄信：沒設定是提醒（琥珀）；有失敗是錯誤（紅），顯示最近一次錯誤', async () => {
    const d = base(); d.mail = { configured: false, last7d: 0, lastAt: null, lastError: null };
    await mount(d);
    expect(card('寄信')).toHaveAttribute('data-tone', 'warn');
    expect(card('寄信')).toHaveTextContent('尚未設定寄信');
  });
  it('寄信有失敗：紅色、最近一次的錯誤', async () => {
    const d = base(); d.mail = { configured: true, last7d: 4, lastAt: '2026-12-20T01:00:00.000Z', lastError: '550 （Email） mailbox full' };
    await mount(d);
    expect(card('寄信')).toHaveAttribute('data-tone', 'error');
    expect(card('寄信')).toHaveTextContent('4封近 7 天寄失敗');
    expect(card('寄信')).toHaveTextContent('mailbox full');
  });

  it('備份：超過 26 小時沒備份、或異地上傳失敗 → 錯誤（紅）；沒設定異地 → 提醒；還沒有紀錄 → 提醒並說明', async () => {
    const d = base(); d.backup = { ...d.backup, stale: true, ageHours: 40 };
    await mount(d);
    expect(card('資料庫備份')).toHaveAttribute('data-tone', 'error');
    expect(card('資料庫備份')).toHaveTextContent('超過 26 小時沒備份');
  });
  it('備份：異地上傳失敗是錯誤', async () => {
    const d = base(); d.backup = { ...d.backup, offsite: 'failed' };
    await mount(d);
    expect(card('資料庫備份')).toHaveAttribute('data-tone', 'error');
    expect(card('資料庫備份')).toHaveTextContent('上傳失敗');
  });
  it('備份：沒設定異地副本是提醒', async () => {
    const d = base(); d.backup = { ...d.backup, offsite: 'not_configured' };
    await mount(d);
    expect(card('資料庫備份')).toHaveAttribute('data-tone', 'warn');
    expect(card('資料庫備份')).toHaveTextContent('沒有設定');
  });
  it('備份：新版剛部署、還沒有紀錄：提醒並說明怎麼產生，不是誤報失敗', async () => {
    const d = base(); d.backup = { known: false, reason: 'no_file' };
    await mount(d);
    expect(card('資料庫備份')).toHaveAttribute('data-tone', 'warn');
    expect(card('資料庫備份')).toHaveTextContent('還沒有備份紀錄');
    expect(card('資料庫備份')).toHaveTextContent('bash deploy/backup.sh');
  });

  it('兩步驟驗證：列出每位管理員的狀態；有人沒開就提醒並指出怎麼開', async () => {
    await mount();
    const c = card('管理員帳號的兩步驟驗證');
    expect(c).toHaveAttribute('data-tone', 'warn');
    expect(c).toHaveTextContent('郭老師：已啟用');
    expect(c).toHaveTextContent('助理：未啟用');
    expect(c).toHaveTextContent('TOTP_ENC_KEY');
  });

  it('AI 小幫手：沒設定金鑰是提醒；連續失敗是錯誤；失敗後已恢復顯示「之後已恢復」', async () => {
    const d = base(); d.ai = { configured: false, lastSuccess: null, lastFailure: null, consecutiveFailures: 0 };
    await mount(d);
    expect(card('AI 小幫手')).toHaveAttribute('data-tone', 'warn');
  });
  it('AI 小幫手：連續失敗是錯誤（紅），顯示原因與狀態碼', async () => {
    const d = base(); d.ai = { configured: true, lastSuccess: null, lastFailure: { at: '2026-12-20T05:00:00.000Z', kind: 'auth', status: 401 }, consecutiveFailures: 3 };
    await mount(d);
    expect(card('AI 小幫手')).toHaveAttribute('data-tone', 'error');
    expect(card('AI 小幫手')).toHaveTextContent('auth・HTTP 401');
    expect(card('AI 小幫手')).toHaveTextContent('連續失敗 3 次');
  });
  it('AI 小幫手：失敗過但已恢復（連續失敗 0）不是錯誤', async () => {
    const d = base(); d.ai = { configured: true, lastSuccess: { at: '2026-12-20T05:30:00.000Z' }, lastFailure: { at: '2026-12-20T05:00:00.000Z', kind: 'timeout', status: null }, consecutiveFailures: 0 };
    await mount(d);
    expect(card('AI 小幫手')).toHaveAttribute('data-tone', 'ok');
    expect(card('AI 小幫手')).toHaveTextContent('之後已恢復');
  });

  it('載入失敗：顯示錯誤訊息', async () => {
    m.adminWorkbench.mockRejectedValue(new Error('伺服器忙線'));
    render(<AdminWorkbench onGoto={() => {}} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('伺服器忙線');
  });

  it('頁面上沒有任何密鑰或 Email 欄位被渲染（只有名稱與狀態）', async () => {
    await mount();
    await waitFor(() => expect(card('管理員帳號的兩步驟驗證')).toBeInTheDocument());
    expect(document.body.textContent).not.toMatch(/@|secret|passwordHash/);
  });
});
