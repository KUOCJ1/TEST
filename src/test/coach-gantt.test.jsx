import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import CoachGantt from '../survey/coach/CoachGantt.jsx';
import { sortGantt, ganttRange, barPosition, todayPercent } from '../survey/utils/ganttRank.js';

const mobileState = vi.hoisted(() => ({ value: false }));
vi.mock('../survey/hooks/useIsMobile', () => ({ useIsMobile: () => mobileState.value }));

const NOW = new Date('2027-06-20T04:00:00Z');
const DAY = 86400000;
const ymd = (d) => new Date(NOW.getTime() + d * DAY + 8 * 3600000).toISOString().slice(0, 10);
const st = (id, a, b, extra = {}) => ({ id, name: id, type: 'pre', order: 0, startDate: ymd(a), endDate: ymd(b), optional: false, ...extra });
const pr = (id, o = {}) => ({ id, type: 'pre', state: 'current', countOnly: false, available: true, hidden: false, done: 2, total: 4, rate: 50, overdue: false, ...o });
const entry = (id, stages, stageProgress, extra = {}) => ({ id, name: `班${id}`, companyName: '', phase: 'in_progress', stages: stages.map((s, i) => ({ ...s, order: i })), stageProgress, closable: false, ...extra });

const red = entry('red', [st('課前', -10, -5)], [pr('課前', { state: 'past', overdue: true })]);
const yellow = entry('yellow', [st('課前', -10, 2)], [pr('課前', { done: 1, rate: 25 })]);
const green = entry('green', [st('課前', -3, 20)], [pr('課前', { done: 4, rate: 100 })]);
const notStarted = entry('ns', [st('課前', 5, 9)], [pr('課前', { state: 'upcoming' })]);
const closable = entry('cl', [st('課前', -90, -60)], [pr('課前', { state: 'past', done: 4, rate: 100 })], { closable: true, phase: 'published' });

describe('sortGantt／ganttRange', () => {
  it('落後 → 注意 → 正常 → 尚未開始 → 可以結案（不管輸入順序）', () => {
    const order = sortGantt([closable, green, notStarted, yellow, red], NOW).map((g) => g.id);
    expect(order).toEqual(['red', 'yellow', 'green', 'ns', 'cl']);
    expect(sortGantt([green], NOW)[0].rankLabel).toBe('正常');
  });
  it('同一等級：下一個截止近的在前', () => {
    const a = entry('a', [st('課前', -3, 20)], [pr('課前', { done: 4, rate: 100 })]);
    const b = entry('b', [st('課前', -3, 9)], [pr('課前', { done: 4, rate: 100 })]);
    expect(sortGantt([a, b], NOW).map((g) => g.id)).toEqual(['b', 'a']);
  });
  it('範圍涵蓋今天前後與所有階段；最長 270 天；結案班不拉長範圍', () => {
    const r = ganttRange(sortGantt([green, closable], NOW), NOW);
    expect(r.from).toBeLessThanOrEqual(NOW.getTime() - 14 * DAY);
    expect(r.to).toBeGreaterThanOrEqual(NOW.getTime() + 30 * DAY);
    expect(r.from).toBeGreaterThan(NOW.getTime() - 60 * DAY); // 90 天前的結案班沒有把範圍拉到那麼早
    const far = entry('far', [st('課前', -10, 500)], [pr('課前')]);
    expect(ganttRange(sortGantt([far], NOW), NOW).span).toBeLessThanOrEqual(270 * DAY);
  });
  it('階段位置：落在 0–100%、完全在範圍外回 null；今天線在範圍內', () => {
    const rows = sortGantt([green], NOW);
    const range = ganttRange(rows, NOW);
    const pos = barPosition(rows[0].status.stages[0], range);
    expect(pos.left).toBeGreaterThanOrEqual(0);
    expect(pos.left + pos.width).toBeLessThanOrEqual(100.01);
    expect(barPosition(st('x', 400, 410), range)).toBeNull();
    const t = todayPercent(range, NOW);
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThan(100);
  });
});

