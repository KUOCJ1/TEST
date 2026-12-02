import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { COACHING_GUIDE } from '../survey/data/coaching-guide';
import { getAssessment } from '../survey/data/assessments/index.js';
import { buildResult } from '../survey/utils/scoring.js';
import CoachingGuide from '../survey/coach/CoachingGuide';

// 教練帶人指南（Sprint 47）。

const { api } = vi.hoisted(() => ({ api: { rateeSubmissions: vi.fn() } }));
vi.mock('../survey/api/client', () => ({ api }));

describe('帶人指南的內容', () => {
  it('L9D 與八大構面的每個構面都有帶人重點與 3 個提問', () => {
    const ids = new Set([...getAssessment('leadership-9d').DIMENSIONS, ...getAssessment('leadership-360-70').DIMENSIONS].map((d) => d.id));
    for (const id of ids) {
      expect(COACHING_GUIDE[id]?.focus, id).toBeTruthy();
      expect(COACHING_GUIDE[id]?.questions, id).toHaveLength(3);
    }
  });
});

describe('成員詳情的帶人指南', () => {
  const l9d = getAssessment('leadership-9d');
  // 自評：全部 5 分，但溝通力題目給 3 分（焦點構面）
  const commIds = new Set(l9d.DIMENSIONS.find((d) => d.id === 'communication').questions.map((q) => q.id));
  const answers = (high, low) => Object.fromEntries(l9d.ALL_QUESTIONS.map((q) => {
    const v = commIds.has(q.id) ? low : high;
    return [q.id, q.reversed ? 6 - v : v];
  }));
  const selfRes = buildResult(answers(5, 3), l9d);
  const othersRes = buildResult(answers(3, 3), l9d);
  const member = { userId: 'u1', name: '王', submission: { assessmentId: 'leadership-9d', result: selfRes } };
  const mk = (id, raterType, result) => ({ id, userId: id, rateeId: 'u1', raterType, createdAt: '2026-12-01', result });

  beforeEach(() => api.rateeSubmissions.mockReset());

  it('顯示強項、焦點構面的帶人重點與提問、發展活動；他評足夠時顯示盲點', async () => {
    api.rateeSubmissions.mockResolvedValue([mk('s', 'self', selfRes), ...['a', 'b', 'c'].map((id) => mk(id, 'peer', othersRes))]);
    render(<CoachingGuide member={member} />);
    expect(screen.getByText(/優先陪伴的方向：溝通力/)).toBeInTheDocument();
    for (const q of COACHING_GUIDE.communication.questions) expect(screen.getByText(q)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '可以一起選的發展活動' })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: '可能的盲點' })).toBeInTheDocument();
  });

  it('他評合計不足 3 位：不顯示盲點', async () => {
    api.rateeSubmissions.mockResolvedValue([mk('s', 'self', selfRes), ...['a', 'b'].map((id) => mk(id, 'peer', othersRes))]);
    render(<CoachingGuide member={member} />);
    await waitFor(() => expect(api.rateeSubmissions).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole('region', { name: '可能的盲點' })).toBeNull();
  });

  it('沒有 360° 他評：不顯示盲點', async () => {
    api.rateeSubmissions.mockResolvedValue([mk('s', 'self', selfRes)]);
    render(<CoachingGuide member={member} />);
    await waitFor(() => expect(api.rateeSubmissions).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole('region', { name: '可能的盲點' })).toBeNull();
  });

  it('不是領導力題庫（例如 DISC）：不顯示', () => {
    const { container } = render(<CoachingGuide member={{ userId: 'u', submission: { assessmentId: 'disc', result: { dimensions: [{ id: 'dominance', name: 'D', average: 4 }, { id: 'steadiness', name: 'S', average: 2 }] } } }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
