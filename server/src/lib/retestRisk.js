// Sprint T1 第 7 節：哪些進行中的班，有人「課前做得太晚，前後測間隔太短」。
//
// 個人複測開放日：有「課後複測」階段 → 該階段的開始日；沒有 → 課前完成日 + 21 天與截止前 7 天取早的（nextStep.js 的規則）。
// 開放日距離課前完成日不到 14 天，前後測的分數變化就沒有參考價值。只回班級名稱與人數，沒有任何名單。
import { getGroupPhase, normalizeSubmission } from './helpers.js';
import { learnerIdsOf } from './learners.js';
import { stagesOf, hasCustomStages, stageStart } from './stages.js';

export const RETEST_MIN_GAP_DAYS = 14;
const DAY = 86400000;

export function retestRiskGroups(db, now = Date.now()) {
  const out = [];
  for (const g of db.data.groups ?? []) {
    if (g.archivedAt || getGroupPhase(g) !== 'in_progress') continue;
    const learners = new Set(learnerIdsOf(db, g));
    if (!learners.size) continue;
    const post = hasCustomStages(g) ? stagesOf(g).find((s) => s.type === 'post') : null;
    const end = g.endDate ? Date.parse(g.endDate) : Infinity;
    const firstPre = new Map();
    for (const raw of db.data.submissions ?? []) {
      const s = normalizeSubmission(raw);
      if (s.raterType !== 'self' || !learners.has(s.userId) || (s.phase ?? 'pre') !== 'pre' || s.groupId !== g.id) continue;
      const t = Date.parse(s.createdAt);
      if (Number.isFinite(t) && (!firstPre.has(s.userId) || t < firstPre.get(s.userId))) firstPre.set(s.userId, t);
    }
    let risky = 0;
    for (const pre of firstPre.values()) {
      const opens = post ? stageStart(post).getTime() : Math.min(pre + 21 * DAY, end - 7 * DAY);
      if (opens - pre < RETEST_MIN_GAP_DAYS * DAY) risky += 1;
    }
    if (risky > 0) out.push({ id: g.id, name: g.name, companyName: g.companyName ?? '', endDate: g.endDate ?? null, risky, preDone: firstPre.size, learners: learners.size });
  }
  return out.sort((a, b) => b.risky - a.risky);
}
