import { createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { featureOn } from './features.js';
import { isArchived } from './groupArchive.js';
import { completionState } from './completion.js';
import { isStaffAccount, learnerIdsOf } from './learners.js';
import { INVITE_CODE_LENGTH, inviteExpiry, inviteState, normalizeEmail, normalizeInviteCode } from './memberInvites.js';

// 客戶專案經理（窗口）：關係與可見範圍（docs/CLIENT_PM_ROLE.md）。
// 窗口不是帳號角色：有一筆「生效中」的關係、那一班有逐班開放、而且告知信寄出滿 3 天才看得到；每次請求都重新查（openRowsOf 是唯一的判斷）。
export const CLIENT_PLEDGE_VERSION = '2026-12-30.1';
export const NOTICE_DAYS = 3;
export const REMIND_DAYS = 7;
export const CLIENT_PM_RETENTION_DAYS = 365;
export const COMPLETION_REMINDER_RETENTION_DAYS = 90;
// 光是「在名單上」就敏感的評量：不能開放給窗口。
export const SENSITIVE_ASSESSMENTS = new Set(['succession-intent', 'wpv-leader']);
const DAY = 86400000;
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

const pms = (db) => (db.data.clientPms ??= []);
const rows = (db) => (db.data.clientPmGroups ??= []);
const projectOf = (db, id) => (db.data.projects ?? []).find((p) => p.id === id);
export const livePms = (db) => pms(db).filter((p) => p.status !== 'ended');
export const displayName = (db, pm) => pm.name || db.data.users.find((u) => u.id === pm.userId)?.name || '窗口';

/** 這一筆開放還成立嗎：班級存在、沒封存、還在這個專案、不是敏感評量。 */
export function openGroupOf(db, pm, row) {
  const group = (db.data.groups ?? []).find((g) => g.id === row.groupId);
  if (!group || isArchived(group) || group.projectId !== pm.projectId || !projectOf(db, pm.projectId) || SENSITIVE_ASSESSMENTS.has(group.assessmentId)) return null;
  return group;
}
/** 一位窗口（關係）目前開放的班；不看 3 天緩衝。 */
export const openRowsOf = (db, pm) => (pm.status === 'ended' ? [] : rows(db).filter((r) => r.clientPmId === pm.id).map((row) => ({ row, group: openGroupOf(db, pm, row) })).filter((x) => x.group));
export const isVisible = (row, now = Date.now()) => Date.parse(row.visibleFrom) <= now;

/** 這個帳號目前生效的窗口關係。教練與管理員帳號、停用或申請刪除中的帳號不能當窗口。 */
export function relationsFor(db, user) {
  if (!user || isStaffAccount(user) || user.disabled || user.deletionScheduledFor) return [];
  return livePms(db).filter((p) => p.status === 'active' && p.userId === user.id && projectOf(db, p.projectId));
}
/** 窗口能不能看這一班；不成立一律回 null（呼叫端回 404）。 */
export function visibleGroup(db, user, groupId, now = Date.now()) {
  for (const pm of relationsFor(db, user)) {
    const hit = openRowsOf(db, pm).find((x) => x.group.id === groupId && isVisible(x.row, now));
    if (hit) return { pm, ...hit };
  }
  return null;
}
/** 這一班目前告知過、開放給哪些窗口（含還沒接受邀請或還在 3 天緩衝內的）。 */
export const viewersOf = (db, group) => livePms(db).filter((pm) => openRowsOf(db, pm).some((x) => x.group.id === group.id)).map((pm) => displayName(db, pm));
export const isOpenToClient = (db, group) => featureOn('clientPm') && viewersOf(db, group).length > 0;
/** 學員端：哪些窗口看得到我是否完成。 */
export const viewersForLearner = (db, userId) => (db.data.groups ?? []).filter((g) => learnerIdsOf(db, g).includes(userId))
  .flatMap((g) => livePms(db).flatMap((pm) => openRowsOf(db, pm).filter((x) => x.group.id === g.id)
    .map((x) => ({ name: displayName(db, pm), groupName: g.name, ...(canManage(x.row) && { manages: true }) }))));

// ── 邀請 ──
function newCode(db) {
  for (;;) {
    let code = '';
    for (let i = 0; i < INVITE_CODE_LENGTH; i += 1) code += ALPHABET[randomInt(ALPHABET.length)];
    if (!pms(db).some((p) => p.code === code)) return code;
  }
}
export function createPm(db, { projectId, email, name, createdBy }) {
  const pm = {
    id: randomUUID(), projectId, email: normalizeEmail(email), name, userId: null, status: 'pending', code: newCode(db), expiresAt: inviteExpiry(), lastSentAt: null,
    refKey: randomBytes(16).toString('hex'), pledge: null, digestOff: false, lastDigestWeek: null, createdBy, createdAt: new Date().toISOString(), activatedAt: null, endedAt: null, endedReason: null,
  };
  pms(db).push(pm);
  return pm;
}
export const pmState = (pm) => (pm.status === 'pending' && inviteState({ status: 'invited', expiresAt: pm.expiresAt }) === 'expired' ? 'expired' : pm.status);
export function renewInvite(db, pm) { if (pmState(pm) === 'expired') { pm.code = newCode(db); pm.expiresAt = inviteExpiry(); } }
export function findClientInvite(db, raw) {
  const code = normalizeInviteCode(raw);
  const invite = code ? pms(db).find((p) => p.code === code) : null;
  const project = invite && projectOf(db, invite.projectId);
  return project && pmState(invite) === 'pending' ? { invite, project } : null;
}
export function acceptPm(db, pm, user, now = new Date().toISOString()) {
  if (!user.emailVerifiedAt) user.emailVerifiedAt = now;
  if (user.trial) { delete user.trial; user.trialEndedAt = now; } // 窗口不是試用帳號
  Object.assign(pm, { status: 'active', userId: user.id, activatedAt: now, pledge: { version: CLIENT_PLEDGE_VERSION, at: now }, code: null });
}
export function endPm(db, pm, reason, now = Date.now()) {
  if (pm.status !== 'ended') Object.assign(pm, { status: 'ended', endedAt: new Date(now).toISOString(), endedReason: reason, code: null });
  db.data.clientPmGroups = rows(db).filter((r) => r.clientPmId !== pm.id);
}
/** 班級移出或換專案：開放紀錄直接刪除，放回來要重新開放並重新告知。 */
export function closeGroupToClients(db, groupId) { db.data.clientPmGroups = rows(db).filter((r) => r.groupId !== groupId); }
export function endProjectPms(db, projectId) { for (const p of livePms(db)) if (p.projectId === projectId) endPm(db, p, 'project_deleted'); }

// ── 進度 ──
/** 教練有沒有讓這位窗口管理這一班的名單（逐班授權，預設沒有）。 */
export const canManage = (row) => featureOn('clientPmManage') && row.canManage === true;
export const refOf = (pm, key) => createHmac('sha256', pm.refKey).update(key).digest('hex').slice(0, 20); // 只在這個關係內有意義的代號，不回傳帳號 id
const ymd = (t) => new Date(new Date(t).getTime() + 8 * 3600000).toISOString().slice(0, 10); // 台灣日期
const md = (t) => { const d = ymd(t); return `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`; };

/** 最近一次「催主要評量」的手動信（窗口與教練合併；未加入時催過的，加入後仍算）。 */
export function lastReminded(db, groupId, { userId = null, inviteId = null }) {
  const inviteIds = new Set((db.data.memberInvites ?? []).filter((i) => i.groupId === groupId && (i.id === inviteId || (userId && i.joinedUserId === userId))).map((i) => i.id));
  let last = 0;
  for (const r of db.data.completionReminders ?? []) if (r.groupId === groupId && ((userId && r.userId === userId) || (r.inviteId && inviteIds.has(r.inviteId)))) last = Math.max(last, Date.parse(r.at));
  return last;
}
export const remindedRecently = (db, groupId, who, now = Date.now()) => now - lastReminded(db, groupId, who) < REMIND_DAYS * DAY;
/** 先記再寄，避免同時按兩次寄兩封；沒寄成功就由呼叫端 undo。 */
export function recordReminder(db, groupId, { userId = null, inviteId = null }, by) {
  const r = { id: randomUUID(), groupId, userId, inviteId, at: new Date().toISOString(), by };
  (db.data.completionReminders ??= []).push(r);
  return () => { db.data.completionReminders = db.data.completionReminders.filter((x) => x !== r); };
}

/** 一班的進度與名單。key 開頭的欄位只在伺服器內使用，回應一律經過 publicPerson。 */
export function progressOf(db, pm, group, now = Date.now()) {
  const c = completionState(db, group, new Date(now));
  const phase = !c.chasePre && (c.postDone.size > 0 || c.openTypes.has('post')) ? 'post' : 'pre';
  const doneSet = phase === 'post' ? c.postDone : c.preDone;
  const leftIds = new Set(c.left.map((m) => m.id));
  const memberEmails = new Set((group.memberIds ?? []).map((id) => db.data.users.find((u) => u.id === id)?.email));
  const accountOf = (email) => db.data.users.find((u) => u.email === normalizeEmail(email));
  const invites = (db.data.memberInvites ?? []).filter((i) => i.groupId === group.id && ['invited', 'expired'].includes(inviteState(i)) && !memberEmails.has(normalizeEmail(i.email)) && !isStaffAccount(accountOf(i.email)));
  const person = (who, base, blocked) => {
    const last = lastReminded(db, group.id, who);
    const recent = last && now - last < REMIND_DAYS * DAY;
    const note = base.completed ? '' : !c.open ? '目前不在施測期間' : blocked || (recent ? `7 天內已提醒過，${md(last + REMIND_DAYS * DAY)} 之後可以再提醒` : '');
    return { who, ref: refOf(pm, who.userId ? `u:${who.userId}` : `i:${who.inviteId}`), ...base, lastRemindedOn: last ? ymd(last) : null, canRemind: !base.completed && !note, remindNote: note };
  };
  const people = [
    ...c.members.map((m) => person({ userId: m.id }, { name: m.name, email: m.email, joined: true, completed: doneSet.has(m.id) },
      m.preferences?.notifyAssessment === false || !leftIds.has(m.id) || !m.email ? '無法由平台提醒' : '')),
    ...invites.map((i) => person({ inviteId: i.id }, { name: i.name || '（未填姓名）', email: i.email, joined: false, completed: false },
      inviteState(i) === 'expired' ? '邀請已過期，請聯絡教練' : accountOf(i.email)?.preferences?.notifyAssessment === false || !c.chasePre ? '無法由平台提醒' : '')),
  ];
  return {
    group: {
      id: group.id, name: group.name, assessmentName: (db.data.assessments ?? []).find((a) => a.id === group.assessmentId)?.name ?? group.assessmentId,
      phase, open: c.open, startDate: group.startDate || null, endDate: group.endDate || null,
      total: people.length, completed: people.filter((p) => p.completed).length, notJoined: invites.length,
    },
    people,
  };
}
export const publicPerson = ({ ref: r, name, email, joined, completed, lastRemindedOn, canRemind, remindNote }) => ({ ref: r, name, email, joined, completed, lastRemindedOn, canRemind, remindNote });
