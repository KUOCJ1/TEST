import { randomInt, randomUUID } from 'node:crypto';
import { INVITE_CODE_LENGTH, inviteExpiry, inviteState, normalizeEmail, normalizeInviteCode } from './memberInvites.js';
import { isArchived } from './groupArchive.js';

// 主管角色：關係（docs/MANAGER_ROLE.md）。
// 主管不是帳號角色：有一筆「生效中」的指派才看得到那位學員，而且每次請求都重新查（activeRelation 是唯一的判斷）。
export const PLEDGE_VERSION = '2026-12-24.1';
export const ASSIGNMENT_RETENTION_DAYS = 365;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

const groupOf = (db, id) => (db.data.groups ?? []).find((g) => g.id === id);
const userOf = (db, id) => db.data.users.find((u) => u.id === id);
export const openAssignments = (db) => (db.data.managerAssignments ?? []).filter((a) => a.status !== 'ended');

/** 學員這一側還成立嗎：班級存在、沒封存、還是班上成員、帳號沒停用也沒申請刪除。 */
export function learnerSide(db, a) {
  const group = groupOf(db, a.groupId);
  const learner = userOf(db, a.learnerId);
  if (!group || isArchived(group) || !learner || learner.disabled || learner.deletionScheduledFor) return null;
  return (group.memberIds ?? []).includes(learner.id) ? { group, learner } : null;
}

/** 這位主管目前看得到的所有關係。 */
export function relationsOf(db, managerId) {
  return openAssignments(db).filter((a) => a.status === 'active' && a.managerId === managerId && a.learnerId !== managerId)
    .map((a) => ({ a, ...learnerSide(db, a) })).filter((r) => r.learner);
}

export const activeRelation = (db, managerId, learnerId, groupId = null) => relationsOf(db, managerId)
  .find((r) => r.a.learnerId === learnerId && (!groupId || r.a.groupId === groupId)) ?? null;

export function endAssignment(a, reason, now = Date.now()) {
  if (a.status === 'ended') return;
  a.status = 'ended';
  a.endedAt = new Date(now).toISOString();
  a.endedReason = reason;
  delete a.othersSnapshots;
  a.shares = {}; // 同意跟著關係結束，之後就算資料被誤用也沒有有效的同意
}

/** 匯入前的逐列檢查（預覽與實際匯入共用同一套）。 */
export function checkRows(db, group, rows) {
  const seen = new Set();
  return rows.map((raw, i) => {
    const row = {
      line: i + 1,
      learnerName: String(raw?.learnerName ?? '').trim().slice(0, 100), learnerEmail: normalizeEmail(raw?.learnerEmail).slice(0, 120),
      managerName: String(raw?.managerName ?? '').trim().slice(0, 100), managerEmail: normalizeEmail(raw?.managerEmail).slice(0, 120),
    };
    const bad = (error) => ({ ...row, action: 'error', error });
    if (!EMAIL.test(row.learnerEmail)) return bad('學員 Email 格式不正確');
    if (!EMAIL.test(row.managerEmail)) return bad('主管 Email 格式不正確');
    if (!row.managerName) return bad('請填主管姓名');
    if (row.learnerEmail === row.managerEmail) return bad('主管不能是本人');
    if (seen.has(row.learnerEmail)) return bad('同一位學員出現兩次，一位學員在一班只能有一位主管');
    seen.add(row.learnerEmail);
    const learner = db.data.users.find((u) => u.email === row.learnerEmail);
    if (!learner || learner.role === 'admin' || !(group.memberIds ?? []).includes(learner.id)) return bad('這位學員還沒加入這個班級');
    const manager = db.data.users.find((u) => u.email === row.managerEmail);
    if (manager?.role === 'admin') return bad('管理員帳號不能當主管');
    if (manager?.disabled || manager?.deletionScheduledFor) return bad('這個主管帳號目前不能使用');
    const current = openAssignments(db).find((a) => a.groupId === group.id && a.learnerId === learner.id);
    const base = { ...row, learnerId: learner.id, accountName: learner.name, nameMismatch: Boolean(row.learnerName) && row.learnerName !== learner.name };
    if (!current) return { ...base, action: 'new' };
    if (current.managerEmail === row.managerEmail) return { ...base, action: 'same' };
    return { ...base, action: 'reassign', previousManager: current.managerName, previousId: current.id };
  });
}

