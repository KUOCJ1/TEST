// 班級總覽的成員資料列用到的小工具（純函式）。
//
// 作答（submission）的 userId 是「填答的人」，rateeId 才是「被評的人」。自評兩者相同；
// 360° 他評（含管理後台批次匯入的他評）userId 是評分者。所以班級總覽的「成員成績」只能用自評：
// 如果把他評也算進去，評分者會被當成「拿到別人給的分數的成員」。

import { MIN_GROUP } from './privacyThreshold.js';

const RATER_ORDER = ['manager', 'peer', 'subordinate'];

export const isSelf = (s) => (s.raterType ?? 'self') === 'self';

/** 只留自評。 */
export const selfSubmissions = (subs) => (subs ?? []).filter(isSelf);

function latestOthers(subs, rateeId) {
  const latest = new Map();
  for (const s of subs ?? []) {
    if (isSelf(s) || s.rateeId !== rateeId) continue;
    const key = `${s.raterType}|${s.userId}`;
    const cur = latest.get(key);
    if (!cur || new Date(s.createdAt) >= new Date(cur.createdAt)) latest.set(key, s);
  }
  return [...latest.values()].filter((s) => typeof s.result?.total === 'number');
}

/**
 * 某位受評者收到的他評「人數」（每位評分者只取最新一筆）：給「360° 他評收齊狀況」面板用，只有人數、沒有分數。
 * 沒有他評回 null。
 */
export function othersCounts(subs, rateeId) {
  const rows = latestOthers(subs, rateeId);
  if (rows.length === 0) return null;
  return { count: rows.length, byType: Object.fromEntries(RATER_ORDER.map((t) => [t, rows.filter((s) => s.raterType === t).length])) };
}

/**
 * 某位受評者收到的他評摘要（給成員比較表與總覽卡片顯示）。沒有他評回 null。
 * 隱私門檻與「360° 他評收齊狀況」、個人 360° 報告同一套（MIN_GROUP，預設 3）：
 *   - 他評合計少於門檻，或同儕／部屬任一類有人但少於門檻 → 回 `{ hidden: true, threshold }`，
 *     **不含平均、人數或類型拆分**，畫面只能寫「他評未達 N 人」（人數與平均很容易推回評分者）；
 *   - 主管通常只有 1 位，單獨 1 位主管不算不足（但合計仍要達門檻）。
 * 達門檻才回 `{ count, avgTotal, byType }`。
 */
export function othersSummary(subs, rateeId, threshold = MIN_GROUP) {
  const rows = latestOthers(subs, rateeId);
  if (rows.length === 0) return null;
  const byType = Object.fromEntries(RATER_ORDER.map((t) => [t, rows.filter((s) => s.raterType === t).length]));
  const low = ['peer', 'subordinate'].some((t) => byType[t] > 0 && byType[t] < threshold);
  if (rows.length < threshold || low) return { hidden: true, threshold };
  const avgTotal = Math.round((rows.reduce((sum, s) => sum + s.result.total, 0) / rows.length) * 10) / 10;
  return { count: rows.length, avgTotal, byType };
}
