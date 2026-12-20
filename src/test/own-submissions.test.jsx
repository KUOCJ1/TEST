import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import UserDashboard from '../survey/dashboard/UserDashboard';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { getAssessment } from '../survey/data/assessments/index.js';
import { buildResult } from '../survey/utils/scoring';
import { isSelf, selfSubmissions, ratingsOfOthers } from '../survey/utils/ownSubmissions.js';
import { computeNextStep } from '../survey/utils/nextStep.js';

// 學員同時有 1 筆自評、2 筆「評別人」的他評。他評比較新、排在最前面——
// 這正是 GET /submissions/me 回傳的樣子（新的在前），也是修正前「我的分析」變成別人結果的條件。

function answersAll(config, value) {
  const a = {};
  config.DIMENSIONS.forEach((d) => d.questions.forEach((q) => { a[q.id] = value; }));
  return a;
}

function fixture(assessmentId) {
  const config = getAssessment(assessmentId);
  const self = { id: 'self1', assessmentId, phase: 'pre', raterType: 'self', userId: 'u1', rateeId: 'u1', createdAt: '2026-01-01T00:00:00Z', result: buildResult(answersAll(config, 2), config) };
  const other1 = { id: 'o1', assessmentId, phase: 'pre', raterType: 'peer', userId: 'u1', rateeId: 'u2', createdAt: '2026-03-02T00:00:00Z', result: buildResult(answersAll(config, 5), config) };
  const other2 = { id: 'o2', assessmentId, phase: 'pre', raterType: 'manager', userId: 'u1', rateeId: 'u3', createdAt: '2026-03-01T00:00:00Z', result: buildResult(answersAll(config, 4), config) };
  return { self, other1, other2, list: [other1, other2, self] };
}

let current;
vi.mock('../survey/api/client', () => ({
  api: {
    mySubmissions: async () => current.list,
    myGroups: async () => [],
    benchmark: async () => null,
    myGoals: async () => [],
    myPractice: async () => null,
    myReflections: async () => [],
    styleCompare: async () => ({ pairs: [], link: null }),
    learningResources: async () => [],
    myReadingList: async () => [],
    addToReadingList: async () => ({}),
    trackArticleClick: async () => {},
  },
}));

function renderDashboard(onResultLoad) {
  return render(
    <MemoryRouter>
      <ConfirmProvider>
        <UserDashboard user={{ id: 'u1', name: '小明' }} onTakeSurvey={() => {}} onResultLoad={onResultLoad} />
      </ConfirmProvider>
    </MemoryRouter>,
  );
}

describe('ownSubmissions：只有自評算「我的成績」', () => {
  it('raterType 沒填視為自評；他評不算', () => {
    expect(isSelf({})).toBe(true);
    expect(isSelf({ raterType: 'self' })).toBe(true);
    expect(isSelf({ raterType: 'peer' })).toBe(false);
    expect(selfSubmissions([{ id: 1 }, { id: 2, raterType: 'manager' }]).map((s) => s.id)).toEqual([1]);
    expect(ratingsOfOthers([{ id: 1 }, { id: 2, raterType: 'manager' }]).map((s) => s.id)).toEqual([2]);
    expect(selfSubmissions(null)).toEqual([]);
  });

  it('全站不再各寫一份「raterType ?? self」判斷（根因：各元件自己寫，漏濾）', () => {
    const files = import.meta.glob(['../**/*.{js,jsx}', '!../test/**', '!../**/ownSubmissions.js'], { query: '?raw', import: 'default', eager: true });
    const hits = Object.entries(files)
      .filter(([, text]) => /raterType \?\? 'self'\) ?[!=]==? ?'self'/.test(text))
      .map(([path]) => path);
    expect(Object.keys(files).length).toBeGreaterThan(50);
    expect(hits).toEqual([]);
  });
});

describe.each(['disc', 'ai-competency'])('「我的分析」× %s：1 筆自評＋2 筆他評', (assessmentId) => {
  beforeEach(() => { current = fixture(assessmentId); });

  it('給小幫手的結果與畫面都只用那 1 筆自評', async () => {
    const onResultLoad = vi.fn();
    renderDashboard(onResultLoad);
    await waitFor(() => expect(onResultLoad).toHaveBeenCalled());
    // 只會用自評的結果，從頭到尾沒有被他評蓋掉。
    expect(onResultLoad.mock.calls.every(([r]) => r === current.self.result)).toBe(true);
    expect(onResultLoad.mock.calls.some(([r]) => r === current.other1.result || r === current.other2.result)).toBe(false);
    // 畫面也不能把他評算進歷次作答（共 3 次）。
    expect(screen.queryByText(/共\s*3\s*次/)).not.toBeInTheDocument();
  });

  it('只評過別人、沒有自己的結果時，下一步不會把他評當成自己的報告', () => {
    const onlyOthers = [current.other1, current.other2];
    const step = computeNextStep({
      assessments: [{ id: assessmentId, enabled: true }],
      mySubmissions: onlyOthers, myGroups: [], groupMembers: [], goals: [],
    });
    expect(step.kind).not.toBe('view-report');
    // 有自評時才導去看報告，而且是自評那一筆。
    const withSelf = computeNextStep({
      assessments: [{ id: assessmentId, enabled: true }],
      mySubmissions: current.list, myGroups: [], groupMembers: [], goals: [],
    });
    expect(withSelf.kind).toBe('view-report');
    expect(withSelf.assessmentId).toBe(assessmentId);
  });
});
