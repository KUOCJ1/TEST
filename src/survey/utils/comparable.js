// 題庫版本比對：兩份作答的分數能不能放在一起平均、相減、算百分位。
//
// 題庫改版後（例如 AI 職能 37 題 → 48 題）滿分不同，舊結果是快照、不重算，所以新舊總分不能混在一起。
// 規則只寫在這裡（伺服器端常模用 server/src/lib/comparable.js，同一套規則）：
//  - 兩份都有 itemVersion：版本相同才可比。
//  - 有一份沒有（加上版本欄位之前的作答）：滿分相同才可比。
const resultOf = (x) => x?.result ?? x ?? {};

export function isComparable(a, b) {
  const x = resultOf(a);
  const y = resultOf(b);
  if (x.itemVersion && y.itemVersion) return x.itemVersion === y.itemVersion;
  if (x.maxScore == null || y.maxScore == null) return true;
  return x.maxScore === y.maxScore;
}

/** 只留「人數最多的那一版」（同數量取較新的）；excluded 是被排除的筆數，畫面要講清楚。 */
export function mainVersion(submissions) {
  const buckets = [];
  const sorted = [...(submissions ?? [])].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  for (const s of sorted) {
    const b = buckets.find((x) => isComparable(x[0], s));
    if (b) b.push(s); else buckets.push([s]);
  }
  const main = buckets.reduce((best, b) => (b.length > best.length ? b : best), buckets[0] ?? []);
  const keep = new Set(main);
  return { main: (submissions ?? []).filter((s) => keep.has(s)), excluded: (submissions ?? []).length - main.length };
}

/** 常模（全站或班級）和這份結果不同版時，不拿來比較。 */
export function benchmarkFor(result, benchmark) {
  if (!benchmark) return null;
  return isComparable(result, benchmark) ? benchmark : null;
}

/** 有舊版作答被排除時的說明；沒有就回空字串。 */
export const oldVersionNote = (n, unit = '人') => (n > 0 ? `另有 ${n} ${unit}是改版前的題庫作答，滿分不同，未納入平均與比較。` : '');
