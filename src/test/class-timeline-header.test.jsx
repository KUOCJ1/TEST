import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import ClassTimelineHeader from '../survey/coach/ClassTimelineHeader.jsx';

const NOW = new Date('2027-06-20T04:00:00Z');
const DAY = 86400000;
const ymd = (d) => new Date(NOW.getTime() + d * DAY + 8 * 3600000).toISOString().slice(0, 10);
const st = (id, a, b, extra = {}) => ({ id, name: id, type: 'pre', order: 0, startDate: ymd(a), endDate: ymd(b), optional: false, ...extra });
const pr = (id, o) => ({ id, type: 'pre', state: 'current', countOnly: false, available: true, hidden: false, done: 2, total: 4, rate: 50, overdue: false, ...o });
const group = (stages, stageProgress) => ({ id: 'g', stages: stages.map((s, i) => ({ ...s, order: i })), stageProgress });

describe('ClassTimelineHeader', () => {
  it('四張狀態卡：燈號與文字、第幾站、完成率與時間進度、下一個截止', () => {
    render(<ClassTimelineHeader now={NOW} group={group([st('課前', -10, -5), st('課後', -2, 6)], [pr('課前', { state: 'past', done: 2, rate: 50, overdue: true }), pr('課後')])} />);
    const light = screen.getByTestId('class-light');
    expect(light).toHaveAttribute('data-light', 'red');
    expect(light).toHaveTextContent('落後');
    expect(screen.getByText(/課前 已逾期未完成/)).toBeInTheDocument();
    expect(screen.getByText('第 2／2 站')).toBeInTheDocument();
    expect(screen.getByText('完成 2／4')).toBeInTheDocument();
    expect(screen.getByText('時間進度')).toBeInTheDocument();
    expect(screen.getByText(/還有 6 天/)).toBeInTheDocument();
    expect(screen.getByText(/還差 2 人/)).toBeInTheDocument();
  });

  it('時間軸：每站一個色塊（已過／進行中／未到）、有「今天」線、逾期的站有文字說明', () => {
    render(<ClassTimelineHeader now={NOW} group={group([st('A', -10, -5), st('B', -2, 6), st('C', 9, 12)], [pr('A', { state: 'past', overdue: true }), pr('B'), pr('C', { state: 'upcoming' })])} />);
    expect(screen.getByTestId('stage-block-0')).toHaveAttribute('data-state', 'past');
    expect(screen.getByTestId('stage-block-1')).toHaveAttribute('data-state', 'current');
    expect(screen.getByTestId('stage-block-2')).toHaveAttribute('data-state', 'upcoming');
    expect(screen.getByTestId('today-line')).toBeInTheDocument();
    expect(screen.getByLabelText(/第 1 站 A，已過，有人逾期/)).toBeInTheDocument();
    expect(screen.getByText(/紅框＝有人逾期（1 站）/)).toBeInTheDocument();
  });

  it('點色塊：通知上層選了哪一站、顯示該站名稱與日期；再點一次取消', () => {
    const onSelect = vi.fn();
    const { rerender } = render(<ClassTimelineHeader now={NOW} group={group([st('課前', -10, -5), st('課後', -2, 6)], [pr('課前', { state: 'past' }), pr('課後')])} onSelectStage={onSelect} />);
    fireEvent.click(screen.getByTestId('stage-block-1'));
    expect(onSelect).toHaveBeenCalledWith('課後');
    rerender(<ClassTimelineHeader now={NOW} selectedStageId="課後" group={group([st('課前', -10, -5), st('課後', -2, 6)], [pr('課前', { state: 'past' }), pr('課後')])} onSelectStage={onSelect} />);
    expect(within(screen.getByTestId('stage-detail')).getByText(/第 2 站 課後/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('stage-block-1'));
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it('受測者不足的階段：不顯示完成率，只說明原因（隱私）', () => {
    render(<ClassTimelineHeader now={NOW} group={group([st('目標', -3, 4, { type: 'goal' })], [pr('目標', { type: 'goal', countOnly: true, hidden: true, done: null, total: null, rate: null })])} />);
    expect(screen.getByText(/受測者少於 3 位，不顯示完成率/)).toBeInTheDocument();
    expect(screen.queryByText(/完成 \d+／\d+/)).toBeNull();
  });

  it('舊班（沒有 stages、沒有彙總）：用兩個日期畫出兩站，不當機', () => {
    render(<ClassTimelineHeader now={NOW} group={{ id: 'l', startDate: ymd(-5), endDate: ymd(5) }} />);
    expect(screen.getByText('第 1／2 站')).toBeInTheDocument();
    expect(screen.getByTestId('class-light')).toHaveAttribute('data-light', 'green');
  });

  it('沒有任何日期的班：整塊不顯示', () => {
    const { container } = render(<ClassTimelineHeader now={NOW} group={{ id: 'x' }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('T5：階段已自動提醒幾次（只有次數）顯示在色塊下方與點開的說明裡', () => {
    const g = { ...group([st('課前', -10, 4), st('課後', 9, 12)], [pr('課前'), pr('課後', { state: 'upcoming' })]), stageReminders: { 課前: 3 } };
    const { rerender } = render(<ClassTimelineHeader now={NOW} group={g} />);
    expect(screen.getByTestId('stage-reminded-0')).toHaveTextContent('已提醒 3 次');
    expect(screen.queryByTestId('stage-reminded-1')).toBeNull();
    expect(screen.getByLabelText(/第 1 站 課前，進行中，已自動提醒 3 次/)).toBeInTheDocument();
    rerender(<ClassTimelineHeader now={NOW} group={g} selectedStageId="課前" />);
    expect(screen.getByTestId('stage-detail-reminded')).toHaveTextContent('已自動提醒 3 次');
  });
});
