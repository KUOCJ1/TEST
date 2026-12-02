import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { planVisibility } from '../survey/utils/report360';
import { planVisibility as serverPlanVisibility } from '../../server/src/lib/raterComments.js';
import RaterOpenComments, { MAX_OPEN_COMMENT } from '../survey/components/RaterOpenComments';
import { ThreeSixtyReadView } from '../survey/components/MobileReportViews';
import { ThreeSixtyBody } from '../survey/components/ThreeSixtyReport';
import { build360Report } from '../survey/utils/report360';
import { getAssessment } from '../survey/data/assessments/index.js';
import { buildResult } from '../survey/utils/scoring.js';

// 360° 開放題（Sprint 46）。

describe('匿名規則：前端報告與伺服器開放題用同一套', () => {
  it('各種人數組合結果一致', () => {
    const range = [0, 1, 2, 3, 4];
    for (const m of range) for (const p of range) for (const s of range) {
      const counts = { manager: m, peer: p, subordinate: s };
      expect(serverPlanVisibility(counts), JSON.stringify(counts)).toEqual(planVisibility(counts));
    }
  });
});

function Harness() {
  const [v, setV] = useState({ keep: '', change: '' });
  return <RaterOpenComments value={v} onChange={setV} rateeName="王小明" />;
}

describe('他評作答頁的開放題', () => {
  it('兩題選填、有匿名提醒、超過字數會被截斷', () => {
    render(<Harness />);
    expect(screen.getByText(/不要寫出能辨認你是誰的內容/)).toBeInTheDocument();
    const keep = screen.getByLabelText(/「王小明」做得好、希望繼續的一件事/);
    fireEvent.change(keep, { target: { value: 'x'.repeat(MAX_OPEN_COMMENT + 50) } });
    expect(keep.value.length).toBe(MAX_OPEN_COMMENT);
    expect(screen.getByLabelText(/希望「王小明」開始或調整的一件事/)).toBeInTheDocument();
  });
});

describe('360° 報告顯示開放題', () => {
  const l9d = getAssessment('leadership-9d');
  const res = buildResult(Object.fromEntries(l9d.ALL_QUESTIONS.map((q) => [q.id, q.reversed ? 2 : 4])), l9d);
  const subs = [
    { id: 's', userId: 'u', rateeId: 'u', raterType: 'self', createdAt: '2026-12-01', result: res },
    ...['a', 'b', 'c'].map((id) => ({ id, userId: id, rateeId: 'u', raterType: 'peer', createdAt: '2026-12-01', result: res })),
  ];
  const base = build360Report(subs, l9d);
  const comments = [
    { type: 'peer', field: 'keep', text: '開會前一定寄議程' },
    { type: null, field: 'change', text: '多給新人回饋' },
  ];

  it('A4 版：有回饋時出現章節，類別不足的標「他評」；沒有回饋時不出現', () => {
    const { rerender } = render(<ThreeSixtyBody report={{ ...base, openComments: comments }} name="王" date="2026/12/02" />);
    expect(screen.getAllByText('他人的具體回饋').length).toBeGreaterThan(0);
    expect(screen.getByText('開會前一定寄議程')).toBeInTheDocument();
    expect(screen.getByText('（他評）')).toBeInTheDocument();
    rerender(<ThreeSixtyBody report={{ ...base, openComments: [] }} name="王" date="2026/12/02" />);
    expect(screen.queryByText('開會前一定寄議程')).toBeNull();
  });

  it('手機閱讀版：同樣顯示', () => {
    render(<ThreeSixtyReadView report={{ ...base, openComments: comments }} name="王" date="2026/12/02" />);
    expect(screen.getByRole('region', { name: '他人的具體回饋' })).toHaveTextContent('多給新人回饋');
  });
});
