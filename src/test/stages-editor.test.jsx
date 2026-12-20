import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import GroupStagesEditor from '../survey/components/GroupStagesEditor.jsx';
import GroupTimelineCard from '../survey/components/GroupTimelineCard.jsx';
import { learnerCountOf } from '../survey/utils/learnerCount.js';

const m = vi.hoisted(() => ({ updateGroup: vi.fn(), applyStagesTemplate: vi.fn(), publishGroup: vi.fn(), unpublishGroup: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api: m }));
vi.mock('../survey/components/useToast', () => ({ useToast: () => vi.fn() }));

const stage = (o) => ({ id: 's1', name: '課前評測', type: 'pre', order: 0, startDate: '2027-06-05', endDate: '2027-06-13', optional: false, ...o });
const group = (o = {}) => ({ id: 'g1', name: '班', phase: 'in_progress', stages: [stage(), stage({ id: 's2', name: '課後複測', type: 'post', order: 1, startDate: '2027-07-06', endDate: '2027-07-18' })], ...o });

describe('階段編輯器', () => {
  beforeEach(() => { Object.values(m).forEach((f) => f.mockReset()); });

  it('列出每一站：名稱、類型、日期、選填；沒改動時「儲存階段」是停用的', () => {
    render(<GroupStagesEditor group={group()} onUpdated={() => {}} />);
    expect(screen.getAllByRole('listitem').length).toBe(2);
    expect(screen.getAllByLabelText(/名稱/).map((i) => i.value)).toEqual(['課前評測', '課後複測']);
    expect(screen.getByRole('button', { name: '儲存階段' })).toBeDisabled();
  });

  it('改日期後整份送出（保留既有階段的 id），並且顯示「有尚未儲存的變更」', async () => {
    m.updateGroup.mockResolvedValue(group());
    const onUpdated = vi.fn();
    render(<GroupStagesEditor group={group()} onUpdated={onUpdated} />);
    fireEvent.change(screen.getAllByLabelText('截止日')[1], { target: { value: '2027-07-30' } });
    expect(screen.getByText('有尚未儲存的變更')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '儲存階段' }));
    await waitFor(() => expect(m.updateGroup).toHaveBeenCalled());
    const [id, body] = m.updateGroup.mock.calls[0];
    expect(id).toBe('g1');
    expect(body.stages.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(body.stages[1].endDate).toBe('2027-07-30');
    await waitFor(() => expect(onUpdated).toHaveBeenCalled());
  });

  it('新增階段（沒有 id、由伺服器產生）；名稱或日期沒填不送出；調整順序', async () => {
    render(<GroupStagesEditor group={group()} onUpdated={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /新增階段/ }));
    expect(screen.getAllByRole('listitem').length).toBe(3);
    fireEvent.click(screen.getByRole('button', { name: '儲存階段' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('第 3 個階段');
    expect(m.updateGroup).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '第 2 站往前移' }));
    expect(screen.getAllByLabelText(/名稱/)[0]).toHaveValue('課後複測');
  });

  it('範本開的班有「依範本重新帶入」；沒填上課日會擋', async () => {
    m.applyStagesTemplate.mockResolvedValue(group());
    render(<GroupStagesEditor group={group({ templateId: 't1' })} onUpdated={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '依範本重新帶入各階段' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('上課日');
    fireEvent.change(screen.getByLabelText('上課日'), { target: { value: '2027-09-01' } });
    fireEvent.click(screen.getByRole('button', { name: '依範本重新帶入各階段' }));
    await waitFor(() => expect(m.applyStagesTemplate).toHaveBeenCalledWith('g1', '2027-09-01'));
  });

  it('沒有範本的班不顯示重新帶入；「改回只用開始日與截止日」送空陣列', async () => {
    m.updateGroup.mockResolvedValue({ ...group(), stages: [] });
    render(<GroupStagesEditor group={group()} onUpdated={() => {}} />);
    expect(screen.queryByRole('button', { name: '依範本重新帶入各階段' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '改回只用開始日與截止日' }));
    await waitFor(() => expect(m.updateGroup).toHaveBeenCalledWith('g1', { stages: [] }));
  });
});

describe('施測時間軸卡片', () => {
  it('舊班（沒有階段）：兩個日期＋「改用階段管理時程」；按下去換成階段編輯器並用兩日期推算出課前、課後', () => {
    const legacy = { id: 'g1', name: '舊班', phase: 'in_progress', startDate: '2027-03-01', endDate: '2027-03-31' };
    render(<GroupTimelineCard group={legacy} onUpdated={() => {}} />);
    expect(screen.getByLabelText('開始日期')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '改用階段管理時程' }));
    expect(screen.queryByLabelText('開始日期')).toBeNull();
    expect(screen.getAllByLabelText(/名稱/).map((i) => i.value)).toEqual(['課前評測', '課後複測']);
    expect(screen.getAllByLabelText('開始日').map((i) => i.value)).toEqual(['2027-03-01', '2027-03-01']);
  });

  it('有階段的班直接顯示階段編輯器，沒有「儲存日期」', () => {
    render(<GroupTimelineCard group={group()} onUpdated={() => {}} />);
    expect(screen.queryByRole('button', { name: '儲存日期' })).toBeNull();
    expect(screen.getByRole('list', { name: '班級階段' })).toBeInTheDocument();
  });
});

describe('X2：人數用 learnerIds', () => {
  it('有 learnerIds 用它；沒有就退回 memberIds', () => {
    expect(learnerCountOf({ memberIds: ['a', 'b', 'c'], learnerIds: ['a'] })).toBe(1);
    expect(learnerCountOf({ memberIds: ['a', 'b'] })).toBe(2);
    expect(learnerCountOf(null)).toBe(0);
  });
});
