// 題庫版本比對（伺服器端）：規則與 src/survey/utils/comparable.js 相同，改一邊要同步另一邊。
export function isComparable(a, b) {
  const x = a?.result ?? {};
  const y = b?.result ?? {};
  if (x.itemVersion && y.itemVersion) return x.itemVersion === y.itemVersion;
  if (x.maxScore == null || y.maxScore == null) return true;
  return x.maxScore === y.maxScore;
}

/** 只留人數最多的那一版（同數量取較新的）。 */
export function mainVersion(submissions) {
  const buckets = [];
  for (const s of [...submissions].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))) {
    const b = buckets.find((x) => isComparable(x[0], s));
    if (b) b.push(s); else buckets.push([s]);
  }
  return buckets.reduce((best, b) => (b.length > best.length ? b : best), buckets[0] ?? []);
}
