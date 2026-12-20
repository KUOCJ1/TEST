import { describe, it, expect } from 'vitest';
import { pickDefaultGroup } from '../survey/utils/groups.js';

describe('pickDefaultGroup：教練後台進頁面自動選哪個班', () => {
  const g = (id, phase, updatedAt, createdAt = '2026-01-01T00:00:00Z') => ({ id, phase, updatedAt, createdAt });

  it('沒有班別回 null', () => {
    expect(pickDefaultGroup([])).toBeNull();
    expect(pickDefaultGroup(undefined)).toBeNull();
  });
  it('優先選進行中的班；多個進行中選最近更新的', () => {
    const list = [g('a', 'in_progress', '2026-03-01'), g('b', 'closed', '2026-09-01'), g('c', 'in_progress', '2026-05-01')];
    expect(pickDefaultGroup(list).id).toBe('c');
  });
  it('沒有進行中的就選最近建立的', () => {
    const list = [g('a', 'closed', '2026-03-01', '2026-01-01'), g('b', 'not_started', '2026-02-01', '2026-06-01'), g('c', 'published', '2026-09-01', '2026-03-01')];
    expect(pickDefaultGroup(list).id).toBe('b');
  });
  it('缺少日期欄位也不會壞', () => {
    expect(pickDefaultGroup([{ id: 'x', phase: 'in_progress' }, { id: 'y', phase: 'in_progress' }])).toBeTruthy();
  });
});

describe('pickDefaultGroup：優先開待辦最多的班（B1）', () => {
  const g = (id, phase, updatedAt, createdAt = '2026-01-01T00:00:00Z') => ({ id, phase, updatedAt, createdAt });
  const w = (id, over = {}) => ({ id, notDone: 0, ratersLow: null, uncommented: 0, warnings: 0, noGoal: null, reflectionsPending: 0, ...over });

  it('有待辦的班優先，即使它不是進行中、也比較舊（空班不再被預設開啟）', () => {
    const list = [g('empty', 'in_progress', '2026-12-01'), g('busy', 'closed', '2026-03-01')];
    expect(pickDefaultGroup(list, [w('empty'), w('busy', { notDone: 5, uncommented: 3 })]).id).toBe('busy');
  });
  it('多個班有待辦：待辦總數最多的；數字相同時最近更新的', () => {
    const list = [g('a', 'in_progress', '2026-05-01'), g('b', 'in_progress', '2026-06-01'), g('c', 'in_progress', '2026-04-01')];
    const wb = [w('a', { notDone: 2 }), w('b', { notDone: 2 }), w('c', { notDone: 1, warnings: 4 })];
    expect(pickDefaultGroup(list, wb).id).toBe('c'); // 5 > 2
    expect(pickDefaultGroup(list, [w('a', { notDone: 2 }), w('b', { notDone: 2 })]).id).toBe('b'); // 同數字，b 較新
  });
  it('待辦計算與工作台一致：ratersLow、noGoal 為 null（不適用）不算、反思未繳與資料警告算', () => {
    const list = [g('x', 'in_progress', '2026-05-01'), g('y', 'in_progress', '2026-05-02')];
    expect(pickDefaultGroup(list, [w('x', { reflectionsPending: 2 }), w('y', { ratersLow: null, noGoal: null })]).id).toBe('x');
  });
  it('沒有任何待辦、沒有工作台資料或工作台裡沒有這個班：退回原本的規則', () => {
    const list = [g('a', 'in_progress', '2026-03-01'), g('b', 'closed', '2026-09-01')];
    expect(pickDefaultGroup(list, [w('a'), w('b')]).id).toBe('a');
    expect(pickDefaultGroup(list, []).id).toBe('a');
    expect(pickDefaultGroup(list, undefined).id).toBe('a');
    expect(pickDefaultGroup(list, [w('not-in-list', { notDone: 9 })]).id).toBe('a');
  });
});