describe('CoachGantt 畫面', () => {
  const props = { timeline: [closable, green, red, notStarted, yellow], now: NOW, onOpenGroup: vi.fn(), onCloseGroup: vi.fn(), onOpenReport: vi.fn() };

  it('桌機：一班一列、依風險排序、有今天紅線與階段色塊；每班有燈號文字', () => {
    mobileState.value = false;
    render(<CoachGantt {...props} />);
    const rows = screen.getAllByTestId('gantt-row');
    expect(rows).toHaveLength(5);
    expect(rows.map((r) => within(r).getByRole('button', { name: /^班/ }).textContent)).toEqual(['班red', '班yellow', '班green', '班ns', '班cl']);
    expect(within(rows[0]).getByTestId('gantt-light')).toHaveTextContent('落後');
    expect(within(rows[1]).getByTestId('gantt-light')).toHaveTextContent('注意');
    expect(within(rows[2]).getByTestId('gantt-light')).toHaveTextContent('正常');
    expect(within(rows[3]).getByTestId('gantt-light')).toHaveTextContent('尚未開始');
    expect(screen.getAllByTestId('gantt-today').length).toBe(4); // 結案那列沒有甘特
    expect(within(rows[0]).getAllByTestId('gantt-block')[0]).toHaveAttribute('data-state', 'past');
    expect(within(rows[0]).getByText(/第 1／1 站 課前/)).toBeInTheDocument();
  });

  it('可以結案的班在最後一列，直接附「先產報告」「結案並封存」，沒有色塊', () => {
    mobileState.value = false;
    const onCloseGroup = vi.fn(); const onOpenReport = vi.fn();
    render(<CoachGantt {...props} onCloseGroup={onCloseGroup} onOpenReport={onOpenReport} />);
    const last = screen.getAllByTestId('gantt-row').at(-1);
    expect(within(last).queryAllByTestId('gantt-block')).toHaveLength(0);
    fireEvent.click(within(last).getByRole('button', { name: '先產報告 班cl' }));
    expect(onOpenReport).toHaveBeenCalledWith('cl');
    fireEvent.click(within(last).getByRole('button', { name: '結案並封存 班cl' }));
    expect(onCloseGroup).toHaveBeenCalledWith('cl');
  });

  it('點班名進入該班', () => {
    mobileState.value = false;
    const onOpenGroup = vi.fn();
    render(<CoachGantt {...props} onOpenGroup={onOpenGroup} />);
    fireEvent.click(screen.getAllByTestId('gantt-row')[0].querySelector('button'));
    expect(onOpenGroup).toHaveBeenCalledWith('red');
  });

  it('手機：一班一張卡片（燈號、目前階段、下一個截止），不畫甘特', () => {
    mobileState.value = true;
    render(<CoachGantt {...props} />);
    expect(screen.getByTestId('gantt-cards')).toBeInTheDocument();
    expect(screen.queryByTestId('gantt-desktop')).toBeNull();
    expect(screen.queryAllByTestId('gantt-block')).toHaveLength(0);
    const cards = screen.getAllByTestId('gantt-row');
    expect(cards).toHaveLength(5);
    expect(within(cards[0]).getByText('落後')).toBeInTheDocument();
    expect(within(cards[0]).getByText(/課前 已逾期未完成/)).toBeInTheDocument();
    expect(within(cards[2]).getByText(/下一個截止/)).toBeInTheDocument();
    expect(within(cards[4]).getByRole('button', { name: '結案並封存 班cl' })).toBeInTheDocument();
    mobileState.value = false;
  });

  it('沒有任何班：整塊不顯示', () => {
    mobileState.value = false;
    const { container } = render(<CoachGantt timeline={[]} now={NOW} onOpenGroup={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