function newCode(db) {
  for (;;) {
    let code = '';
    for (let i = 0; i < INVITE_CODE_LENGTH; i += 1) code += ALPHABET[randomInt(ALPHABET.length)];
    if (!(db.data.managerInvites ?? []).some((v) => v.code === code)) return code;
  }
}

/** 建立一筆指派（同班同學員原有的會先結束）。主管在這個班已經接受過邀請就直接生效，否則等他接受。 */
export function assign(db, group, { learnerId, managerEmail, managerName }, createdBy) {
  const now = new Date().toISOString();
  for (const a of openAssignments(db)) if (a.groupId === group.id && a.learnerId === learnerId) endAssignment(a, 'reassigned');
  const invites = (db.data.managerInvites ??= []);
  let invite = invites.find((v) => v.groupId === group.id && v.email === managerEmail && v.status !== 'revoked');
  const manager = invite?.status === 'joined' ? userOf(db, invite.joinedUserId) : null;
  const ready = Boolean(manager && !manager.disabled && !manager.deletionScheduledFor && manager.managerPledge?.version === PLEDGE_VERSION && manager.id !== learnerId);
  if (!ready && (!invite || inviteState(invite) !== 'invited')) {
    if (invite) invite.status = 'revoked';
    invite = { id: randomUUID(), groupId: group.id, email: managerEmail, name: managerName, code: newCode(db), status: 'invited', expiresAt: inviteExpiry(), createdBy, createdAt: now, lastSentAt: null, sendCount: 0, joinedUserId: null, joinedAt: null };
    invites.push(invite);
  }
  const a = {
    id: randomUUID(), groupId: group.id, learnerId, managerId: ready ? manager.id : null, managerEmail, managerName,
    status: ready ? 'active' : 'pending', shares: {}, createdBy, createdAt: now, activatedAt: ready ? now : null, endedAt: null, endedReason: null,
  };
  (db.data.managerAssignments ??= []).push(a);
  return a;
}

/** 沒有任何未結束的指派在用的邀請就撤銷（解除、改派之後，舊主管手上的連結不能再用）。 */
export function revokeUnusedInvites(db, groupId) {
  for (const v of db.data.managerInvites ?? []) {
    if (v.groupId !== groupId || v.status === 'revoked') continue;
    if (!openAssignments(db).some((a) => a.groupId === groupId && a.managerEmail === v.email)) v.status = 'revoked';
  }
}

export function findManagerInvite(db, raw) {
  const code = normalizeInviteCode(raw);
  const invite = code ? (db.data.managerInvites ?? []).find((v) => v.code === code) : null;
  const group = invite && groupOf(db, invite.groupId);
  if (!invite || !group || isArchived(group) || inviteState(invite) !== 'invited') return null;
  return { invite, group };
}

/** 接受邀請：記下保密聲明，這個班指派給這個 Email 的學員全部生效。呼叫端要先確認 Email 相符。 */
export function acceptManagerInvite(db, { invite }, user, now = new Date().toISOString()) {
  user.managerPledge = { version: PLEDGE_VERSION, acceptedAt: now };
  if (!user.emailVerifiedAt) user.emailVerifiedAt = now;
  if (user.trial) { delete user.trial; user.trialEndedAt = now; } // 主管不是試用帳號
  invite.status = 'joined'; invite.joinedUserId = user.id; invite.joinedAt = now;
  let count = 0;
  for (const a of openAssignments(db)) {
    if (a.groupId !== invite.groupId || a.managerEmail !== invite.email || a.status !== 'pending' || a.learnerId === user.id) continue;
    a.status = 'active'; a.managerId = user.id; a.activatedAt = now; count += 1;
  }
  return count;
}

/** 主管帳號要刪除或停用時：關係結束，學員資料不動。 */
export function endManagerRelations(db, userId, reason, now = Date.now()) {
  for (const a of openAssignments(db)) if (a.managerId === userId) endAssignment(a, reason, now);
}
