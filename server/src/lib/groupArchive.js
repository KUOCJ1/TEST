import { settleSnapshots } from './othersSnapshot.js';
import { featureOn } from './features.js';
import { randomUUID } from 'node:crypto';

// 班級封存（2026-12-19）：資料保留，但班級變成唯讀——不能再產報告、匯出、寄信。
//
// 目前唯一的封存原因是「題庫下架」：RETIRED_ASSESSMENT_IDS 裡的題庫，用到它的班級在 createApp 的
// syncRetiredAssessments 時自動封存（archivedReason = 'retired_assessment'）。以 .env 為準，不寫死題庫 id。
// 沒有「解除封存」功能：要還原，照 docs/RETIRE_L9D.md 的 .env 還原流程，並另外手動處理這些班級。
//
// 封存班的效果一律在後端擋（回 409 GROUP_ARCHIVED 附中文說明），不能只靠前端隱藏：
//   教練端所有 /coach/groups/:id/* 端點、教練的班別列表／工作台／可見成員、評語、報到碼與邀請連結、自動提醒排程。
// 學員自己的作答、目標、下載資料、刪除帳號都不受影響（資料仍屬於他）。
export const ARCHIVE_REASON_RETIRED = 'retired_assessment';
export const ARCHIVE_REASON_CLOSED = 'closed_by_coach'; // 教練在班級結束後按「結案並封存」；管理員可解除封存
export const ARCHIVED_MESSAGE = '這個班級已封存（使用的題庫已下架）：資料保留，但不能再產出報告、匯出資料或寄信。';

// 封存資料的保存期限（2026-12-20 決策）：封存滿 1 年整筆刪除（不匿名化）；刪除前 30 天先提示管理員。
export const ARCHIVE_RETENTION_DAYS = 365;
export const ARCHIVE_PURGE_NOTICE_DAYS = 30;
const DAY_MS = 86400000;
/** 這個封存班預計刪除的時間（毫秒）；沒封存回 null。 */
export const purgeAtOf = (g) => (g?.archivedAt && Number.isFinite(Date.parse(g.archivedAt)) ? Date.parse(g.archivedAt) + ARCHIVE_RETENTION_DAYS * DAY_MS : null);

export const isArchived = (g) => Boolean(g?.archivedAt);
export const isGroupArchived = (db, groupId) => Boolean(groupId) && isArchived((db.data.groups ?? []).find((g) => g.id === groupId));
export const activeGroups = (db) => (db.data.groups ?? []).filter((g) => !isArchived(g));

/** 回 409 並附中文說明。 */
export const archivedConflict = (res) => res.status(409).json({ code: 'GROUP_ARCHIVED', error: ARCHIVED_MESSAGE });

/**
 * 封存一個班級（題庫下架或教練結案共用）：報到碼失效、尚未完成的他評邀請改為「已取消」、成員邀請與班級邀請失效。
 * 每次寫一筆稽核紀錄 archive_group（附 reason；題庫下架是 actor system，教練結案是該教練）。資料一律保留。
 * @param {{id: string, email?: string|null}} [actor]
 */
export function archiveGroup(db, g, { reason, actor = { id: 'system', email: null }, now = Date.now() } = {}) {
  const at = new Date(now).toISOString();
  g.archivedAt = at;
  g.archivedReason = reason;
  g.joinCode = null; // 報到 QR 失效（代碼不再對得上任何班級）
  for (const inv of db.data.raterInvites ?? []) {
    if (inv.groupId !== g.id || inv.status === 'revoked' || inv.status === 'cancelled' || (inv.usedPhases ?? []).length > 0) continue;
    inv.status = 'cancelled';
    inv.cancelledAt = at;
    inv.cancelledReason = 'group_archived';
  }
  for (const inv of db.data.memberInvites ?? []) {
    if (inv.groupId !== g.id || inv.status === 'joined' || inv.status === 'revoked') continue;
    inv.status = 'revoked';
    inv.revokedAt = at;
  }
  for (const inv of db.data.managerInvites ?? []) if (inv.groupId === g.id && inv.status === 'invited') inv.status = 'revoked';
  for (const inv of db.data.groupInvites ?? []) {
    if (inv.groupId === g.id && inv.status === 'pending') inv.status = 'void';
  }
  const entry = { id: randomUUID(), ts: at, actor: actor.id, actorEmail: actor.email ?? null, action: 'archive_group', groupId: g.id, groupName: g.name, assessmentId: g.assessmentId, reason };
  console.log(JSON.stringify(entry));
  (db.data.auditLog ??= []).push(entry);
}

/**
 * 把使用已下架題庫的班級封存。已封存的不重複處理（也不會因為之後題庫不再下架而自動解除）。
 * @returns {{archived: string[]}} 這次新封存的班級 id
 */
