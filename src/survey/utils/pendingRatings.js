import { getAssessment } from '../data/assessments/index.js';
import { isSelf } from './ownSubmissions.js';

/**
 * 還有哪些同學等我評分（360°）。首頁「還有 N 位同事等你評分」與導覽列的 360° 徽章共用這一份，數字才會一致。
 *
 * 只看學員所屬班級的評量（主要＋附加）：那一班有支援 360°、而且學員目前看得到的評量，才計入那一班的同學。
 * 不能只看「平台上有沒有支援 360° 的評量」，否則不支援的班也會被叫去評同學。
 * 同一位同學在好幾班只算一次；同一份評量評過任何一種關係就算評過（系統不指派對象與關係，和 MultiRaterHome 同樣寬鬆）。
 * 領導力羅盤（嚴格隱私）要先受邀才能評，所以只算收到邀請、還沒填的，不算全班同學。
 *
 * @param {Array} data.assessments   GET /assessments（只含啟用中、看得到的）
 * @param {Array} data.myGroups      GET /groups/mine（含 assessmentId、extraAssessmentIds、memberIds）
 * @param {Array} data.groupMembers  GET /groups/mine/members（跨班的同學，不含自己）
 * @param {Array} data.raterInvites  GET /rater-invites/mine 的 toRate（我被邀請去評的）
 * @returns {{ count: number, assessment: object|null }} assessment 是第一份還有人沒評的評量
 */
export function pendingRatings({ assessments = [], mySubmissions = [], myGroups = [], groupMembers = [], raterInvites = [] }) {
  const pending = new Set();
  let assessment = null;
  for (const a of assessments) {
    const config = getAssessment(a.id);
    if (!config?.SUPPORTS_360) continue;
    const rated = new Set(mySubmissions.filter((s) => !isSelf(s) && (s.assessmentId ?? 'ai-competency') === a.id).map((s) => s.rateeId));
    const classmates = new Set(myGroups
      .filter((g) => (g.assessmentId ?? 'ai-competency') === a.id || (g.extraAssessmentIds ?? []).includes(a.id))
      .flatMap((g) => g.memberIds ?? []));
    const ids = config.STRICT_RATER_PRIVACY
      ? raterInvites.filter((i) => i.assessmentId === a.id && !(i.usedPhases ?? []).length).map((i) => i.rateeId)
      : groupMembers.map((m) => m.id).filter((id) => classmates.has(id) && !rated.has(id));
    if (ids.length > 0) assessment ??= a;
    ids.forEach((id) => pending.add(id));
  }
  return { count: pending.size, assessment };
}
