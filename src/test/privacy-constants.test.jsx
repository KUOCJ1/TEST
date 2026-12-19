import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MIN_GROUP } from '../survey/utils/privacyThreshold.js';
import { MIN_CLASSROOM } from '../survey/utils/classroom.js';
import { GROUP_MIN } from '../survey/utils/coverage360.js';
import { MIN_GROUP_SHOWN, MIN_OTHERS_SHOWN } from '../survey/utils/report360.js';
import { MIN_PAIRED } from '../survey/utils/groupSummary.js';
import { MIN_PULSE_RATERS } from '../survey/utils/pulse.js';
import { RATER_TARGET } from '../survey/data/assessments/leadership-compass.js';
import { MIN_GROUP as SERVER_MIN_GROUP } from '../../server/src/lib/privacyThreshold.js';
import { MIN_GROUP_SHOWN as S_SHOWN, MIN_OTHERS_SHOWN as S_OTHERS } from '../../server/src/lib/raterComments.js';
import { MIN_N as S_GOAL_N } from '../../server/src/lib/goalActivity.js';
import { MIN_RATINGS_SHOWN } from '../../server/src/lib/coaching.js';
import { MIN_RATERS } from '../../server/src/lib/compassPrivacy.js';
import { MIN_N as S_COURSE_N } from '../../server/src/lib/courseSurvey.js';
import CohortCompare from '../survey/coach/CohortCompare.jsx';
import { buildResult } from '../survey/utils/scoring.js';
import { getAssessment } from '../survey/data/assessments/index.js';

// A1：全站「人數太少不顯示」的門檻只有一個來源（前端、後端各一份，值必須相同）。
describe('隱私門檻常數', () => {
  it('前後端的每一個門檻都等於 MIN_GROUP（3）', () => {
    expect(MIN_GROUP).toBe(3);
    expect(SERVER_MIN_GROUP).toBe(MIN_GROUP);
    for (const v of [MIN_CLASSROOM, GROUP_MIN, MIN_GROUP_SHOWN, MIN_OTHERS_SHOWN, MIN_PAIRED, MIN_PULSE_RATERS, RATER_TARGET.threshold]) expect(v).toBe(MIN_GROUP);
    for (const v of [S_SHOWN, S_OTHERS, S_GOAL_N, MIN_RATINGS_SHOWN, MIN_RATERS, S_COURSE_N]) expect(v).toBe(SERVER_MIN_GROUP);
  });
});

// 梯次比較：任一梯次完成人數不足時，不顯示平均與比較圖。
const cfg = getAssessment('ai-competency');
const res = (v) => buildResult(Object.fromEntries(cfg.ALL_QUESTIONS.map((q) => [q.id, v])), cfg);
const subsFor = (n) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, userId: `u${i}`, userName: `學員${i}`, assessmentId: 'ai-competency', raterType: 'self', phase: 'pre', createdAt: `2026-11-0${i + 1}T00:00:00Z`, result: res(3 + (i % 2)) }));
const getGroup = vi.fn();
vi.mock('../survey/api/client', () => ({ api: { getGroup: (id) => getGroup(id) } }));

describe('CohortCompare 的隱私門檻', () => {
  const groups = [{ id: 'ga', name: '梯次甲', assessmentId: 'ai-competency' }, { id: 'gb', name: '梯次乙', assessmentId: 'ai-competency' }];
  const run = async (na, nb) => {
    getGroup.mockImplementation((id) => Promise.resolve({ group: groups.find((g) => g.id === id), submissions: subsFor(id === 'ga' ? na : nb) }));
    render(<CohortCompare groups={groups} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText('梯次 A'), { target: { value: 'ga' } });
    fireEvent.change(screen.getByLabelText('梯次 B'), { target: { value: 'gb' } });
    fireEvent.click(screen.getByRole('button', { name: '開始比較' }));
    await screen.findAllByText(/ 人作答/);
    return document.body.textContent;
  };
  for (const n of [1, 2]) {
    it(`其中一個梯次只有 ${n} 人作答：那一邊不顯示平均，也沒有比較圖與落點分布`, async () => {
      const t = await run(n, 4);
      expect(t).toContain('完成人數少於 3 位');
      expect(t.match(/平均總分/g) ?? []).toHaveLength(1); // 只有達門檻的那一邊顯示
      expect(t).not.toContain('落點分布');
      expect(t).toContain('不顯示兩個梯次的比較圖');
    });
  }
  it('兩個梯次都 ≥ 3 人：照常顯示', async () => {
    const t = await run(3, 4);
    expect(t).toContain('平均總分');
    expect(t).toContain('落點分布');
    expect(t).not.toContain('完成人數少於 3 位');
  });
});
