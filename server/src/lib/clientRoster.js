import { randomUUID } from 'node:crypto';
import { isStaffAccount } from './learners.js';
import { inviteState, newMemberInvite, normalizeEmail } from './memberInvites.js';

// 客戶窗口管理名單（M2；docs/CLIENT_PM_ROLE.md 第 8 節）：匯入、移出、恢復。
// 只有教練逐班授權（clientPmGroups.canManage）的窗口能用。移出沿用 excludedUserIds，不刪任何資料。
export const MAX_ROSTER_ROWS = 200;
export const DAILY_INVITES = 300;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REFUSED = '無法加入，請聯絡教練'; // 教練帳號、停用、被教練排除都是同一句，不透露原因
const removals = (db) => (db.data.clientRosterRemovals ??= []);

/** 匯入前逐列檢查（預覽與實際匯入共用）。不回傳「這個 Email 有沒有平台帳號」。 */
export function checkRoster(db, group, rows) {
  const seen = new Set();
  return rows.map((raw, i) => {
    const row = { line: i + 1, name: String(raw?.name ?? '').trim().slice(0, 100), email: normalizeEmail(raw?.email).slice(0, 120) };
    const bad = (error) => ({ ...row, action: 'error', error });
    if (!EMAIL.test(row.email)) return bad('Email 格式不正確');
    if (!row.name) return bad('請填姓名');
    if (seen.has(row.email)) return bad('同一個 Email 出現兩次');
    seen.add(row.email);
    const user = db.data.users.find((u) => u.email === row.email);
    if (user && (group.memberIds ?? []).includes(user.id) && !isStaffAccount(user) && !user.disabled) {
      if (!(group.excludedUserIds ?? []).includes(user.id)) return { ...row, action: 'same' };
      return bad(removals(db).some((r) => r.groupId === group.id && r.userId === user.id) ? '已經移出，請在「已移出的人」按恢復' : REFUSED);
    }
    if (user && (isStaffAccount(user) || user.disabled || user.deletionScheduledFor || (group.excludedUserIds ?? []).includes(user.id))) return bad(REFUSED);
    const invited = (db.data.memberInvites ?? []).some((v) => v.groupId === group.id && v.email === row.email && inviteState(v) === 'invited');
    return { ...row, action: invited ? 'same' : 'new' };
  });
}

/** 一律用專屬邀請連結（有沒有帳號都一樣）：本人點連結登入或註冊後才會加入。 */
export function inviteRow(db, group, { email, name }, createdBy) {
  for (const v of (db.data.memberInvites ??= [])) if (v.groupId === group.id && v.email === email && inviteState(v) === 'expired') { v.status = 'revoked'; v.revokedAt = new Date().toISOString(); }
  const invite = newMemberInvite(db.data, { groupId: group.id, email, name, createdBy });
  db.data.memberInvites.push(invite);
  return invite;
}
export const invitedToday = (db, userId, now = Date.now()) => (db.data.memberInvites ?? []).filter((v) => v.createdBy === userId && now - Date.parse(v.createdAt) < 86400000).length;

/** 移出：已加入的人不列入統計、不再催（可恢復）；還沒加入的人撤銷邀請。 */
export function removePerson(db, group, { userId = null, inviteId = null }, clientPmId) {
  if (inviteId) {
    const v = (db.data.memberInvites ?? []).find((x) => x.id === inviteId && x.groupId === group.id);
    if (v) { v.status = 'revoked'; v.revokedAt = new Date().toISOString(); }
    return;
  }
  group.excludedUserIds = [...new Set([...(group.excludedUserIds ?? []), userId])];
  group.updatedAt = new Date().toISOString();
  db.data.clientRosterRemovals = removals(db).filter((r) => !(r.groupId === group.id && r.userId === userId));
  db.data.clientRosterRemovals.push({ id: randomUUID(), groupId: group.id, userId, clientPmId, at: new Date().toISOString() });
}
/** 窗口移出、目前仍在排除中的人；教練自己排除的不列、也不能由窗口恢復。 */
export function removedPeople(db, group) {
  return removals(db).filter((r) => r.groupId === group.id && (group.excludedUserIds ?? []).includes(r.userId) && (group.memberIds ?? []).includes(r.userId))
    .map((r) => db.data.users.find((u) => u.id === r.userId)).filter((u) => u && !u.disabled && !isStaffAccount(u));
}
export function restorePerson(db, group, userId) {
  group.excludedUserIds = (group.excludedUserIds ?? []).filter((x) => x !== userId);
  group.updatedAt = new Date().toISOString();
  forgetRemovals(db, group.id, [userId]);
}
/** 教練改了這些人的排除狀態：以教練的決定為準，窗口的移出紀錄作廢。 */
export function forgetRemovals(db, groupId, userIds) {
  db.data.clientRosterRemovals = removals(db).filter((r) => !(r.groupId === groupId && userIds.includes(r.userId)));
}
