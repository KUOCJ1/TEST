// 教練看得到哪些作答（2026-12-24 決策）。教練的所有讀取路徑都用這裡判斷，不要各自用成員名單放行。
//
// 看得到：自己名下（未封存）班級成員、且屬於這個班的結果——
//   - 以本班名義送出的（主要評量記在 groupId；附加問卷記在 surveyGroupId，見 extraAssessments.js）
//   - 沒有班級歸屬、但和本班主要評量相同的（例如開班前做的）
//   - 別人給成員的他評，只要不屬於成員的另一個班（他評的 groupId 是評分者的班）
// 看不到：成員自己另外做的別份評量、成員在別的班的作答。管理員不經過這裡。
const assessmentOf = (s) => s.assessmentId ?? 'ai-competency';

export function coachScope(db, coachId) {
  const groups = db.data.groups ?? [];
  const mine = groups.filter((g) => g.coachId === coachId && !g.archivedAt);
  const byId = new Map(groups.map((g) => [g.id, g]));
  return (s) => {
    const subject = s.rateeId ?? s.userId;
    const assessmentId = assessmentOf(s);
    return mine.some((g) => {
      if (!(g.memberIds ?? []).includes(subject)) return false;
      const own = assessmentId === (g.assessmentId ?? 'ai-competency');
      if (s.surveyGroupId) return s.surveyGroupId === g.id && (g.extraAssessmentIds ?? []).includes(assessmentId);
      if (!own) return false;
      if (s.groupId === g.id) return true;
      if (!s.groupId) return true;
      return (s.raterType ?? 'self') !== 'self' && !(byId.get(s.groupId)?.memberIds ?? []).includes(subject);
    });
  };
}

/** 這位教練的班裡，有沒有「這位學員＋這份評量」。 */
export const coachHasAssessment = (db, coachId, userId, assessmentId) => (db.data.groups ?? []).some((g) => g.coachId === coachId && !g.archivedAt
  && (g.memberIds ?? []).includes(userId)
  && [g.assessmentId ?? 'ai-competency', ...(g.extraAssessmentIds ?? [])].includes(assessmentId));
