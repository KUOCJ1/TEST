import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { LearningContext, learningFromGroup, DEFAULT_LEARNING } from '../survey/learning/learningContext';
import LearningScope from '../survey/learning/LearningScope';
import ResultPanel from '../survey/components/ResultPanel';
import LearningOptionsCard from '../survey/coach/LearningOptionsCard';
import { noGuard } from '../survey/hooks/useUnsavedGuard';
import { getAssessment } from '../survey/data/assessments/index.js';
import { buildResult } from '../survey/utils/scoring';
import { DEFAULT_LEARNING as SERVER_DEFAULT } from '../../server/src/lib/learningOptions.js';
import { api } from '../survey/api/client';

vi.mock('../survey/api/client', () => ({
  api: {
    learningOptions: vi.fn(), learningResources: vi.fn(), myReadingList: vi.fn(), myGoals: vi.fn(), myPractice: vi.fn(), updateGroup: vi.fn(),
  },
}));

const config = getAssessment('ai-competency');
const answers = Object.fromEntries(config.DIMENSIONS.flatMap((d) => d.questions).map((q) => [q.id, 3]));
const result = buildResult(answers, config);
const show = (options, extra = {}) => render(
  <LearningContext.Provider value={{ options: { ...DEFAULT_LEARNING, ...options }, materials: extra.materials ?? [], submissionId: 's1' }}>
    <ResultPanel result={result} onRetake={() => {}} onCopy={() => {}} />
  </LearningContext.Provider>,
);

beforeEach(() => {
  vi.clearAllMocks();
  api.learningResources.mockResolvedValue([{ dimensionId: config.DIMENSIONS[0].id, articles: [{ title: '第二大腦文章', url: 'https://b.example/1' }] }]);
  api.myReadingList.mockResolvedValue([]); api.myGoals.mockResolvedValue([]); api.myPractice.mockResolvedValue(null);
});

describe('學習發展方式（S1）', () => {
  it('前後端預設一致', () => { expect(DEFAULT_LEARNING).toEqual(SERVER_DEFAULT); });

  it('預設：選一件事、微練習都在，並查第二大腦', async () => {
    show({});
    expect(await screen.findByLabelText('選一件事')).toBeInTheDocument();
    expect(await screen.findByLabelText('四週微練習')).toBeInTheDocument();
    await waitFor(() => expect(api.learningResources).toHaveBeenCalled());
  });

  it('全部關閉：都不出現，也不查第二大腦；報告照常', async () => {
    show({ reading: false, practice: false, goals: false });
    await waitFor(() => expect(api.myPractice).toHaveBeenCalled());
    expect(screen.queryByLabelText('選一件事')).toBeNull();
    expect(screen.queryByLabelText('四週微練習')).toBeNull();
    expect(screen.queryByText('發展活動建議')).toBeNull();
    expect(screen.queryByText(/訂成目標/)).toBeNull();
    expect(api.learningResources).not.toHaveBeenCalled();
    expect(screen.getAllByText('各構面分數明細')[0]).toBeInTheDocument();
  });

  it('關閉後，既有目標仍可回報、進行中的練習仍看得到', async () => {
    api.myGoals.mockResolvedValue([{ id: 'g', text: '舊目標', actions: [], achievedAt: null }]);
    api.myPractice.mockResolvedValue({ active: true, dimensionName: '構面', currentWeek: 1, weeks: [{ week: 1, task: '練習一', doneAt: null }] });
    show({ practice: false, goals: false });
    expect(await screen.findByText(/目標：舊目標/)).toBeInTheDocument();
    expect(await screen.findByText(/練習一/)).toBeInTheDocument();
  });

  it('自備教材：勾選才出現，連結在新分頁開啟', () => {
    const materials = [{ id: 'm1', title: '我的講義', url: 'https://c.example/a', note: '先看第一章', dimensionId: null }];
    const { unmount } = show({ materials: true }, { materials });
    const a = screen.getByRole('link', { name: /我的講義/ });
    expect(a).toHaveAttribute('href', 'https://c.example/a'); expect(a).toHaveAttribute('rel', expect.stringContaining('noopener'));
    unmount();
    show({ materials: false }, { materials });
    expect(screen.queryByText('我的講義')).toBeNull();
    expect(learningFromGroup({ materials }).materials).toEqual([]);
  });

  it('LearningScope：載入前不顯示、不查第二大腦；查詢失敗用預設', async () => {
    let resolve; api.learningOptions.mockReturnValue(new Promise((r) => { resolve = r; }));
    render(<LearningScope submissionId="s1"><ResultPanel result={result} onRetake={() => {}} onCopy={() => {}} /></LearningScope>);
    await waitFor(() => expect(api.learningOptions).toHaveBeenCalledWith({ assessmentId: null, submissionId: 's1' }));
    expect(api.learningResources).not.toHaveBeenCalled();
    resolve({ options: { ...DEFAULT_LEARNING, reading: false }, materials: [] });
    expect(await screen.findByLabelText('選一件事')).toBeInTheDocument();
    expect(api.learningResources).not.toHaveBeenCalled();
  });

  it('教練設定卡：勾選即存；教材要按儲存', async () => {
    const group = { id: 'g1', assessmentId: 'ai-competency', learningOptions: { ...DEFAULT_LEARNING, materials: true }, materials: [] };
    api.updateGroup.mockImplementation(async (_id, p) => ({ ...group, ...p, learningOptions: { ...group.learningOptions, ...p.learningOptions } }));
    render(<LearningOptionsCard group={group} onGroupUpdated={() => {}} showToast={() => {}} guard={noGuard} />);
    fireEvent.click(screen.getByRole('checkbox', { name: /延伸閱讀/ }));
    await waitFor(() => expect(api.updateGroup).toHaveBeenCalledWith('g1', { learningOptions: { reading: false } }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /延伸閱讀/ })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '新增教材' }));
    fireEvent.change(screen.getByLabelText('第 1 筆標題'), { target: { value: '講義' } });
    fireEvent.change(screen.getByLabelText('第 1 筆連結'), { target: { value: 'https://a.example' } });
    fireEvent.click(screen.getByRole('button', { name: '儲存教材' }));
    await waitFor(() => expect(api.updateGroup).toHaveBeenLastCalledWith('g1', { materials: [{ title: '講義', url: 'https://a.example', note: '', dimensionId: null }] }));
  });
});
