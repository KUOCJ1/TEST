import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import PulseResultCard from '../survey/components/PulseResultCard';
import PulseSection, { PulsesToRate } from '../survey/analysis/PulseSection';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { pulseItems, pulseQuestions } from '../survey/utils/pulse';
import { computeNavBadges } from '../survey/utils/navBadges';

// 追蹤 360°（Sprint 51）前端。

const { api } = vi.hoisted(() => ({
  api: { myPulse: vi.fn(), startPulse: vi.fn(), cancelPulse: vi.fn(), pulsesToRate: vi.fn(), submitPulse: vi.fn() },
}));
vi.mock('../survey/api/client', () => ({ api }));

beforeEach(() => Object.values(api).forEach((f) => f.mockReset()));

const done = {
  id: 'p1', assessmentId: 'leadership-9d', dimensionId: 'communication', dimensionName: '溝通力', status: 'done',
  createdAt: '2026-11-01T00:00:00Z', closesAt: '2026-11-15T00:00:00Z', raterCount: 4, respondedCount: 4,
  raters: [], baseline: { average: 3, count: 4 }, suppressed: false,
  result: { average: 3.6, delta: 0.6, byType: [{ type: 'peer', count: 3, average: 3.5 }], items: [{ id: 'l1', average: 3.8 }], change: { better: 2, slightly: 1, same: 1, worse: 0 } },
};

describe('題目', () => {
  it('構面的題目來自題庫設定（含反向題旗標）', () => {
    const qs = pulseQuestions('leadership-9d', 'communication');
    expect(qs).toHaveLength(10);
    expect(pulseItems('leadership-9d', 'communication')[0]).toEqual({ id: 'l1', reversed: false });
    expect(pulseQuestions('leadership-360-70', 'adaptive-innovation').length).toBeGreaterThan(0);
  });
});

describe('結果卡片', () => {
  it('顯示這次與上一輪平均、變化、類別與「和一個月前相比」的分布', () => {
    render(<PulseResultCard pulse={done} />);
    expect(screen.getByText('3.60')).toBeInTheDocument();
    expect(screen.getByText(/↑ \+0.60/)).toBeInTheDocument();
    expect(screen.getByText(/同儕 3.50（3 位）/)).toBeInTheDocument();
    expect(screen.getByText('明顯進步 2 位')).toBeInTheDocument();
    expect(screen.getByText(/我能清楚解釋複雜的內容/)).toBeInTheDocument();
  });
  it('進行中與回覆不足：不顯示分數', () => {
    const { rerender } = render(<PulseResultCard pulse={{ ...done, status: 'open', result: null }} />);
    expect(screen.getByText(/全部回覆或截止後才會顯示/)).toBeInTheDocument();
    rerender(<PulseResultCard pulse={{ ...done, result: null, suppressed: true }} />);
    expect(screen.getByText(/回覆不足 3 位/)).toBeInTheDocument();
    expect(screen.queryByText('3.60')).toBeNull();
  });
});

describe('學員發起追蹤', () => {
  const elig = {
    assessmentId: 'leadership-9d', eligible: true, reason: null, nextAvailableAt: '2026-12-01T00:00:00Z',
    suggestedRaters: [{ userId: 'a', name: '甲', raterType: 'manager' }, { userId: 'b', name: '乙', raterType: 'peer' }],
    candidates: [{ userId: 'a', name: '甲' }, { userId: 'b', name: '乙' }, { userId: 'c', name: '丙' }],
  };
  const mySubs = [{ assessmentId: 'leadership-9d', raterType: 'self', createdAt: '2026-10-01', result: { dimensions: [
    { id: 'communication', name: '溝通力', average: 4.5 }, { id: 'execution', name: '執行力', average: 2.5 },
  ] } }];

  it('預設勾選上一輪的評分者、焦點構面；少於 3 位不能送出；送出帶題號與評分者', async () => {
    api.myPulse.mockResolvedValue({ eligibility: elig, pulses: [] });
    api.startPulse.mockResolvedValue({});
    render(<ConfirmProvider><PulseSection assessmentId="leadership-9d" mySubs={mySubs} /></ConfirmProvider>);
    fireEvent.click(await screen.findByRole('button', { name: '發起追蹤 360°' }));
    expect(screen.getByRole('combobox', { name: /要追蹤的構面/ })).toHaveValue('execution');
    const send = screen.getByRole('button', { name: /寄出邀請（2 位）/ });
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /丙/ }));
    fireEvent.click(screen.getByRole('button', { name: /寄出邀請（3 位）/ }));
    await waitFor(() => expect(api.startPulse).toHaveBeenCalled());
    const body = api.startPulse.mock.calls[0][0];
    expect(body.dimensionId).toBe('execution');
    expect(body.items).toHaveLength(10);
    expect(body.raters).toEqual([{ userId: 'a', raterType: 'manager' }, { userId: 'b', raterType: 'peer' }, { userId: 'c', raterType: 'peer' }]);
  });

  it('未滿 30 天：顯示下次可以發起的日期；沒有班級或沒有自評時不顯示', async () => {
    api.myPulse.mockResolvedValue({ eligibility: { ...elig, eligible: false, reason: 'TOO_SOON' }, pulses: [] });
    const { unmount } = render(<ConfirmProvider><PulseSection assessmentId="leadership-9d" mySubs={mySubs} /></ConfirmProvider>);
    expect(await screen.findByText(/之後可以發起下一次追蹤/)).toBeInTheDocument();
    unmount();
    api.myPulse.mockResolvedValue({ eligibility: { ...elig, eligible: false, reason: 'NO_GROUP' }, pulses: [] });
    const { container } = render(<ConfirmProvider><PulseSection assessmentId="leadership-9d" mySubs={mySubs} /></ConfirmProvider>);
    await waitFor(() => expect(api.myPulse).toHaveBeenCalledTimes(2));
    expect(container).toBeEmptyDOMElement();
  });
});

describe('評分者回覆', () => {
  it('全部作答才能送出；送出後從清單移除並感謝', async () => {
    api.pulsesToRate.mockResolvedValue([{ id: 'p1', assessmentId: 'leadership-9d', rateeName: '王小明', dimensionId: 'communication', dimensionName: '溝通力', itemIds: ['l1', 'l2'], raterType: 'peer', closesAt: '2026-12-20T00:00:00Z' }]);
    api.submitPulse.mockResolvedValue({ ok: true });
    render(<PulsesToRate openId="p1" />);
    const submit = await screen.findByRole('button', { name: /還有 2 題未作答/ });
    expect(submit).toBeDisabled();
    for (const g of screen.getAllByRole('group').slice(0, 2)) fireEvent.click(g.querySelector('input[value="4"]'));
    fireEvent.click(screen.getByLabelText('有些進步'));
    fireEvent.click(screen.getByRole('button', { name: '送出追蹤評分' }));
    expect(await screen.findByRole('status')).toHaveTextContent('王小明');
    expect(api.submitPulse).toHaveBeenCalledWith('p1', { answers: { l1: 4, l2: 4 }, change: 'slightly' });
  });
});

describe('導覽列數字', () => {
  it('追蹤評分請求算進 360° 的待辦', () => {
    expect(computeNavBadges({ pulsesToRate: 2 })['360']).toBe(2);
  });
});
