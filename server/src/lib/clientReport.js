import { randomUUID } from 'node:crypto';
import { clientMinOf } from './clientThreshold.js';
import { isComparable, mainVersion } from './comparable.js';
import { completionState } from './completion.js';
import { normalizeSubmission } from './helpers.js';
import { learnerIdsOf, staffIdsOf } from './learners.js';

// 給客戶窗口的班級彙總報告（M3；docs/CLIENT_PM_ROLE.md 第 9 節）。
// 教練發布的那一刻由伺服器算好存成固定版本，窗口只讀這一份：不即時計算、不含任何個人資料。
export const NO_REPORT = new Set(['leadership-compass', 'ai-individual', 'wpv-leader', 'succession-intent', 'ai-course-post']); // 有專屬規則或敏感的評量，請教練另外提供
const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
/** 人數分布：窗口知道有哪些人完成，所以任一格只有 1 到（門檻−1）人、或所有人都在同一格時整組不給（回 null）。 */
const safeCounts = (counts, min) => { const xs = Object.values(counts).filter((n) => n > 0); return xs.length > 1 && xs.every((n) => n >= min) ? counts : null; };
const later = (a, b) => !a || new Date(b.createdAt) >= new Date(a.createdAt);

/** 和教練看到的客戶版班級報告同一批作答：主要評量的自評，不含被排除的人、教練與管理員。 */
function selfSubs(db, group) {
  const skip = new Set([...(group.excludedUserIds ?? []), ...staffIdsOf(db, group)]);
  const members = new Set(group.memberIds ?? []);
  return db.data.submissions.map(normalizeSubmission).filter((s) => s.raterType === 'self' && !skip.has(s.userId) && Array.isArray(s.result?.dimensions)
    && s.assessmentId === group.assessmentId && !s.surveyGroupId && (s.groupId ? s.groupId === group.id : members.has(s.userId)));
}
const latestBy = (subs) => { const m = new Map(); for (const s of subs) if (later(m.get(s.userId), s)) m.set(s.userId, s); return m; };

function prePost(subs, main, min) {
  const same = subs.filter((s) => isComparable(main[0], s));
  const pre = latestBy(same.filter((s) => (s.phase ?? 'pre') === 'pre')); const post = latestBy(same.filter((s) => s.phase === 'post'));
  const pairs = [...pre.keys()].filter((id) => post.has(id)).map((id) => [pre.get(id).result, post.get(id).result, id]);
  const count = (xs) => safeCounts({ improved: xs.filter((x) => x > 0.001).length, same: xs.filter((x) => Math.abs(x) <= 0.001).length, declined: xs.filter((x) => x < -0.001).length }, min) ?? { improved: null, same: null, declined: null };
  const dim = (r, id) => r.dimensions.find((d) => d.id === id)?.average ?? 0;
  return {
    pairedIds: pairs.map((p) => p[2]), n: pairs.length,
    preTotal: r1(avg(pairs.map(([a]) => a.total))), postTotal: r1(avg(pairs.map(([, b]) => b.total))), delta: r1(avg(pairs.map(([a, b]) => b.total - a.total))),
    ...count(pairs.map(([a, b]) => b.total - a.total)),
    dimensions: (main[0]?.result.dimensions ?? []).map(({ id }) => {
      const a = r1(avg(pairs.map(([x]) => dim(x, id)))); const b = r1(avg(pairs.map(([, y]) => dim(y, id))));
      return { id, pre: a, post: b, delta: r2(b - a), ...count(pairs.map(([x, y]) => dim(y, id) - dim(x, id))) };
    }).sort((x, y) => y.delta - x.delta),
  };
}

