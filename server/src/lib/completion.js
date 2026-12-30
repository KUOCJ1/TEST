// 「這一班誰還沒完成主要評量」的唯一判斷：教練催交信與客戶窗口的進度、催辦共用（docs/CLIENT_PM_ROLE.md 第 1 節第 7 項）。
import { getGroupPhase, normalizeSubmission } from './helpers.js';
import { COURSE_SURVEY_ID } from './courseSurvey.js';
import { learnerIdsOf } from './learners.js';
import { inviteState } from './memberInvites.js';
import { hasCustomStages, stagesOf, stageState } from './stages.js';

export function completionState(db, group, now = new Date()) {
  const inProgress = getGroupPhase(group, now) === 'in_progress';
  // 班級截止後，只要還有「作答型階段」（課前／課後，含選填）開放中，仍可對那個階段的未完成者寄。
  const openTypes = new Set(hasCustomStages(group)
    ? stagesOf(group).filter((s) => (s.type === 'pre' || s.type === 'post') && stageState(s, now) === 'current').map((s) => s.type)
    : []);
  const memberIds = new Set(group.memberIds ?? []);
  const selfSubs = db.data.submissions.map(normalizeSubmission)
    .filter((n) => n.raterType === 'self' && n.assessmentId !== COURSE_SURVEY_ID && (n.groupId
      ? n.groupId === group.id
      : !n.surveyGroupId && memberIds.has(n.userId) && n.assessmentId === group.assessmentId));
  const preDone = new Set(selfSubs.filter((n) => (n.phase ?? 'pre') === 'pre').map((n) => n.userId));
  const postDone = new Set(selfSubs.filter((n) => n.phase === 'post').map((n) => n.userId));
  const members = learnerIdsOf(db, group).map((id) => db.data.users.find((u) => u.id === id));
  const invites = (db.data.memberInvites ?? []).filter((i) => i.groupId === group.id && inviteState(i) === 'invited');
  const allowPre = inProgress || openTypes.has('pre');
  const allowPost = inProgress || openTypes.has('post');
  const preLeft = members.filter((m) => !preDone.has(m.id));
  const chasePre = allowPre && (preLeft.length > 0 || invites.length > 0);
  return {
    open: inProgress || openTypes.size > 0, openTypes, members, invites, preDone, postDone, chasePre,
    left: chasePre ? preLeft : allowPost ? members.filter((m) => preDone.has(m.id) && !postDone.has(m.id)) : [],
  };
}
