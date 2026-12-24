// 一班多份問卷（docs/PROJECT_LAYER.md 第 4 節）：班級除了主要評量，還可以附加其他一般評量。
//
// 歸屬用 surveyGroupId，刻意不寫 groupId（和課後問卷同一個做法）：主要評量的完成率、報告、提醒都靠 groupId 判斷，
// 寫進去就會混在一起。凡是「groupId 為 null 就用評量 id 反查」的地方，都要排除有 surveyGroupId 的作答。
// 教練只看得到以本班名義送出的那一次；學員掛上之前做的、之後自己重做的，都不屬於這個班。
import { isArchived } from './groupArchive.js';
import { isStrictPrivacy } from './compassPrivacy.js';
import { getGroupPhase } from './helpers.js';

// 接班準備度是個人的升任意願，和領導力羅盤一樣有自己的流程，不當附加問卷。
const NOT_ATTACHABLE = new Set(['succession-intent']);

/** 能不能當附加問卷的「一般評量」（課後問卷是 classOnly，另外處理）。 */
export const isAttachable = (a) => Boolean(a?.enabled) && !a.retired && !a.classOnly && !isStrictPrivacy(a.id) && !NOT_ATTACHABLE.has(a.id);

/** 清洗教練送來的附加清單：不存在、停用、不能附加、和主要評量相同的都拿掉。 */
export const sanitizeExtras = (db, ids, primaryId) => (Array.isArray(ids) ? [...new Set(ids)] : [])
  .filter((id) => id !== (primaryId ?? 'ai-competency'))
  .filter((id) => (db.data.assessments ?? []).some((a) => a.id === id && ((a.classOnly && a.enabled) || isAttachable(a))))
  .slice(0, 5);

/** 這個班附加的一般評量（不含課後問卷）。 */
export const generalExtras = (db, group) => (group.extraAssessmentIds ?? [])
  .filter((id) => id !== (group.assessmentId ?? 'ai-competency') && (db.data.assessments ?? []).some((a) => a.id === id && isAttachable(a)));

export const isExtraSubmission = (s, group, assessmentId) => s.surveyGroupId === group.id
  && (s.assessmentId ?? 'ai-competency') === assessmentId && (s.raterType ?? 'self') === 'self';

/**
 * 學員還沒交這份附加問卷的班（已截止的不算）。phase 供呼叫端判斷「還沒開放」。
 * 這份同時是他另一個班的主要評量時，作答一律算那個班，這裡回空陣列——評量清單的提示與送出時的歸屬用同一個判斷，
 * 學員才不會在沒看到提示的情況下，把結果交給附加這份問卷的班。
 */
export function pendingExtraGroups(db, userId, assessmentId) {
  const mine = (db.data.groups ?? []).filter((g) => !isArchived(g) && (g.memberIds ?? []).includes(userId));
  if (mine.some((g) => (g.assessmentId ?? 'ai-competency') === assessmentId)) return [];
  return mine
    .filter((g) => generalExtras(db, g).includes(assessmentId))
    .filter((g) => !(db.data.submissions ?? []).some((s) => s.userId === userId && isExtraSubmission(s, g, assessmentId)))
    .map((group) => ({ group, phase: getGroupPhase(group) }))
    .filter((x) => x.phase === 'in_progress' || x.phase === 'not_started');
}
