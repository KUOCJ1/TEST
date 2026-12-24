import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CoachPrepPanel from '../survey/coach/CoachPrepPanel';
import { resetFeatures } from '../survey/hooks/useFeatures';
import { api } from '../survey/api/client';

vi.mock('../survey/api/client', () => ({ api: { features: vi.fn(), coachPrep: vi.fn(), groupSessions: vi.fn(), updateSession: vi.fn() } }));
const DRAFT = { focus: [{ dimension: '提示溝通', advice: '每週練一次' }], grow: [{ step: 'G', name: '目標', minutes: 3, guide: '對齊' }], questions: ['想達成什麼？'], avoid: ['別說「都不會」'] };
const member = { userId: 'u1', name: '甲', submission: { id: 's1', assessmentId: 'ai-competency', result: { dimensions: [{ id: 'a' }] } } };
const show = (m = member, onPlan = vi.fn()) => { render(<CoachPrepPanel groupId="g1" member={m} onPlanSession={onPlan} />); return onPlan; };

beforeEach(() => {
  vi.clearAllMocks(); resetFeatures();
  api.features.mockResolvedValue({ coachPrep: true }); api.coachPrep.mockResolvedValue(DRAFT);
  api.groupSessions.mockResolvedValue([{ id: 'k1', type: 'one-on-one', title: '第一次', sessionDate: '2027-01-02T04:00:00Z', coachNotes: '舊筆記', participants: [{ userId: 'u1' }] }, { id: 'k2', type: 'one-on-one', title: '別人的', sessionDate: '2027-01-02T04:00:00Z', participants: [{ userId: 'u2' }] }]);
  api.updateSession.mockImplementation(async (id, p) => ({ id, type: 'one-on-one', title: '第一次', sessionDate: '2027-01-02T04:00:00Z', participants: [{ userId: 'u1' }], ...p }));
});
const open = async () => { const b = await screen.findByRole('button', { name: /AI 備課助手/ }); if (b.getAttribute('aria-expanded') !== 'true') fireEvent.click(b); };

describe('AI 備課助手畫面', () => {
  it('開關關閉、接班準備度：完全不出現', async () => {
    api.features.mockResolvedValue({ coachPrep: false }); show();
    await waitFor(() => expect(api.features).toHaveBeenCalled());
    expect(screen.queryByText('AI 備課助手')).toBeNull();
    resetFeatures(); api.features.mockResolvedValue({ coachPrep: true });
    show({ ...member, submission: { ...member.submission, assessmentId: 'succession-intent' } });
    await waitFor(() => expect(api.features).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('AI 備課助手')).toBeNull();
  });
  it('按了才產生；標明 AI 草稿；可修改；附加到既有會談的教練筆記，不蓋掉舊筆記', async () => {
    const onPlan = show(); await open();
    expect(api.coachPrep).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /產生備課草稿/ }));
    expect(await screen.findByRole('note')).toHaveTextContent('AI 草稿，請依現場判斷');
    const box = screen.getByLabelText(/備課內容/);
    expect(box.value).toMatch(/一、發展重點[\s\S]*二、15 分鐘[\s\S]*三、建議問句[\s\S]*四、要避免/);
    fireEvent.change(box, { target: { value: '改過的內容' } });
    const sel = await screen.findByLabelText('存到哪一場會談');
    expect(sel.options).toHaveLength(2);
    fireEvent.change(sel, { target: { value: 'k1' } });
    fireEvent.click(screen.getByRole('button', { name: '存成教練筆記' }));
    await waitFor(() => expect(api.updateSession).toHaveBeenCalledWith('k1', { coachNotes: '舊筆記\n\n改過的內容' }));
    fireEvent.click(screen.getByRole('button', { name: /安排新的一對一/ }));
    expect(onPlan).toHaveBeenCalledWith(member, '改過的內容');
  });
  it('AI 失敗只顯示錯誤', async () => {
    api.coachPrep.mockRejectedValue(new Error('AI 備課暫時無法使用，請稍後再試。')); show(); await open();
    fireEvent.click(screen.getByRole('button', { name: /產生備課草稿/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('暫時無法使用');
    expect(screen.queryByLabelText(/備課內容/)).toBeNull();
  });
});
