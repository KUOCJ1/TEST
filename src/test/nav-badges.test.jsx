import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { computeNavBadges, badgeText, navLabel } from '../survey/utils/navBadges';
import NavBadge from '../survey/components/NavBadge';

// 導覽列的待辦數字：只算真的要去處理的事。

const DAY = 864e5;
const now = Date.UTC(2026, 11, 1);
const group = (id, extra = {}) => ({ id, assessmentId: 'leadership-9d', phase: 'in_progress', startDate: new Date(now - 60 * DAY).toISOString(), endDate: null, ...extra });
const self = (groupId, phase, daysAgo) => ({ id: `${groupId}-${phase}`, assessmentId: 'leadership-9d', raterType: 'self', groupId, phase, createdAt: new Date(now - daysAgo * DAY).toISOString() });

describe('computeNavBadges', () => {
  it('沒有任何待辦：全部是 0', () => {
    expect(computeNavBadges({ now })).toEqual({ home: 0, '360': 0, learning: 0 });
  });

  it('評量：課前還沒做、課後已到期、班級邀請都算；課後還沒到期不算', () => {
    const b = computeNavBadges({
      now,
      myGroups: [group('g1'), group('g2'), group('g3')],
      mySubmissions: [self('g2', 'pre', 30), self('g3', 'pre', 3)],
      groupInvites: [{ id: 'i1' }],
    });
    // g1 課前未做 1 ＋ g2 課後已到期（課前滿 21 天）1 ＋ g3 課後未到期 0 ＋ 邀請 1
    expect(b.home).toBe(3);
  });

  it('360°：同學裡還沒評過的人數', () => {
    const b = computeNavBadges({
      now,
      assessments: [{ id: 'leadership-9d' }], myGroups: [group('g1', { phase: 'closed' })],
      groupMembers: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
      mySubmissions: [{ id: 'x', assessmentId: 'leadership-9d', raterType: 'peer', rateeId: 'a' }],
    });
    expect(b['360']).toBe(2);
    // 班級的評量不支援 360°：沒有要評的人
    expect(computeNavBadges({ now, assessments: [{ id: 'leadership-9d' }], myGroups: [group('g1', { phase: 'closed', assessmentId: 'ai-competency' })], groupMembers: [{ id: 'a' }] })['360']).toBe(0);
  });

  it('學習：本週微練習未做、待填反思、檢視日已到的目標；進行中但還沒到檢視日的目標不算', () => {
    const b = computeNavBadges({
      now,
      practice: { active: true, currentWeek: 2, weeks: [{ week: 1, doneAt: 'x' }, { week: 2, doneAt: null }] },
      reflectionsPending: 2,
      goals: [
        { id: 'g1', reviewDate: new Date(now - DAY).toISOString() },
        { id: 'g2', reviewDate: new Date(now + 7 * DAY).toISOString() },
        { id: 'g3', reviewDate: new Date(now - DAY).toISOString(), achievedAt: 'x' },
      ],
    });
    expect(b.learning).toBe(1 + 2 + 1);
  });
});

describe('顯示', () => {
  it('超過 9 顯示 9+；0 不顯示徽章', () => {
    expect(badgeText(3)).toBe('3');
    expect(badgeText(12)).toBe('9+');
    const { container, rerender } = render(<NavBadge count={0} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<NavBadge count={12} />);
    expect(container.textContent).toBe('9+');
  });
  it('按鈕名稱帶待辦數（螢幕閱讀器聽得到）', () => {
    expect(navLabel('360° 評測', 3)).toBe('360° 評測，3 項待辦');
    expect(navLabel('我的學習', 0)).toBe('我的學習');
  });
});
