import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { getAssessment } from '../survey/data/assessments/index.js';
import { buildResult } from '../survey/utils/scoring.js';
import { DEVELOPMENT_ACTIVITIES, ACTIVITY_TYPES, activitiesFor, focusSubsWithActivities } from '../survey/data/development-activities';
import DevelopmentActivities from '../survey/components/DevelopmentActivities';

// 發展活動庫（Sprint 45）：每個子能力都有三種學習方式的活動；結果頁列焦點構面裡最低的兩個子能力。

describe('活動庫內容', () => {
  it('L9D 與八大構面的每個子能力都有做中學、向人學、自己學各一個活動', () => {
    for (const id of ['leadership-9d', 'leadership-360-70']) {
      for (const d of getAssessment(id).DIMENSIONS) {
        for (const s of d.subDimensions) {
          const a = DEVELOPMENT_ACTIVITIES[s.id];
          expect(a, `${id}/${s.id}`).toBeTruthy();
          for (const t of Object.keys(ACTIVITY_TYPES)) expect(a[t]?.length, `${s.id}.${t}`).toBeGreaterThan(10);
        }
      }
    }
  });
  it('activitiesFor 依固定順序回傳；沒有資料回空陣列', () => {
    expect(activitiesFor('listening').map((a) => a.type)).toEqual(['work', 'people', 'learn']);
    expect(activitiesFor('no-such-sub')).toEqual([]);
  });
  it('焦點構面裡分數最低的兩個子能力', () => {
    const dim = { subs: [{ id: 'listening', average: 3.2 }, { id: 'processing', average: 2.5 }, { id: 'expressing', average: 4 }] };
    expect(focusSubsWithActivities(dim).map((s) => s.id)).toEqual(['processing', 'listening']);
    expect(focusSubsWithActivities(null)).toEqual([]);
  });
});

describe('結果頁的發展活動建議', () => {
  const l9d = getAssessment('leadership-9d');
  // 溝通力全部 2 分（焦點），其他 4 分；反向題給 4 → 有效分 2
  const l9dResult = buildResult(Object.fromEntries(l9d.DIMENSIONS.flatMap((d) => d.questions.map((q) => {
    const v = d.id === 'communication' ? 2 : 4;
    return [q.id, q.reversed ? 6 - v : v];
  }))), l9d);

  it('L9D：收在「發展活動建議」裡，展開後看到焦點構面的子能力與三種活動，可訂成目標', () => {
    render(<DevelopmentActivities result={l9dResult} />);
    const btn = screen.getByRole('button', { name: /發展活動建議/ });
    expect(btn).toHaveTextContent('溝通力');
    fireEvent.click(btn);
    expect(screen.getAllByText('做中學').length).toBe(2);
    expect(screen.getAllByRole('button', { name: /訂成目標/ }).length).toBe(6);
  });
  it('唯讀（教練看學員）不顯示「訂成目標」', () => {
    render(<DevelopmentActivities result={l9dResult} readOnly />);
    fireEvent.click(screen.getByRole('button', { name: /發展活動建議/ }));
    expect(screen.queryByRole('button', { name: /訂成目標/ })).toBeNull();
  });
  it('沒有子能力的評量（DISC）不顯示', () => {
    const disc = getAssessment('disc');
    const r = buildResult(Object.fromEntries(disc.ALL_QUESTIONS.map((q) => [q.id, 3])), disc);
    const { container } = render(<DevelopmentActivities result={r} />);
    expect(container).toBeEmptyDOMElement();
  });
});
