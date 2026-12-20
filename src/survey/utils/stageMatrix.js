// Sprint T3：矩陣的顯示規則（伺服器已把隱私處理好：目標／追蹤／羅盤他評的個人格是 'class-only'）。
export const CELL_LABEL = {
  done: '完成', current: '進行中', soon: '3 天內到期', overdue: '逾期', upcoming: '未開始',
  'class-only': '僅班級人數', unrecorded: '未記錄', none: '—',
};
export const CELL_TONE = {
  done: 'bg-emerald-50 text-emerald-700', current: 'bg-slate-100 text-ink-800', soon: 'bg-amber-50 text-amber-800',
  overdue: 'bg-red-50 text-red-700', upcoming: 'bg-white text-ink-50 ring-1 ring-slate-200', unrecorded: 'bg-white text-ink-50 ring-1 ring-slate-200', none: 'text-ink-50',
};
export const LIGHT_TEXT = { red: '需要處理', yellow: '留意', green: '正常' };

export const FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'attention', label: '需要關注' },
  { id: 'overdue', label: '有逾期' },
  { id: 'stage-open', label: '本階段未完成' },
];

/** 「本階段」：點了時間軸色塊就是那一站；沒點就是進行中的那一站，再沒有就下一個未到的。 */
export function focusStageOf(columns, selectedStageId) {
  return columns.find((c) => c.id === selectedStageId)
    ?? columns.find((c) => c.state === 'current')
    ?? columns.find((c) => c.state === 'upcoming')
    ?? columns[columns.length - 1] ?? null;
}

const OPEN = new Set(['current', 'soon', 'overdue', 'upcoming']);

export function filterRows(rows, { filter, query, stageId }) {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => {
    if (q && !r.name.toLowerCase().includes(q)) return false;
    if (filter === 'attention') return r.light !== 'green';
    if (filter === 'overdue') return r.overdueCount > 0;
    if (filter === 'stage-open') return stageId ? OPEN.has(r.cells[stageId]) : false;
    return true;
  });
}

/** 這個人逾期的階段名稱（個人側欄與提醒按鈕用）。 */
export const overdueColumnsOf = (row, columns) => columns.filter((c) => row.cells[c.id] === 'overdue');

export function columnSummary(c) {
  if (c.hidden) return '受測者少於 3 位，不顯示人數';
  if (c.total === null || !c.available) return c.type === 'session' ? '沒有出席資料' : '沒有可統計的資料';
  const base = `${c.done}／${c.total}`;
  if (c.overduePeople > 0 && c.daysOverdue) return `${base}，${c.overduePeople} 人逾期 ${c.daysOverdue} 天`;
  return base;
}
