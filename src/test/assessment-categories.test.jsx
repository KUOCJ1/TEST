import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { REGISTRY, getAssessment } from '../survey/data/assessments/index.js';
import { RETIRED_ASSESSMENTS } from '../survey/data/assessments/retired.js';
import { CATEGORIES } from '../survey/data/assessments/categories.js';
import { STANDALONE_BANKS } from '../survey/data/assessments/standalone.js';
import { groupByCategory } from '../survey/utils/assessmentGroups.js';
import AssessmentOptions from '../survey/components/AssessmentOptions';
import AssessmentSections from '../survey/components/AssessmentSections';
import AssessmentTogglePanel from '../survey/admin/AssessmentTogglePanel';
import ExtraAssessmentsCard from '../survey/coach/ExtraAssessmentsCard';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { api } from '../survey/api/client';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const labels = (gs) => gs.map((g) => g.label);
const item = (id, o = {}) => ({ id, name: getAssessment(id)?.NAME ?? id, enabled: true, ...o });

describe('題庫類別', () => {
  it('四個類別；每份題庫（含獨立題組、已下架）都在設定裡寫了有效的類別', () => {
    expect(CATEGORIES.map((c) => c.label)).toEqual(['AI 相關', '管理職能', '性格與性向', '組織與團隊']);
    const ids = CATEGORIES.map((c) => c.id);
    for (const b of [...Object.values(REGISTRY), ...Object.values(RETIRED_ASSESSMENTS), ...STANDALONE_BANKS]) expect(ids, b.ID).toContain(b.CATEGORY);
    expect(STANDALONE_BANKS.find((b) => b.ID === 'engagement').CATEGORY).toBe('organization');
  });
  it('依類別順序分組，空的類別不出現；已下架放最後，不混進原類別；沒有設定檔的歸「其他」', () => {
    const gs = groupByCategory([item('leadership-9d', { retired: true }), item('mystery'), item('disc'), item('leadership-compass'), item('ai-competency')]);
    expect(labels(gs)).toEqual(['AI 相關', '管理職能', '性格與性向', '其他', '已下架']);
    expect(gs.at(-1).items.map((a) => a.id)).toEqual(['leadership-9d']);
  });
});

describe('三個清單都依類別顯示', () => {
  it('下拉選單用分組標題；只有一類時不加標題', () => {
    const { container, rerender } = render(<select><AssessmentOptions items={[item('disc'), item('ai-competency')]} /></select>);
    expect([...container.querySelectorAll('optgroup')].map((g) => g.label)).toEqual(['AI 相關', '性格與性向']);
    rerender(<select><AssessmentOptions items={[item('disc')]} /></select>); expect(container.querySelector('optgroup')).toBeNull(); expect(screen.getByRole('option')).toHaveValue('disc');
  });
  it('學員：班級指定的先列，其他依類別；企業題組放進 AI 相關', () => {
    render(<AssessmentSections assigned={[item('disc')]} others={[item('archetype'), item('ai-competency')]} renderCard={(a) => <p key={a.id}>{a.name}</p>} aiExtra={<p>企業題組</p>} />);
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['班級指定', 'AI 相關', '性格與性向']);
    expect(within(screen.getByRole('region', { name: 'AI 相關' })).getByText('企業題組')).toBeInTheDocument();
  });
  it('學員：只有一組時不加標題；沒有 AI 類時企業題組仍在最後', () => {
    render(<AssessmentSections assigned={[]} others={[item('disc')]} renderCard={(a) => <p key={a.id}>{a.name}</p>} aiExtra={<p>企業題組</p>} />);
    expect(screen.queryByRole('heading')).toBeNull(); expect(screen.getByText('企業題組')).toBeInTheDocument();
  });
  it('管理後台：依類別列開關，獨立題組只說明在哪裡管理，已下架沒有開關', () => {
    render(<AssessmentTogglePanel assessments={[item('ai-competency'), item('leadership-9d', { enabled: false, retired: true })]} busy={false} error="" onToggle={vi.fn()} />);
    const ai = screen.getByRole('group', { name: 'AI 相關' }); expect(within(ai).getByRole('button', { name: '啟用中' })).toBeInTheDocument(); expect(within(ai).getByText('企業 AI 成熟度評測')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: '組織與團隊' })).getByText('敬業度調查')).toBeInTheDocument();
    const old = screen.getByRole('group', { name: '已下架' }); expect(within(old).queryByRole('button')).toBeNull();
  });
  it('教練附加問卷也分組', async () => {
    vi.spyOn(api, 'assessments').mockResolvedValue([item('disc', { attachable: true }), item('ai-competency', { attachable: true })]);
    render(<ConfirmProvider><ExtraAssessmentsCard group={{ id: 'g', assessmentId: 'leadership-compass' }} onGroupUpdated={vi.fn()} /></ConfirmProvider>);
    await waitFor(() => expect(screen.getByRole('group', { name: 'AI 相關' })).toBeInTheDocument()); expect(screen.getByRole('group', { name: '性格與性向' })).toBeInTheDocument();
  });
});
