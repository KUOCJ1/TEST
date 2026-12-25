import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AdminDashboard from '../survey/admin/AdminDashboard';
import ArchivedGroupsSection from '../survey/admin/ArchivedGroupsSection';
import LearningResourceStatsPanel from '../survey/admin/LearningResourceStatsPanel';
import ProjectTemplatesTab from '../survey/admin/ProjectTemplatesTab';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { ToastProvider } from '../survey/components/Toast';
import { displayNameOf, getAssessment, isHiddenAssessment } from '../survey/data/assessments/index.js';
import { registerSampleBanks, unregisterSampleBanks } from './fixtures/sample-banks.js';

// WO-04b：兩份已下架題庫（權利屬於他人）在所有介面都不出現名稱；資料與作答不動。
const N9 = '經贏® 領導力九大構面行為評量', N70 = '經贏® 領導力八大構面行為評量（70 題）';
const LIST = [
  { id: 'leadership-9d', name: N9, enabled: false, retired: true }, { id: 'ai-competency', name: 'AI 全方位職能實戰課前評測', enabled: true },
  { id: 'leadership-360-70', name: N70, enabled: false, retired: true },
];
const DATA = {
  adminAssessments: LIST, adminOverview: { users: [], submissions: [{ id: 's', userId: 'u', assessmentId: 'leadership-9d', raterType: 'self', createdAt: '2026-11-01', result: { total: 1, maxScore: 2, percent: 50, dimensions: [], level: { badge: 'x' } } }] },
  coachGroups: [], health: {},
  adminArchivedGroups: [{ id: 'g', name: '示範班', assessmentId: 'leadership-9d', assessmentName: N9, memberCount: 2, archivedAt: '2026-12-20', archivedReason: 'retired_assessment', members: [] }],
  adminLearningResourceStats: [{ assessmentId: 'leadership-9d', dimensionId: 'd1', clicks: 3, saves: 1 }, { assessmentId: 'ai-competency', dimensionId: 'workflow', clicks: 3, saves: 1 }],
  adminProjectTemplates: [{ id: 't', name: '舊範本', clientName: '', assessmentId: 'leadership-360-70', extraAssessmentIds: [], stages: [] }],
};
vi.mock('../survey/api/client', () => ({ api: new Proxy({}, { get: (_, k) => () => Promise.resolve(DATA[k] ?? []) }) }));
vi.mock('../survey/content/useContent', () => ({ useContent: () => ({ reload: vi.fn() }) }));
const wrap = (ui, url = '/admin?tab=analytics') => render(<MemoryRouter initialEntries={[url]}><ToastProvider><ConfirmProvider>{ui}</ConfirmProvider></ToastProvider></MemoryRouter>);
const clean = () => expect(document.body.textContent).not.toMatch(/經贏|九大構面|八大構面|leadership-/);

describe('已下架題庫不出現在介面', () => {
  beforeAll(unregisterSampleBanks); afterAll(registerSampleBanks); afterEach(cleanup);
  it('旗標寫在 retired.js；名稱顯示成「已下架題庫」，設定仍保留原名供還原', () => {
    for (const id of ['leadership-9d', 'leadership-360-70']) { expect(isHiddenAssessment(id)).toBe(true); expect(displayNameOf(id)).toBe('已下架題庫'); expect(getAssessment(id).NAME).toMatch(/構面/); }
    expect(isHiddenAssessment('disc')).toBe(false); expect(displayNameOf('disc')).toBe('DISC 行為風格評測'); expect(displayNameOf('nope')).toBe('nope');
  });
  it('題庫啟用狀態、各評量統計：都不列出', async () => {
    wrap(<AdminDashboard />); await waitFor(() => expect(screen.getAllByText('AI 全方位職能實戰課前評測').length).toBeGreaterThan(1)); clean(); expect(screen.queryByRole('group', { name: '已下架' })).toBeNull();
  });
  it('封存班級：班級照列，題庫名稱不顯示', async () => {
    wrap(<ArchivedGroupsSection />); expect(await screen.findByText('示範班')).toBeInTheDocument(); expect(screen.getByText(/已下架題庫・2 人/)).toBeInTheDocument(); clean();
  });
  it('延伸閱讀統計、專案範本：不顯示名稱與代碼', async () => {
    wrap(<LearningResourceStatsPanel />); expect(await screen.findByText('AI 全方位職能實戰課前評測')).toBeInTheDocument(); clean(); cleanup();
    wrap(<ProjectTemplatesTab />); expect(await screen.findByText(/舊範本/)).toBeInTheDocument(); clean();
  });
});
