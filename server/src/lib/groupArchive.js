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
export const ARCHIVED_MESSAGE = '這個班級已封存（使用的題庫已下架）：資料保留，但不能再產出報告、匯出資料或寄信。';

export const isArchived = (g) => Boolean(g?.archivedAt);
export const isGroupArchived = (db, groupId) => Boolean(groupId) && isArchived((db.data.groups ?? []).find((g) => g.id === groupId));
export const activeGroups = (db) => (db.data.groups ?? []).filter((g) => !isArchived(g));

/** 回 409 並附中文說明。 */
export const archivedConflict = (res) => res.status(409).json({ code: 'GROUP_ARCHIVED', error: ARCHIVED_MESSAGE });

/**
 * 把使用已下架題庫的班級封存。已封存的不重複處理（也不會因為之後題庫不再下架而自動解除）。
 * 封存時一併讓報到碼、邀請連結、尚未完成的他評邀請失效（資料保留、狀態改成已撤銷／已取消）。
 * 每個被封存的班寫一筆稽核紀錄：action archive_group、actor system、附 reason。
 * @returns {{archived: string[]}} 這次新封存的班級 id
 */
export function archiveRetiredGroups(db, retiredIds, { now = Date.now() } = {}) {
  const ids = retiredIds instanceof Set ? retiredIds : new Set(retiredIds ?? []);
  const at = new Date(now).toISOString();
  const archived = [];
  for (const g of db.data.groups ?? []) {
    if (isArchived(g) || !ids.has(g.assessmentId ?? 'ai-competency')) continue;
    g.archivedAt = at;
    g.archivedReason = ARCHIVE_REASON_RETIRED;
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
    for (const inv of db.data.groupInvites ?? []) {
      if (inv.groupId === g.id && inv.status === 'pending') inv.status = 'void';
    }
    const entry = { id: randomUUID(), ts: at, actor: 'system', actorEmail: null, action: 'archive_group', groupId: g.id, groupName: g.name, assessmentId: g.assessmentId, reason: ARCHIVE_REASON_RETIRED };
    console.log(JSON.stringify(entry));
    (db.data.auditLog ??= []).push(entry);
    archived.push(g.id);
  }
  if (archived.length) db.persist();
  return { archived };
}

/** 管理員的「封存班級」清單（唯讀）：班名、公司、題庫、人數、封存日期與原因，成員只給作答筆數。 */
export function archivedGroupsView(db) {
  const countFor = (g, userId) => db.data.submissions.filter((s) => (s.userId === userId || s.rateeId === userId)
    && (s.groupId === g.id || (!s.groupId && (s.assessmentId ?? 'ai-competency') === (g.assessmentId ?? 'ai-competency')))).length;
  return (db.data.groups ?? []).filter(isArchived).map((g) => ({
    id: g.id,
    name: g.name,
    companyName: g.companyName ?? '',
    assessmentId: g.assessmentId,
    assessmentName: (db.data.assessments ?? []).find((a) => a.id === g.assessmentId)?.name ?? g.assessmentId,
    memberCount: (g.memberIds ?? []).length,
    archivedAt: g.archivedAt,
    archivedReason: g.archivedReason ?? null,
    members: (g.memberIds ?? []).map((uid) => ({ userId: uid, name: db.data.users.find((u) => u.id === uid)?.name ?? '（已刪除的帳號）', submissionCount: countFor(g, uid) })),
  })).sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
}
