import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import AdminDashboard from '../survey/admin/AdminDashboard.jsx';

// D2：管理後台分頁分四組；目前分頁放在網址 ?tab=。各分頁本身用替身（這裡只測外框、分組與網址）。
const mobileFlag = vi.hoisted(() => ({ value: false }));
vi.mock('../survey/hooks/useIsMobile', () => ({ useIsMobile: () => mobileFlag.value }));
vi.mock('../survey/api/client', () => ({
  api: {
    adminOverview: () => Promise.resolve({ users: [], submissions: [] }),
    adminAssessments: () => Promise.resolve([{ id: 'a', name: 'AI 職能', enabled: true }]),
    coachGroups: () => Promise.resolve([]),
    health: () => Promise.resolve({ version: null }),
    toggleAssessment: vi.fn(),
  },
}));
vi.mock('../survey/admin/AnalyticsTab', () => ({ default: () => <div data-testid="tab-body">各評量統計內容</div> }));
vi.mock('../survey/admin/UsersTab', () => ({ default: () => <div data-testid="tab-body">用戶管理內容</div> }));
vi.mock('../survey/admin/GroupsTab', () => ({ default: () => <div data-testid="tab-body">班別與發佈內容</div> }));
vi.mock('../survey/admin/SystemStatusTab', () => ({ default: () => <div data-testid="tab-body">系統狀態內容</div> }));
vi.mock('../survey/admin/ContentEditorTab', () => ({ default: () => <div data-testid="tab-body">題庫內容內容</div> }));
vi.mock('../survey/admin/AuditLogTab', () => ({ default: () => <div data-testid="tab-body">稽核紀錄內容</div> }));
vi.mock('../survey/admin/AiOperatorTab', () => ({ default: () => <div data-testid="tab-body">AI 營運員內容</div> }));
vi.mock('../survey/admin/RaterRevealTab', () => ({ default: () => <div data-testid="tab-body">身分還原內容</div> }));
vi.mock('../survey/admin/FunnelTab', () => ({ default: () => <div data-testid="tab-body">名單內容</div> }));
vi.mock('../survey/admin/ProjectTemplatesTab', () => ({ default: () => <div data-testid="tab-body">專案範本內容</div> }));
vi.mock('../survey/admin/AdminWorkbench', () => ({ default: ({ onGoto }) => <div data-testid="tab-body">工作台內容<button type="button" onClick={() => onGoto('leads')}>去名單</button></div> }));
vi.mock('../survey/companyMaturity/CompanyMaturityTab', () => ({ default: () => <div data-testid="tab-body">企業成熟度內容</div> }));
vi.mock('../survey/analysis/QuickAnalysisTab', () => ({ default: () => <div data-testid="tab-body">班級分析內容</div> }));

const Where = () => { const l = useLocation(); return <p data-testid="where">{l.pathname}{l.search}</p>; };
const mount = async (url = '/admin') => {
  render(<MemoryRouter initialEntries={[url]}><AdminDashboard /><Where /></MemoryRouter>);
  await screen.findByRole('heading', { level: 2 });
};
beforeEach(() => { mobileFlag.value = false; });

const GROUPS = { groups: ['班別與發佈', '班級分析', '專案範本'], leads: ['名單', '企業成熟度'], analytics: ['各評量統計', '題庫內容', '批次上傳'], users: ['用戶管理', 'AI 營運員', '身分還原', '稽核紀錄', '系統狀態'] };
const names = () => within(screen.getByRole('navigation', { name: '管理功能' })).getAllByRole('button').map((b) => b.textContent);

describe('管理後台：分組與網址', () => {
  it.each(Object.entries(GROUPS))('?tab=%s：頁面內只列同一組的分頁', async (tab, tabs) => {
    await mount(`/admin?tab=${tab}`);
    expect(names()).toEqual(tabs);
  });

  it('沒帶 ?tab= 或不認得的值：預設「工作台」（單獨一組，沒有分頁列）', async () => {
    await mount('/admin');
    expect(screen.getByTestId('tab-body')).toHaveTextContent('工作台內容');
    expect(screen.queryByRole('navigation', { name: '管理功能' })).toBeNull();
  });
  it('不認得的 tab 值也回到工作台', async () => {
    await mount('/admin?tab=nope');
    expect(screen.getByTestId('tab-body')).toHaveTextContent('工作台內容');
  });

  it('點分頁：網址帶上 ?tab=，內容切換；重新載入同一個網址仍在那一頁', async () => {
    await mount('/admin?tab=audit');
    fireEvent.click(within(screen.getByRole('navigation', { name: '管理功能' })).getByRole('button', { name: '用戶管理' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/admin?tab=users');
    expect(screen.getByTestId('tab-body')).toHaveTextContent('用戶管理內容');
  });
  it('直接開 ?tab=audit：就在稽核紀錄', async () => {
    await mount('/admin?tab=audit');
    expect(screen.getByTestId('tab-body')).toHaveTextContent('稽核紀錄內容');
    expect(within(screen.getByRole('navigation', { name: '管理功能' })).getByRole('button', { name: '稽核紀錄' })).toHaveAttribute('aria-current', 'page');
  });

  it('工作台的「前往」會切到對應分頁（網址跟著變）', async () => {
    await mount();
    fireEvent.click(screen.getByRole('button', { name: '去名單' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/admin?tab=leads');
    expect(screen.getByTestId('tab-body')).toHaveTextContent('名單內容');
  });

  it('每個分頁都有自己的一行說明', async () => {
    await mount('/admin?tab=leads');
    expect(screen.getByText(/一家公司一列/)).toBeInTheDocument();
  });

  it('手機和桌機用同一種分頁列', async () => {
    mobileFlag.value = true;
    await mount('/admin?tab=audit');
    expect(names()).toEqual(GROUPS.users);
  });
});
