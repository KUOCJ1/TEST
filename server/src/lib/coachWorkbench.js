// Sprint 29：教練「今天要做什麼」工作台。只回人數與每班的待辦數，沒有任何個人名單
// （延續「教練看不到誰沒設定目標」的隱私決定）。個別名單仍在各自原本的頁面（作答進度有名單，因為那是課程行政）。
import { normalizeSubmission, getGroupPhase } from './helpers.js';
import { groupWarnings } from './groupConsistency.js';
import { goalSummaryForGroup } from './goalActivity.js';
import { learningOptionsOf } from './learningOptions.js';
import { isStrictPrivacy } from './compassPrivacy.js';
import { COURSE_SURVEY_ID } from './courseSurvey.js';
import { pendingReflectionsForGroup } from './coaching.js';
import { MIN_GROUP } from './privacyThreshold.js';
import { learnerIdsOf } from './learners.js';
import { stagesOf } from './stages.js';
import { stageProgressForGroup } from './stageStatus.js';

const GROUP_MIN = MIN_GROUP; // 同儕／部屬少於這個數字視為「他評不足」

// X2：只算受測者（管理員、教練、停用帳號、被排除的人都不算）。
const members = (db, group) => learnerIdsOf(db, group).map((id) => db.data.users.find((u) => u.id === id));

export function workbenchForGroup(db, group, coachId) {
  const ms = members(db, group);
  const own = group.assessmentId ?? 'ai-competency';
  const subs = db.data.submissions.map(normalizeSubmission).filter((s) => s.assessmentId !== COURSE_SURVEY_ID && (s.groupId
    ? s.groupId === group.id
    : !s.surveyGroupId && group.memberIds.includes(s.userId) && s.assessmentId === own));
  const selfBy = new Map();
  for (const s of subs) {
    if (s.raterType !== 'self') continue;
    const cur = selfBy.get(s.userId);
    if (!cur || new Date(s.createdAt) >= new Date(cur.createdAt)) selfBy.set(s.userId, s);
  }
  const notDone = ms.filter((m) => !selfBy.has(m.id)).length;
  const uncommented = ms.filter((m) => selfBy.has(m.id) && !(selfBy.get(m.id).comments ?? []).some((c) => c.coachId === coachId)).length;

  // 360° 他評不足（嚴格隱私題庫不計：連完成狀態都不能讓教練知道）
  let ratersLow = null;
  if (!isStrictPrivacy(own) && subs.some((s) => s.raterType !== 'self')) {
    ratersLow = 0;
    for (const m of ms) {
      if (!selfBy.has(m.id)) continue;
      const latest = new Map();
      for (const s of subs) {
        if (s.raterType === 'self' || s.rateeId !== m.id) continue;
        latest.set(`${s.raterType}|${s.userId}`, s);
      }
      const by = { peer: 0, subordinate: 0, total: latest.size };
      for (const s of latest.values()) if (by[s.raterType] !== undefined) by[s.raterType] += 1;
      if (by.total < GROUP_MIN || (by.peer > 0 && by.peer < GROUP_MIN) || (by.subordinate > 0 && by.subordinate < GROUP_MIN)) ratersLow += 1;
    }
  }

  const goals = goalSummaryForGroup(db, group);
  return {
    id: group.id,
    name: group.name,
    companyName: group.companyName ?? '',
    phase: getGroupPhase(group),
    memberCount: ms.length,
    notDone,
    ratersLow,
    uncommented,
    warnings: groupWarnings(db.data, group).length,
    noGoal: goals.hidden || !learningOptionsOf(group).goals ? null : goals.noGoal,
    // 會後反思還沒繳的份數（Sprint 40；這是教練自己建立的會談，份數就夠，名單在會談頁）
    reflectionsPending: pendingReflectionsForGroup(db, group.id),
  };
}

export const todoTotal = (w) => w.notDone + (w.ratersLow ?? 0) + w.uncommented + w.warnings + (w.noGoal ?? 0) + (w.reflectionsPending ?? 0);

/** 這位教練（或管理員）名下的班；已發佈（結案）的班不列入。待辦多的排前面。 */
export function buildWorkbench(db, user) {
  const groups = (db.data.groups ?? []).filter((g) => (g.coachId === user.id || user.role === 'admin') && !g.archivedAt && getGroupPhase(g) !== 'published');
  return groups.map((g) => workbenchForGroup(db, g, user.id)).sort((a, b) => todoTotal(b) - todoTotal(a));
}

export const CLOSABLE_AFTER_DAYS = 30;

/**
 * 「可以結案了」的班：截止日已過 30 天、而且今天沒有任何待辦（含已發佈的班）。只是提示，不會自動封存。
 * 沒有截止日的班不提示。
 */
export function closableGroups(db, user, now = Date.now()) {
  const out = [];
  for (const g of db.data.groups ?? []) {
    if ((g.coachId !== user.id && user.role !== 'admin') || g.archivedAt) continue;
    const end = Date.parse(g.endDate ?? '');
    if (!Number.isFinite(end) || now < end + CLOSABLE_AFTER_DAYS * 86400000) continue;
    if (todoTotal(workbenchForGroup(db, g, user.id)) > 0) continue;
    out.push({ id: g.id, name: g.name, companyName: g.companyName ?? '', endedDaysAgo: Math.floor((now - end) / 86400000) });
  }
  return out;
}

/**
 * Sprint T4：教練首頁甘特圖用的資料——每個班的階段（沒有就由開始日／截止日推算）與每階段完成彙總。
 * 只有人數與日期，沒有任何個人狀態（目標、追蹤、羅盤他評的彙總在受測者不足時已被伺服器隱藏）。
 * 範圍：名下沒封存、沒發佈的班，加上「可以結案了」的班（closable: true，甘特圖放最後一列附結案按鈕）。
 */
export function buildTimeline(db, user, closableIds = new Set(), now = Date.now()) {
  const out = [];
  for (const g of db.data.groups ?? []) {
    if ((g.coachId !== user.id && user.role !== 'admin') || g.archivedAt) continue;
    const closable = closableIds.has(g.id);
    if (getGroupPhase(g) === 'published' && !closable) continue;
    out.push({
      id: g.id, name: g.name, companyName: g.companyName ?? '', phase: getGroupPhase(g),
      startDate: g.startDate ?? null, endDate: g.endDate ?? null,
      stages: stagesOf(g).map((s) => ({ id: s.id, name: s.name, type: s.type, order: s.order, startDate: s.startDate, endDate: s.endDate, optional: Boolean(s.optional) })),
      stageProgress: stageProgressForGroup(db, g, now),
      closable,
    });
  }
  return out;
}