/** 算出要給窗口的內容；不能給時回 { error }。basis 只留在伺服器，用來擋「兩版相減」。 */
export function buildClientReport(db, group) {
  const min = clientMinOf(group.assessmentId);
  if (NO_REPORT.has(group.assessmentId)) return { error: '這份評量的報告不能從這裡發布，請由教練另外提供。' };
  if (completionState(db, group).open) return { error: '施測還沒結束。請在截止後再發布。' };
  const subs = selfSubs(db, group);
  const latest = [...latestBy(subs).values()];
  const main = mainVersion(latest); const excluded = latest.length - main.length;
  if (main.length < min) return { error: `完成人數少於 ${min} 位，為保護個人資料不能發布。` };
  const basis = main.map((s) => ({ userId: s.userId, submissionId: s.id }));
  // 和之前發布過的任何一版相比，變動的人數不是 0 就要達到門檻，否則兩版的平均相減會推出個人分數。
  const key = (b) => `${b.userId}|${b.submissionId}`;
  for (const old of (db.data.clientReports ?? []).filter((r) => r.groupId === group.id)) {
    const a = new Set(old.basis.map(key)); const b = new Set(basis.map(key));
    const changed = new Set([...old.basis.filter((x) => !b.has(key(x))), ...basis.filter((x) => !a.has(key(x)))].map((x) => x.userId)).size;
    if (changed > 0 && changed < min) return { error: `和之前發布的版本只差 ${changed} 人，兩版相減會推出個人分數，所以不能重新發布。` };
  }
  const { pairedIds, ...chapter } = prePost(subs, main, min);
  const unpaired = main.length - chapter.n; // 只差一兩個人時，全班平均與配對平均相減同樣會推出個人
  const pairedMoved = (db.data.clientReports ?? []).filter((r) => r.groupId === group.id && r.basis.some((b) => b.paired)).some((r) => {
    const old = new Set(r.basis.filter((b) => b.paired).map((b) => b.userId)); const now = new Set(pairedIds);
    const n = [...old].filter((x) => !now.has(x)).length + pairedIds.filter((x) => !old.has(x)).length;
    return n > 0 && n < min;
  });
  const showPaired = chapter.n >= min && (unpaired === 0 || unpaired >= min) && !pairedMoved;
  const results = main.map((s) => s.result);
  const levels = {};
  for (const r of results) if (r.level?.id) levels[r.level.id] = (levels[r.level.id] ?? 0) + 1;
  const mean = (get) => avg(results.map(get).filter((x) => typeof x === 'number'));
  return {
    basis: basis.map((b) => ({ ...b, paired: showPaired && pairedIds.includes(b.userId) })),
    data: {
      group: { name: group.name, companyName: group.companyName ?? '', assessmentId: group.assessmentId, startDate: group.startDate || null, endDate: group.endDate || null, groupComment: group.groupComment ?? '', groupTips: group.groupTips ?? [] },
      memberCount: Math.max(learnerIdsOf(db, group).length, main.length + excluded), respondents: main.length, excludedOldVersion: excluded, minRequired: min,
      avgTotal: r1(mean((r) => r.total)), avgPercent: Math.round(mean((r) => r.percent)), maxScore: results[0].maxScore ?? null, levels: safeCounts(levels, min),
      dimensions: results[0].dimensions.map((d) => {
        const all = results.map((r) => r.dimensions.find((x) => x.id === d.id)).filter(Boolean);
        return { id: d.id, name: d.name, percent: Math.round(avg(all.map((x) => x.percent ?? 0))) };
      }),
      prePost: showPaired ? chapter : null,
    },
  };
}

const ofGroup = (db, groupId) => (db.data.clientReports ??= []).filter((r) => r.groupId === groupId);
export const releasedReport = (db, groupId) => ofGroup(db, groupId).find((r) => r.data) ?? null;
/** 撤回：內容刪掉，只留「用了哪幾筆作答」，之後重新發布時仍要比對。 */
export function withdrawReport(db, groupId) { for (const r of ofGroup(db, groupId)) if (r.data) { r.data = null; r.withdrawnAt = new Date().toISOString(); } }
export function releaseReport(db, group, built, by) {
  withdrawReport(db, group.id);
  const report = { id: randomUUID(), groupId: group.id, releasedAt: new Date().toISOString(), releasedBy: by, withdrawnAt: null, data: built.data, basis: built.basis };
  db.data.clientReports.push(report);
  return report;
}
