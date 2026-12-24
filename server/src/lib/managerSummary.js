import { isComparable } from './comparable.js';
import { isRetiredAssessment } from './retired.js';

// 主管看得到的評測摘要：全部是白名單，一欄一欄挑出來，不把 submission 或 result 整包往外傳。
const KIND = { 'ai-competency': 'score', disc: 'style', archetype: 'style', 'leadership-compass': 'compass' };
export const SHAREABLE = Object.keys(KIND);
export const STYLE_NOTE = '這是行為風格，沒有好壞高低，不作為人事決定的依據。';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const pct = (d) => (num(d.percent) != null ? Math.round(d.percent) : (num(d.score) != null && d.max > 0 ? Math.round((d.score / d.max) * 100) : null));
export const isSelf = (s) => (s.raterType ?? 'self') === 'self';
const newest = (list) => list.reduce((a, b) => (!a || new Date(b.createdAt) >= new Date(a.createdAt) ? b : a), null);

/** 這班或沒有班級的作答；別班的一律不給。課後問卷（surveyGroupId）不算。 */
export const inScope = (s, groupId, assessmentId) => (s.assessmentId ?? 'ai-competency') === assessmentId && !s.surveyGroupId && (!s.groupId || s.groupId === groupId);

export const shareableFor = (db) => SHAREABLE.filter((id) => (db.data.assessments ?? []).some((a) => a.id === id && a.enabled) && !isRetiredAssessment(db, id));

const dim = (d) => ({ id: d.id, name: d.name, percent: pct(d) });

function scoreSummary(selfs) {
  const latest = newest(selfs);
  const dims = (latest.result?.dimensions ?? []).map((d) => ({ ...dim(d), score: num(d.score), max: num(d.max), rating: d.rating?.label ?? null }));
  const ranked = [...dims].filter((d) => d.percent != null).sort((a, b) => b.percent - a.percent);
  const pre = newest(selfs.filter((s) => s.phase === 'pre')); const post = newest(selfs.filter((s) => s.phase === 'post'));
  let change = null;
  if (pre && post && isComparable(pre, post)) {
    const before = new Map((pre.result?.dimensions ?? []).map((d) => [d.id, pct(d)]));
    change = {
      total: { before: num(pre.result?.total), after: num(post.result?.total) },
      dimensions: (post.result?.dimensions ?? []).filter((d) => before.get(d.id) != null && pct(d) != null).map((d) => ({ id: d.id, name: d.name, before: before.get(d.id), after: pct(d) })),
    };
  }
  return { total: num(latest.result?.total), maxScore: num(latest.result?.maxScore), level: latest.result?.level?.badge ?? null, dimensions: dims, highest: ranked.slice(0, 2).map((d) => d.name), lowest: ranked.slice(-2).reverse().map((d) => d.name), change };
}

function styleSummary(selfs) {
  const r = newest(selfs).result ?? {};
  return { style: r.level?.badge ?? null, description: r.level?.desc ?? null, advice: r.level?.advice ?? null, dimensions: (r.dimensions ?? []).map(dim), note: STYLE_NOTE };
}

/** 單一評量的摘要。沒有同意由呼叫端擋；這裡只負責「同意之後給什麼」。others 是同意當下固定的羅盤他評平均（othersSnapshot.js）。 */
export function buildSummary(db, { learnerId, groupId, assessmentId, others = null }) {
  const rows = (db.data.submissions ?? []).filter((s) => (s.rateeId ?? s.userId) === learnerId && inScope(s, groupId, assessmentId));
  const selfs = rows.filter((s) => isSelf(s) && s.userId === learnerId && s.result);
  const base = { assessmentId, name: (db.data.assessments ?? []).find((a) => a.id === assessmentId)?.name ?? assessmentId, kind: KIND[assessmentId] };
  if (!selfs.length) return { ...base, completed: false };
  const latest = newest(selfs);
  const out = { ...base, completed: true, completedAt: latest.createdAt };
  if (base.kind === 'score') return { ...out, ...scoreSummary(selfs) };
  if (base.kind === 'style') return { ...out, ...styleSummary(selfs) };
  return { ...out, dimensions: (latest.result?.dimensions ?? []).map(dim), others };
}

/** 班級評測有沒有做完（不需要同意就能看的「是否完成」，不含分數與時間）。 */
export const classAssessmentDone = (db, learnerId, group) => (db.data.submissions ?? [])
  .some((s) => s.userId === learnerId && isSelf(s) && inScope(s, group.id, group.assessmentId ?? 'ai-competency'));
