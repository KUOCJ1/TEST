// 「以構面為主」的個人報告（REPORT = 'focus'）共用的計算：最弱兩構面與做法、和上一次、和班級平均。
import { startersFor } from '../data/goal-starters.js';
import { isSelf } from './ownSubmissions.js';
import { isComparable } from './comparable.js';

/** 同一人、同一份、同版本題庫的上一次自評；沒有就回 null。 */
export function previousOf(submissions, sub) {
  if (!sub) return null;
  return (submissions ?? [])
    .filter((s) => s.id !== sub.id && s.userId === sub.userId && isSelf(s) && s.assessmentId === sub.assessmentId
      && new Date(s.createdAt) < new Date(sub.createdAt) && isComparable(s, sub))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] ?? null;
}

export const signedDelta = (n) => (Math.abs(n) < 0.05 ? '±0.0' : `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}`);

export function focusModel(result, { previous = null, benchmarkDims = null } = {}) {
  const prev = new Map((previous?.result?.dimensions ?? []).map((d) => [d.id, d.average]));
  const bench = new Map((benchmarkDims ?? []).map((d) => [d.id, d.percent / 20])); // 百分比換回 5 分制
  const rows = result.dimensions.map((d) => ({ ...d, delta: prev.has(d.id) ? d.average - prev.get(d.id) : null, bench: bench.get(d.id) ?? null }));
  const weakest = [...rows].sort((a, b) => a.average - b.average).slice(0, 2).map((d) => ({ ...d, actions: startersFor(result.assessmentId, d.id).slice(0, 3) }));
  return { rows, weakest, hasPrevious: prev.size > 0, hasBench: bench.size > 0 };
}
