import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import ProgressPanel from '../survey/coach/ProgressPanel.jsx';

vi.mock('../survey/api/client', () => ({ api: {} }));

// T5：班級截止後（phase=closed），只要還有課前／課後階段開放中，「寄送提醒信」就不鎖；沒有就維持原本的鎖住。
const DAY = 86400000;
const ymd = (d) => new Date(Date.now() + d * DAY + 8 * 3600000).toISOString().slice(0, 10);
const st = (id, type, a, b, extra = {}) => ({ id, name: id, type, order: 0, startDate: ymd(a), endDate: ymd(b), optional: false, ...extra });
const members = [{ id: 'u1', name: '甲', email: 'a@x.co' }];
const base = { id: 'g', name: '班', phase: 'closed', memberIds: ['u1'], endDate: new Date(Date.now() - 5 * DAY).toISOString() };
const render1 = (group) => render(<ProgressPanel group={group} members={members} submissions={[]} onGroupUpdated={() => {}} showToast={() => {}} confirm={async () => true} />);

describe('ProgressPanel 寄送提醒信（T5）', () => {
  it('班級已截止、選填的課後複測還開著 → 按鈕可按', () => {
    render1({ ...base, stages: [st('課前', 'pre', -30, -5), st('課後', 'post', -10, 20, { optional: true })].map((s, i) => ({ ...s, order: i })) });
    expect(screen.getByRole('button', { name: /寄送提醒信/ })).toBeEnabled();
  });
  it('班級已截止、沒有作答型階段開著 → 仍然鎖住並說明', () => {
    render1({ ...base, stages: [st('課前', 'pre', -30, -5), st('課後', 'post', -4, -2)].map((s, i) => ({ ...s, order: i })) });
    expect(screen.getByRole('button', { name: /寄送提醒信/ })).toBeDisabled();
    expect(screen.getByText('目前不在施測期間，無法寄送提醒信')).toBeInTheDocument();
  });
  it('沒有階段的舊班：截止後鎖住（原本的行為）', () => {
    render1(base);
    expect(screen.getByRole('button', { name: /寄送提醒信/ })).toBeDisabled();
  });
});
