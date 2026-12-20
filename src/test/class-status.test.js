import { describe, it, expect } from 'vitest';
import { classStatus, timeProgress, stagesWithProgress } from '../survey/utils/classStatus.js';

// T2：班級燈號與四張卡的數字。時間固定 2027-06-20 12:00（台灣）。
const NOW = new Date('2027-06-20T04:00:00Z');
const DAY = 86400000;
const ymd = (d) => new Date(NOW.getTime() + d * DAY + 8 * 3600000).toISOString().slice(0, 10);
const stage = (id, a, b, extra = {}) => ({ id, name: id, type: 'pre', order: 0, startDate: ymd(a), endDate: ymd(b), optional: false, ...extra });
const prog = (id, o) => ({ id, type: 'pre', state: 'current', countOnly: false, available: true, hidden: false, done: 0, total: 4, rate: 0, overdue: false, ...o });
const g = (stages, stageProgress) => ({ id: 'g', stages: stages.map((s, i) => ({ ...s, order: i })), stageProgress });

describe('classStatus 燈號', () => {
  it('任何階段逾期未完成＝落後（紅），原因寫出是哪一站', () => {
    const s = classStatus(g([stage('課前', -10, -5), stage('課後', -2, 5)], [prog('課前', { overdue: true, done: 2, rate: 50 }), prog('課後')]), NOW);
    expect(s.light).toBe('red');
    expect(s.lightLabel).toBe('落後');
    expect(s.reason).toContain('課前');
    expect(s.overdueCount).toBe(1);
  });
  it('3 天內截止、完成率低於時間進度＝注意（黃）', () => {
    const s = classStatus(g([stage('課前', -10, 2)], [prog('課前', { done: 1, rate: 25 })]), NOW);
    expect(s.light).toBe('yellow');
    expect(s.reason).toContain('課前');
  });
  it('3 天內截止但完成率已追上時間進度＝正常（綠）', () => {
    const s = classStatus(g([stage('課前', -10, 2)], [prog('課前', { done: 4, rate: 100 })]), NOW);
    expect(s.light).toBe('green');
  });
  it('截止還很遠＝正常；全部未到＝正常並寫「尚未開始」', () => {
    expect(classStatus(g([stage('課前', -3, 20)], [prog('課前', { done: 0, rate: 0 })]), NOW).light).toBe('green');
    const future = classStatus(g([stage('課前', 5, 9)], [prog('課前', { state: 'upcoming' })]), NOW);
    expect(future.light).toBe('green');
    expect(future.reason).toBe('尚未開始');
  });
  it('受測者不足被隱藏的階段不會讓燈號變黃或紅（沒有數字可比）', () => {
    const s = classStatus(g([stage('目標', -10, 1, { type: 'goal' })], [prog('目標', { type: 'goal', hidden: true, done: null, total: null, rate: null })]), NOW);
    expect(s.light).toBe('green');
    expect(s.currentRate).toBeNull();
  });
  it('選填階段不當作下一個截止', () => {
    const s = classStatus(g([stage('主', -5, 3), stage('選', -5, 1, { optional: true })], [prog('主'), prog('選')]), NOW);
    expect(s.next.stage.id).toBe('主');
  });
});

describe('classStatus 目前階段、下一個截止', () => {
  it('第幾站／共幾站、還差幾人', () => {
    const s = classStatus(g([stage('A', -20, -15), stage('B', -3, 6), stage('C', 10, 12)], [prog('A', { state: 'past', done: 4, rate: 100 }), prog('B', { done: 1, total: 4, rate: 25 }), prog('C', { state: 'upcoming' })]), NOW);
    expect([s.currentNo, s.total]).toEqual([2, 3]);
    expect(s.next.stage.id).toBe('B');
    expect(s.next.missing).toBe(3);
    expect(s.next.days).toBe(6);
  });
  it('站與站之間的空檔：目前階段取下一個未到的；全部結束取最後一站', () => {
    const gap = classStatus(g([stage('A', -20, -15), stage('B', 5, 9)], [prog('A', { state: 'past', rate: 100, done: 4 }), prog('B', { state: 'upcoming' })]), NOW);
    expect(gap.current.id).toBe('B');
    const done = classStatus(g([stage('A', -20, -15), stage('B', -10, -5)], [prog('A', { state: 'past', rate: 100, done: 4 }), prog('B', { state: 'past', rate: 100, done: 4 })]), NOW);
    expect(done.current.id).toBe('B');
    expect(done.next).toBeNull();
  });
  it('沒有 stages 的舊班：用開始日／截止日推算「課前、課後」兩站；沒有彙總就不判斷逾期', () => {
    const legacy = { id: 'l', startDate: ymd(-5), endDate: ymd(5) };
    const s = classStatus(legacy, NOW);
    expect(s.total).toBe(2);
    expect(s.light).toBe('green');
    expect(stagesWithProgress(legacy, NOW).every((x) => x.progress === null)).toBe(true);
  });
  it('沒有任何日期的班：回「尚未設定時程」', () => {
    const s = classStatus({ id: 'x' }, NOW);
    expect(s.total).toBe(0);
    expect(s.reason).toBe('尚未設定時程');
  });
});

describe('timeProgress', () => {
  it('開始前 0、結束後 100、中間大約一半', () => {
    expect(timeProgress(stage('a', 2, 4), NOW)).toBe(0);
    expect(timeProgress(stage('a', -5, -3), NOW)).toBe(100);
    const mid = timeProgress(stage('a', -2, 2), NOW);
    expect(mid).toBeGreaterThan(40);
    expect(mid).toBeLessThan(60);
  });
});
