import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { findDrafts } from '../survey/utils/draftProgress.js';
import DraftResumeCard from '../survey/components/DraftResumeCard.jsx';

// 作答到一半離開：首頁要看得到「有一份作答進行中」並可一鍵繼續（答案只存在這台裝置）。
const ASSESSMENTS = [{ id: 'ai-competency', name: 'AI 職能' }, { id: 'disc', name: 'DISC' }];
const put = (k, v) => localStorage.setItem(k, JSON.stringify(v));
beforeEach(() => localStorage.clear());

describe('findDrafts', () => {
  it('找出自己的自評草稿，數出已答題數', () => {
    put('aiassess_draft_u1_ai-competency_v3', { q1: 4, q2: 5, q3: '' });
    expect(findDrafts('u1', ASSESSMENTS)).toEqual([
      expect.objectContaining({ assessmentId: 'ai-competency', assessmentName: 'AI 職能', raterType: 'self', rateeId: null, answered: 2 }),
    ]);
  });
  it('空草稿（重新開始後的 {}）與沒答題的不算', () => {
    put('aiassess_draft_u1_ai-competency_v3', {});
    put('aiassess_draft_u1_disc_v3', { q1: '' });
    expect(findDrafts('u1', ASSESSMENTS)).toEqual([]);
  });
  it('別人的草稿（共用電腦）與其他裝置偏好都不會被找出來', () => {
    put('aiassess_draft_u2_ai-competency_v3', { q1: 3 });
    put('aiassess_chat_u1', { a: 1 });
    expect(findDrafts('u1', ASSESSMENTS)).toEqual([]);
  });
  it('評測他人的草稿：帶出關係與受評者 id', () => {
    put('aiassess_draft_u1_ai-competency_peer_ratee-9_v3', { q1: 3 });
    expect(findDrafts('u1', ASSESSMENTS)).toEqual([
      expect.objectContaining({ raterType: 'peer', rateeId: 'ratee-9', assessmentId: 'ai-competency', answered: 1 }),
    ]);
  });
  it('已下架或不存在的評量不顯示；自評排在他評前面', () => {
    put('aiassess_draft_u1_leadership-9d_v3', { q1: 1 });
    put('aiassess_draft_u1_disc_manager_r2_v3', { q1: 1, q2: 2, q3: 3 });
    put('aiassess_draft_u1_ai-competency_v3', { q1: 1 });
    expect(findDrafts('u1', ASSESSMENTS).map((d) => d.raterType)).toEqual(['self', 'manager']);
  });
  it('localStorage 讀不到（隱私模式）不丟錯', () => {
    expect(findDrafts('u1', ASSESSMENTS, null)).toEqual([]);
    expect(findDrafts('', ASSESSMENTS)).toEqual([]);
  });
});

describe('DraftResumeCard', () => {
  it('沒有草稿時不顯示任何東西', () => {
    const { container } = render(<DraftResumeCard userId="u1" assessments={ASSESSMENTS} onResume={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
  it('有草稿：寫出評量名稱與已答題數，按「繼續作答」把那份草稿交給 onResume', () => {
    put('aiassess_draft_u1_ai-competency_v3', { q1: 4, q2: 5 });
    const onResume = vi.fn();
    render(<DraftResumeCard userId="u1" assessments={ASSESSMENTS} onResume={onResume} />);
    expect(screen.getByText('你有一份作答進行中：AI 職能')).toBeInTheDocument();
    expect(screen.getByText(/已作答 2 題/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '繼續作答' }));
    expect(onResume).toHaveBeenCalledWith(expect.objectContaining({ assessmentId: 'ai-competency', raterType: 'self' }));
  });
  it('評測他人的草稿：標明是評誰的身分', () => {
    put('aiassess_draft_u1_disc_subordinate_r2_v3', { q1: 2 });
    render(<DraftResumeCard userId="u1" assessments={ASSESSMENTS} onResume={() => {}} />);
    expect(screen.getByText('你有一份評測他人（部屬）的作答進行中：DISC')).toBeInTheDocument();
  });
});