export function archiveRetiredGroups(db, retiredIds, { now = Date.now() } = {}) {
  const ids = retiredIds instanceof Set ? retiredIds : new Set(retiredIds ?? []);
  const archived = [];
  for (const g of db.data.groups ?? []) {
    if (isArchived(g) || !ids.has(g.assessmentId ?? 'ai-competency')) continue;
    archiveGroup(db, g, { reason: ARCHIVE_REASON_RETIRED, now });
    archived.push(g.id);
  }
  if (archived.length) db.persist();
  return { archived };
}

/** 教練結案前讓他看清楚會封存什麼：成員、作答、會談、未完成的邀請。 */
export function closeSummary(db, g) {
  const own = (s) => s.groupId === g.id || s.surveyGroupId === g.id;
  // 客戶版報告＝班級報告客戶版，或羅盤的班級組織診斷；取兩者較晚的時間。從沒產出過就是 null。
  const ex = g.reportExports ?? {};
  const clientTimes = [ex.client?.at, ex.diagnosis?.at].filter(Boolean).sort();
  return {
    lastClientReportAt: clientTimes.length ? clientTimes[clientTimes.length - 1] : null,
    members: (g.memberIds ?? []).length,
    submissions: (db.data.submissions ?? []).filter(own).length,
    sessions: (db.data.coachingSessions ?? []).filter((s) => s.groupId === g.id).length,
    ...(featureOn('manager') && { activePlans: (db.data.developmentPlans ?? []).filter((p) => p.groupId === g.id && ['submitted', 'returned', 'confirmed'].includes(p.status)).length }),
    openInvites: (db.data.memberInvites ?? []).filter((i) => i.groupId === g.id && i.status !== 'joined' && i.status !== 'revoked').length
      + (db.data.raterInvites ?? []).filter((i) => i.groupId === g.id && i.status !== 'revoked' && i.status !== 'cancelled' && (i.usedPhases ?? []).length === 0).length
      + (db.data.groupInvites ?? []).filter((i) => i.groupId === g.id && i.status === 'pending').length,
  };
}

/** 解除封存（只給「教練結案」的班；題庫下架的班不行）。報到碼與已取消的邀請不會復原，要重新產生。 */
export function unarchiveGroup(g) {
  if (g.archivedReason !== ARCHIVE_REASON_CLOSED) return false;
  delete g.archivedAt;
  delete g.archivedReason;
  return true;
}

/**
 * 永久刪除一個班級與它的關聯資料（管理員的「真刪除」與封存到期刪除共用）。
 * deleteSubmissions=false：作答保留、groupId 改成 null（管理員真刪除）；true：連同作答（含他評）一起刪（封存滿 1 年）。
 * 回傳各類筆數（寫稽核紀錄用，不含個人資料）。學員帳號、學員自己的目標不動。
 */
