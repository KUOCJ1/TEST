import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import GroupWorkspace from '../survey/coach/GroupWorkspace';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { ToastProvider } from '../survey/components/Toast';
import { buildResult } from '../survey/utils/scoring.js';
import { getAssessment } from '../survey/data/assessments/index.js';

// A3：getGroup 回傳的 coachingSummary 要一路接到班級總覽與班級報告（以前 loadGroup 解構時漏掉，報告永遠沒有會談段落）。
const { coachGroups, getGroup, assessments, getCourseSurveySummary } = vi.hoisted(() => ({ coachGroups: vi.fn(), getGroup: vi.fn(), assessments: vi.fn(), getCourseSurveySummary: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api: { coachGroups, getGroup, assessments, getCourseSurveySummary, groupStageMatrix: vi.fn().mockResolvedValue({ columns: [], rows: [] }) } }));

const cfg = getAssessment('ai-competency');
const res = (v) => buildResult(Object.fromEntries(cfg.ALL_QUESTIONS.map((q) => [q.id, v])), cfg);
const users = ['甲', '乙', '丙'].map((n, i) => ({ id: `u${i}`, name: `學員${n}`, email: `u${i}@x.co` }));
const subs = users.map((u, i) => ({ id: `s${i}`, userId: u.id, userName: u.name, assessmentId: 'ai-competency', raterType: 'self', phase: 'pre', createdAt: `2026-11-0${i + 1}T00:00:00Z`, result: res(3 + (i % 2)), comments: [] }));
const group = { id: 'g1', name: '會談班', assessmentId: 'ai-competency', phase: 'in_progress', memberIds: users.map((u) => u.id), createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z', startDate: '2026-10-01T00:00:00Z', endDate: '2026-12-31T00:00:00Z' };
const summaryOf = (over) => ({ sessions: 2, oneOnOne: 1, team: 1, assigned: 6, submitted: 4, rate: 67, avgRating: 4.2, ratingCount: 4, ...over });

let portal;
beforeEach(() => {
  [coachGroups, getGroup, assessments, getCourseSurveySummary].forEach((m) => m.mockReset());
  assessments.mockResolvedValue([]); getCourseSurveySummary.mockResolvedValue({ attached: false });
  coachGroups.mockResolvedValue([group]);
  portal = document.createElement('div'); portal.id = 'report-portal'; document.body.appendChild(portal);
});
afterEach(() => portal.remove());

const open = async (coachingSummary) => {
  getGroup.mockResolvedValue({ group, submissions: subs, members: users, coachingSummary });
  render(<ToastProvider><ConfirmProvider><GroupWorkspace users={users} currentUserId="coach1" /></ConfirmProvider></ToastProvider>);
  await screen.findByRole('heading', { name: '會談班' });
};

describe('班級報告與總覽接上教練會談彙總', () => {
  it('總覽有「教練會談」彙總；班級報告的管理者摘要頁出現會談段落', async () => {
    await open(summaryOf());
    const panel = await screen.findByRole('region', { name: '教練會談彙總' });
    expect(panel).toHaveTextContent('共 2 場（一對一 1 場、團隊 1 場）');
    expect(panel).toHaveTextContent('回饋平均 4.2／5');
    fireEvent.click(screen.getByRole('button', { name: /產出班級專業分析報告/ }));
    await waitFor(() => expect(portal.textContent).toContain('管理者摘要'));
    expect(portal.textContent).toContain('教練會談：');
    expect(portal.textContent).toContain('會後反思繳交 4／6 份（67%）');
  });

  it('參與人次少於門檻：只給場次，不給繳交率與回饋（報告與總覽都一樣）', async () => {
    await open(summaryOf({ assigned: 1, submitted: 1, rate: 100, avgRating: null, ratingCount: 1, sessions: 1, oneOnOne: 1, team: 0 }));
    const panel = await screen.findByRole('region', { name: '教練會談彙總' });
    expect(panel).toHaveTextContent('不顯示繳交率與回饋');
    expect(panel.textContent).not.toMatch(/100%|繳交 1／1/);
    fireEvent.click(screen.getByRole('button', { name: /產出班級專業分析報告/ }));
    await waitFor(() => expect(portal.textContent).toContain('教練會談：'));
    expect(portal.textContent).toContain('參與人次少於 3');
    expect(portal.textContent).not.toMatch(/繳交 1／1 份/);
  });

  it('沒有會談時：總覽與報告都沒有會談段落，也不報錯', async () => {
    await open(null);
    await screen.findByRole('heading', { name: '會談班' });
    expect(screen.queryByRole('region', { name: '教練會談彙總' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /產出班級專業分析報告/ }));
    await waitFor(() => expect(portal.textContent).toContain('管理者摘要'));
    expect(portal.textContent).not.toContain('教練會談：');
  });
});
