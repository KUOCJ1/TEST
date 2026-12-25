import { getAssessment } from '../data/assessments/index.js';
import { isSelf } from './ownSubmissions.js';

/**
 * 還有幾位同事等我評分，逐份評量列出（首頁「下一步」與導覽列的待辦數字共用）。
 *  - 一般 360° 題庫：只算「班級指定的就是這份評量」的同班同學，而且這份還沒評過他（任何關係都算評過）。
 *    以前不看班級的評量，做 AI 評測的班也會被提醒「還有 N 位同事等你評分」。
 *  - 羅盤（嚴格隱私）要先被邀請才能評，所以算還沒填的邀請，不算同學人數。
 * members 的 groupIds 是和我同在的班；舊版伺服器沒有這個欄位時視為全部同班。
 */
export function pendingRatings({ assessments = [], mySubmissions = [], myGroups = [], groupMembers = [], raterInvites = [] }) {
  return assessments.flatMap((a) => {
    const config = getAssessment(a.id);
    if (!config?.SUPPORTS_360) return [];
    let count;
    if (config.STRICT_RATER_PRIVACY) count = raterInvites.filter((i) => i.assessmentId === a.id && !(i.usedPhases ?? []).length).length;
    else {
      const groups = new Set(myGroups.filter((g) => (g.assessmentId ?? 'ai-competency') === a.id).map((g) => g.id));
      const rated = new Set(mySubmissions.filter((s) => !isSelf(s) && (s.assessmentId ?? 'ai-competency') === a.id).map((s) => s.rateeId));
      count = groups.size ? groupMembers.filter((m) => !rated.has(m.id) && (!m.groupIds || m.groupIds.some((id) => groups.has(id)))).length : 0;
    }
    return count > 0 ? [{ assessmentId: a.id, assessmentName: a.name, count }] : [];
  });
}
