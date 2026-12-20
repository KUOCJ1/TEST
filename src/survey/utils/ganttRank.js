// Sprint T4：教練首頁甘特圖的排序與時間軸範圍。
// 排序（需求單）：落後 → 注意 → 正常 → 尚未開始；「可以結案」的班放最後一列。
import { classStatus } from './classStatus.js';
import { stageEnd, stageStart } from './stages.js';

const DAY = 86400000;
export const RANK_LABEL = { 0: '落後', 1: '注意', 2: '正常', 3: '尚未開始', 4: '可以結案' };

/** 一個班在甘特圖上的狀態與排序。entry 是 /workbench 的 timeline 項目。 */
export function ganttEntry(entry, now = new Date()) {
  const status = classStatus(entry, now);
  const notStarted = status.stages.length > 0 && status.stages.every((s) => s.state === 'upcoming');
  let rank = status.light === 'red' ? 0 : status.light === 'yellow' ? 1 : 2;
  if (notStarted && rank === 2) rank = 3;
  if (entry.closable) rank = 4;
  const nextDays = status.next ? status.next.days : Number.MAX_SAFE_INTEGER;
  return { ...entry, status, rank, rankLabel: RANK_LABEL[rank], nextDays };
}

export function sortGantt(entries, now = new Date()) {
  return entries.map((e) => ganttEntry(e, now)).sort((a, b) => a.rank - b.rank || a.nextDays - b.nextDays || a.name.localeCompare(b.name, 'zh-Hant'));
}

/** 時間軸範圍：涵蓋今天前後與所有（非結案）班的階段；最長 270 天，超過就以今天往前 14 天為起點。 */
export function ganttRange(entries, now = new Date()) {
  const live = entries.filter((e) => !e.closable);
  let from = now.getTime() - 14 * DAY;
  let to = now.getTime() + 30 * DAY;
  for (const e of live) {
    for (const s of e.status.stages) {
      from = Math.min(from, stageStart(s).getTime());
      to = Math.max(to, stageEnd(s).getTime());
    }
  }
  if (to - from > 270 * DAY) { from = now.getTime() - 14 * DAY; to = from + 270 * DAY; }
  return { from, to, span: to - from };
}

/** 一個階段在時間軸上的位置（百分比；超出範圍的部分裁掉，完全在外面回 null）。 */
export function barPosition(stage, range) {
  const a = Math.max(stageStart(stage).getTime(), range.from);
  const b = Math.min(stageEnd(stage).getTime(), range.to);
  if (b < a) return null;
  return { left: ((a - range.from) / range.span) * 100, width: Math.max(((b - a) / range.span) * 100, 0.8) };
}
export const todayPercent = (range, now = new Date()) => ((now.getTime() - range.from) / range.span) * 100;
