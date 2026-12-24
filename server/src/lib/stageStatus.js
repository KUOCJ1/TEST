// Sprint T2／T3：每個階段的完成狀況（班級彙總；個人格由 personStageDone 算，T3 的矩陣用）。
//
// 完成條件只用既有資料（設計說明 docs/CLASS_TIMELINE.md 第 3 節）。隱私：
//   目標設定、30／60 天追蹤、嚴格隱私題庫（羅盤）的他評，是「只給人數」的階段——個人是否完成一律不回傳，
//   班級彙總在受測者少於 MIN_GROUP 位時連人數也不回（hidden）。這個判斷在伺服器，不是前端藏。
import { normalizeSubmission } from './helpers.js';
import { learnerIdsOf } from './learners.js';
import { stagesOf, stageState } from './stages.js';
import { isStrictPrivacy } from './compassPrivacy.js';
import { COURSE_SURVEY_ID } from './courseSurvey.js';
import { reflectionOf } from './coaching.js';
import { MIN_GROUP } from './privacyThreshold.js';

const GROUP_MIN = MIN_GROUP;
const COUNT_ONLY_TYPES = new Set(['goal', 'followup']);
/** 這個階段的個人完成與否，教練看不到（只給人數）。 */
export const isCountOnlyStage = (group, stage) => COUNT_ONLY_TYPES.has(stage.type)
  || (stage.type === 'rater360' && isStrictPrivacy(group.assessmentId ?? 'ai-competency'));

const sameAssessment = (g, group) => (g.assessmentId ?? 'ai-competency') === (group.assessmentId ?? 'ai-competency');

/** 算一次、供整個班的所有階段與所有人共用。 */
export function buildStageContext(db, group) {
  const learners = learnerIdsOf(db, group);
  const own = group.assessmentId ?? 'ai-competency';
  const subs = db.data.submissions.map(normalizeSubmission).filter((s) => s.assessmentId !== COURSE_SURVEY_ID && (s.groupId
    ? s.groupId === group.id
    : !s.surveyGroupId && (group.memberIds ?? []).includes(s.userId) && s.assessmentId === own));
  const self = new Map(); // `${userId}|${phase}` → true
  for (const s of subs) if (s.raterType === 'self') self.set(`${s.userId}|${s.phase ?? 'pre'}`, true);
  const sessions = (db.data.coachingSessions ?? []).filter((x) => x.groupId === group.id);
  return { db, group, learners, learnerSet: new Set(learners), subs, self, sessions };
}

function ratersEnough(ctx, ratee) {
  const latest = new Map();
  for (const s of ctx.subs) {
    if (s.raterType === 'self' || s.rateeId !== ratee) continue;
    latest.set(`${s.raterType}|${s.userId}`, s);
  }
  const by = { peer: 0, subordinate: 0, total: latest.size };
  for (const s of latest.values()) if (by[s.raterType] !== undefined) by[s.raterType] += 1;
  return !(by.total < GROUP_MIN || (by.peer > 0 && by.peer < GROUP_MIN) || (by.subordinate > 0 && by.subordinate < GROUP_MIN));
}

/** 這位受測者在這個階段：true 完成、false 還沒、null 不適用或沒有資料來源（例如上課出席）。 */
export function personStageDone(ctx, userId, stage) {
  const { db, group } = ctx;
  switch (stage.type) {
    case 'roster': return true;
    case 'pre': return ctx.self.has(`${userId}|pre`);
    case 'post': return ctx.self.has(`${userId}|post`);
    case 'rater360': return ratersEnough(ctx, userId);
    case 'goal': return (db.data.goals ?? []).some((g) => g.userId === userId && sameAssessment(g, group));
    case 'practice': {
      const mine = ctx.sessions.filter((s) => (s.participantIds ?? []).includes(userId));
      if (!mine.length) return null;
      return mine.every((s) => reflectionOf(db, s.id, userId));
    }
    case 'followup': {
      const recs = (db.data.courseFollowUps ?? []).filter((r) => r.userId === userId && r.groupId === group.id);
      if (!recs.length) return null;
      return recs.every((r) => Boolean(r.completedAt));
    }
    default: return null; // session（沒有出席資料）、report（班級層級）
  }
}

/** 每個階段的班級彙總。 */
export function stageProgressForGroup(db, group, now = Date.now()) {
  const ctx = buildStageContext(db, group);
  const n = ctx.learners.length;
  return stagesOf(group).map((stage) => {
    const state = stageState(stage, new Date(now));
    const countOnly = isCountOnlyStage(group, stage);
    const base = { id: stage.id, type: stage.type, state, countOnly, available: true, hidden: false, done: null, total: null, rate: null, overdue: false };
    if (stage.type === 'session') return { ...base, available: false }; // 沒有出席資料
    if (stage.type === 'report') {
      const done = group.reportExports?.client?.at ? 1 : 0;
      return { ...base, done, total: 1, rate: done * 100, overdue: state === 'past' && !stage.optional && !done };
    }
    let done; let total;
    if (stage.type === 'roster') {
      const target = Number(group.targetHeadcount) > 0 ? Number(group.targetHeadcount) : n;
      done = n; total = Math.max(target, n);
    } else {
      const flags = ctx.learners.map((id) => personStageDone(ctx, id, stage)).filter((v) => v !== null);
      if (!flags.length) return { ...base, available: false };
      total = flags.length; done = flags.filter(Boolean).length;
    }
    // 只給人數的階段：受測者不到 MIN_GROUP 位時連人數都不回（個人答案會等於班級彙總）
    if (countOnly && n < GROUP_MIN) return { ...base, hidden: true };
    const rate = total > 0 ? Math.round((done / total) * 100) : null;
    return { ...base, done, total, rate, overdue: state === 'past' && !stage.optional && total > 0 && done < total };
  });
}