export function purgeGroup(db, groupId, { deleteSubmissions = false } = {}) {
  const g = (db.data.groups ?? []).find((x) => x.id === groupId);
  if (!g) return null;
  const counts = { members: (g.memberIds ?? []).length };
  const own = (s) => s.groupId === groupId || s.surveyGroupId === groupId;
  const subs = (db.data.submissions ?? []).filter(own);
  if (deleteSubmissions) {
    const ids = new Set(subs.map((s) => s.id));
    db.data.submissions = db.data.submissions.filter((s) => !ids.has(s.id));
    counts.submissions = ids.size;
    db.data.wpvScenarioAnswers = (db.data.wpvScenarioAnswers ?? []).filter((r) => !ids.has(r.submissionId));
    const before = (db.data.raterComments ?? []).length;
    db.data.raterComments = (db.data.raterComments ?? []).filter((c) => !ids.has(c.submissionId));
    counts.raterComments = before - db.data.raterComments.length;
  } else {
    for (const s of subs) { if (s.groupId === groupId) s.groupId = null; if (s.surveyGroupId === groupId) s.surveyGroupId = null; }
    counts.submissionsUnlinked = subs.length;
  }
  const sessionIds = new Set((db.data.coachingSessions ?? []).filter((s) => s.groupId === groupId).map((s) => s.id));
  counts.sessions = sessionIds.size;
  db.data.coachingSessions = (db.data.coachingSessions ?? []).filter((s) => !sessionIds.has(s.id));
  const rBefore = (db.data.sessionReflections ?? []).length;
  db.data.sessionReflections = (db.data.sessionReflections ?? []).filter((r) => !sessionIds.has(r.sessionId));
  counts.reflections = rBefore - db.data.sessionReflections.length;
  for (const [key, field] of [['groupInvites', 'groupId'], ['memberInvites', 'groupId'], ['raterInvites', 'groupId'], ['managerAssignments', 'groupId'], ['managerInvites', 'groupId'], ['clientPmGroups', 'groupId'], ['clientRosterRemovals', 'groupId'], ['clientReports', 'groupId'], ['completionReminders', 'groupId']]) {
    const b = (db.data[key] ?? []).length;
    db.data[key] = (db.data[key] ?? []).filter((i) => i[field] !== groupId);
    counts[key] = b - db.data[key].length;
  }
  settleSnapshots(db); // 作答刪掉後，用到它的主管端他評平均作廢
  // 個人發展計畫：封存到期一起刪；管理員真刪除班級時留給本人看（唯讀）。
  const plansBefore = (db.data.developmentPlans ?? []).length;
  if (deleteSubmissions) db.data.developmentPlans = (db.data.developmentPlans ?? []).filter((p) => p.groupId !== groupId);
  else for (const p of db.data.developmentPlans ?? []) if (p.groupId === groupId) p.groupId = null;
  counts.developmentPlans = plansBefore - (db.data.developmentPlans ?? []).length;
  // 追蹤 360° 與課後追蹤只留關聯：刪作答時一併刪；否則把班級關聯清成 null
  const pulseIds = new Set((db.data.pulseChecks ?? []).filter((p) => p.groupId === groupId).map((p) => p.id));
  if (deleteSubmissions && pulseIds.size) {
    db.data.pulseChecks = db.data.pulseChecks.filter((p) => !pulseIds.has(p.id));
    db.data.pulseResponses = (db.data.pulseResponses ?? []).filter((r) => !pulseIds.has(r.pulseId));
    counts.pulseChecks = pulseIds.size;
  } else for (const p of db.data.pulseChecks ?? []) if (p.groupId === groupId) p.groupId = null;
  if (deleteSubmissions) {
    const b = (db.data.courseFollowUps ?? []).length;
    db.data.courseFollowUps = (db.data.courseFollowUps ?? []).filter((f) => f.groupId !== groupId);
    counts.courseFollowUps = b - db.data.courseFollowUps.length;
  } else for (const f of db.data.courseFollowUps ?? []) if (f.groupId === groupId) f.groupId = null;
  db.data.groups = db.data.groups.filter((x) => x.id !== groupId);
  db.persist();
  return { group: { id: g.id, name: g.name, assessmentId: g.assessmentId }, counts };
}

/** 管理員的「封存班級」清單（唯讀）：班名、公司、題庫、人數、封存日期與原因，成員只給作答筆數。 */
export function archivedGroupsView(db) {
  const countFor = (g, userId) => db.data.submissions.filter((s) => (s.userId === userId || s.rateeId === userId)
    && (s.groupId === g.id || (!s.groupId && !s.surveyGroupId && (s.assessmentId ?? 'ai-competency') === (g.assessmentId ?? 'ai-competency')))).length;
  return (db.data.groups ?? []).filter(isArchived).map((g) => ({
    id: g.id,
    name: g.name,
    companyName: g.companyName ?? '',
    assessmentId: g.assessmentId,
    assessmentName: (db.data.assessments ?? []).find((a) => a.id === g.assessmentId)?.name ?? g.assessmentId,
    memberCount: (g.memberIds ?? []).length,
    archivedAt: g.archivedAt,
    archivedReason: g.archivedReason ?? null,
    purgeOn: purgeAtOf(g) ? new Date(purgeAtOf(g)).toISOString() : null,
    canUnarchive: g.archivedReason === ARCHIVE_REASON_CLOSED,
    members: (g.memberIds ?? []).map((uid) => ({ userId: uid, name: db.data.users.find((u) => u.id === uid)?.name ?? '（已刪除的帳號）', submissionCount: countFor(g, uid) })),
  })).sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
}

/**
 * 刪除前 30 天的提示：管理後台系統狀態頁顯示「N 個封存班將於 YYYY/MM/DD 刪除」。
 * @returns {{id: string, name: string, purgeOn: string, daysLeft: number}[]} 預計刪除日最近的在前
 */
export function archivePurgeNotices(db, now = Date.now()) {
  const out = [];
  for (const g of db.data.groups ?? []) {
    const at = purgeAtOf(g);
    if (at == null || now < at - ARCHIVE_PURGE_NOTICE_DAYS * DAY_MS) continue;
    out.push({ id: g.id, name: g.name, purgeOn: new Date(at).toISOString(), daysLeft: Math.max(0, Math.ceil((at - now) / DAY_MS)) });
  }
  return out.sort((a, b) => a.purgeOn.localeCompare(b.purgeOn));
}
