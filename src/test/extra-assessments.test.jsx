import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AssessmentCard from '../survey/components/AssessmentCard.jsx';
import ExtraAssessmentsCard from '../survey/coach/ExtraAssessmentsCard.jsx';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';

const m = vi.hoisted(() => ({ assessments: vi.fn(), updateGroup: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api: m }));
vi.mock('../survey/trial/useIsTrial', () => ({ useIsTrial: () => false }));
beforeEach(() => { m.assessments.mockReset(); m.updateGroup.mockReset(); });

const latest = { createdAt: '2026-01-02T00:00:00Z', result: { total: 80, maxScore: 160, level: { label: 'x' } } };
const card = (assessment, latestSubmission) => {
  const onStart = vi.fn();
  render(<AssessmentCard assessment={{ id: 'disc', name: 'DISC', ...assessment }} latestSubmission={latestSubmission} onStart={onStart} onViewAnalysis={vi.fn()} />);
  return onStart;
};

describe('附加問卷：學員卡片', () => {
  it('班級指定、以前自己做過：說明教練看得到這次、看不到之前的，主要按鈕是開始作答', () => {
    const onStart = card({ requestedBy: ['甲班'] }, latest);
    expect(screen.getByText(/「甲班」請你做這份問卷，教練看得到這次的結果/)).toHaveTextContent('之前自己做的結果不會提供給教練');
    fireEvent.click(screen.getByRole('button', { name: '開始作答' }));
    expect(onStart).toHaveBeenCalledWith('disc');
    expect(screen.getByRole('button', { name: '查看之前的分析' })).toBeInTheDocument();
  });
  it('沒有班級指定時維持原樣', () => {
    card({}, latest);
    expect(screen.queryByText(/教練看得到/)).toBeNull();
    expect(screen.getByRole('button', { name: '查看分析' })).toBeInTheDocument();
  });
});

describe('附加問卷：教練設定', () => {
  const list = [{ id: 'ai-competency', name: 'AI 職能', attachable: true }, { id: 'disc', name: 'DISC', attachable: true }, { id: 'leadership-compass', name: '羅盤' }];
  it('只列可附加的、不含主要評量；勾選時保留課後問卷', async () => {
    m.assessments.mockResolvedValue(list);
    m.updateGroup.mockResolvedValue({ id: 'g1' });
    render(<ConfirmProvider><ExtraAssessmentsCard group={{ id: 'g1', assessmentId: 'ai-competency', extraAssessmentIds: ['ai-course-post'] }} onGroupUpdated={vi.fn()} /></ConfirmProvider>);
    const box = await screen.findByRole('checkbox', { name: 'DISC' });
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    fireEvent.click(box);
    await waitFor(() => expect(m.updateGroup).toHaveBeenCalledWith('g1', { extraAssessmentIds: ['ai-course-post', 'disc'] }));
  });
});
