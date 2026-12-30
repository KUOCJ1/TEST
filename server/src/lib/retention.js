// 保存期限與資料最小化（2026-12 隱私升級）。
//
// 兩件事，都由 server.js 每小時排程跑：
//  1. sweepStaleRecords：清掉「已經沒有用、又含個人資訊」的過期紀錄（邀請、過期的驗證／重設權杖、延伸閱讀點擊、
//     太舊的稽核紀錄）。保存天數寫在下面的常數，並列在隱私權政策「六、保存期間與刪除」。
//  2. runInactiveAccounts：閒置帳號生命週期。**預設關閉**（INACTIVE_ACCOUNT_MONTHS=0）——客戶專案的學員資料常常是
//     客戶的資產，自動刪除要和客戶合約一起確認再打開。打開後流程是：閒置滿 N 個月 → 寄通知信（登入一次即保留）→
//     30 天後仍沒登入 → 進入「申請刪除」的 7 天等待期（與學員自己申請相同，期間登入可取消）→ 永久刪除。
//     沒有可寄信的 Email（批次匯入的占位信箱）一律不刪，因為「沒通知過就刪」是不能接受的。
import { sweepSnapshots } from './othersSnapshot.js';
import { requestDeletion } from './accountDeletion.js';
import { purgeGroup, purgeAtOf } from './groupArchive.js';
import { pruneFunnelStates } from './funnel.js';
import { ASSIGNMENT_RETENTION_DAYS } from './managers.js';
import { CLIENT_PM_RETENTION_DAYS, COMPLETION_REMINDER_RETENTION_DAYS } from './clientPms.js';
import { MAIL_FAILURE_RETENTION_DAYS } from './mailLog.js';
import { sweepEngagement } from './engagement.js';
import { randomUUID } from 'node:crypto';
import { sweepKeys } from './aiOperator.js';
import { sweepApprovals } from './operatorApprovals.js';
import { sendMail, isMailConfigured, appBaseUrl } from './mailer.js';

const DAY = 86400000;
export const INVITE_RETENTION_DAYS = 90;
export const CLICK_RETENTION_DAYS = 365;
// 行銷活動名單（AI 成熟度評估，campaignLeads）：留資料後 2 年刪除。
export const CAMPAIGN_LEAD_RETENTION_DAYS = 730;
// 企業 AI 成熟度評測（companyMaturityResponses）：已送出的保存 2 年；沒送出的草稿 90 天沒更新就刪。
export const COMPANY_MATURITY_RETENTION_DAYS = 730;
export const COMPANY_MATURITY_DRAFT_DAYS = 90;
export const DEFAULT_AUDIT_RETENTION_DAYS = 365;
export const INACTIVE_NOTICE_DAYS = 30;

const ts = (v) => { const t = Date.parse(v ?? ''); return Number.isFinite(t) ? t : null; };

export function sweepStaleRecords(db, { now = Date.now(), auditRetentionDays = DEFAULT_AUDIT_RETENTION_DAYS } = {}) {
  const cut = (days) => now - days * DAY;
  const removed = {};
  const prune = (key, keep) => {
    const list = db.data[key] ?? [];
    const next = list.filter(keep);
    if (next.length !== list.length) { removed[key] = list.length - next.length; db.data[key] = next; }
  };
  const old = (v, days) => { const t = ts(v); return t != null && t < cut(days); };

  // 邀請：已加入、已撤銷或已過期，且超過 90 天
  prune('memberInvites', (i) => !((i.status === 'joined' || i.status === 'revoked' || old(i.expiresAt, 0)) && old(i.expiresAt ?? i.createdAt, INVITE_RETENTION_DAYS)));
  // 已撤銷或因班級封存而取消的他評邀請，同樣超過保存期限就清掉（封存班不因為封存而跳過清理）。
  prune('raterInvites', (i) => !((i.status === 'revoked' || i.status === 'cancelled') && old(i.revokedAt ?? i.cancelledAt ?? i.createdAt, INVITE_RETENTION_DAYS)));
  prune('groupInvites', (i) => !(i.status && i.status !== 'pending' && old(i.createdAt, INVITE_RETENTION_DAYS)));
  // 主管角色：結束滿 1 年的指派；已失效或已接受、且沒有指派在用的主管邀請過期滿 90 天。
  prune('managerAssignments', (a) => !(a.status === 'ended' && old(a.endedAt, ASSIGNMENT_RETENTION_DAYS)));
  prune('managerInvites', (v) => !(old(v.expiresAt, INVITE_RETENTION_DAYS) && !(db.data.managerAssignments ?? []).some((a) => a.status === 'active' && a.groupId === v.groupId && a.managerEmail === v.email)));
  // 客戶窗口：結束滿 1 年的關係、過期滿 90 天沒接受的邀請；開放紀錄跟著關係走；手動催信紀錄 90 天。
  prune('clientPms', (p) => !((p.status === 'ended' && old(p.endedAt, CLIENT_PM_RETENTION_DAYS)) || (p.status === 'pending' && old(p.expiresAt, INVITE_RETENTION_DAYS))));
  const clientPmIds = new Set((db.data.clientPms ?? []).map((p) => p.id));
  prune('clientPmGroups', (r) => clientPmIds.has(r.clientPmId));
  prune('completionReminders', (r) => !old(r.at, COMPLETION_REMINDER_RETENTION_DAYS));
  const snapshots = sweepSnapshots(db); // 主管端的他評平均
  if (snapshots) removed.managerOthersSnapshots = snapshots;
  prune('learningResourceClicks', (c) => !old(c.createdAt ?? c.at, CLICK_RETENTION_DAYS));
  prune('mailFailures', (f) => !old(f.at, MAIL_FAILURE_RETENTION_DAYS));
  // 專用入口的登入連結只有 30 分鐘有效，過期或用過一天後就清掉（只含 Email，沒有其他個資）。
  prune('entryLinks', (l) => !(old(l.expiresAt, 1) || (l.usedAt && old(l.usedAt, 1))));
  prune('campaignLeads', (l) => !old(l.createdAt, CAMPAIGN_LEAD_RETENTION_DAYS));
  prune('companyMaturityResponses', (r) => (r.status === 'draft' ? !old(r.updatedAt ?? r.startedAt, COMPANY_MATURITY_DRAFT_DAYS) : !old(r.submittedAt, COMPANY_MATURITY_RETENTION_DAYS)));
  // 企業作答被清掉（草稿 90 天、已送出 2 年），掛在底下的面談紀錄跟著清（C3-3），不留孤兒。
  const liveResponseIds = new Set((db.data.companyMaturityResponses ?? []).map((r) => r.id));
  prune('companyMeetingNotes', (n) => liveResponseIds.has(n.responseId));
  // 名單到期被清掉之後，只剩它的名單帳戶（含備註）也一併清掉。
  const funnelRemoved = pruneFunnelStates(db);
  if (funnelRemoved) removed.funnelAccounts = funnelRemoved;
  if (auditRetentionDays > 0) prune('auditLog', (e) => !old(e.ts, auditRetentionDays));

  // 封存班級（題庫下架或教練結案）：封存滿 1 年整筆刪除（作答含他評、會談、反思、邀請、班級本身）。
  // 學員帳號與學員自己的目標不動；稽核紀錄 purge_archived_group 只記各類筆數，不留班名或個人資料。
  const purged = [];
  for (const g of [...(db.data.groups ?? [])]) {
    const at = purgeAtOf(g);
    if (at == null || now < at) continue;
    const out = purgeGroup(db, g.id, { deleteSubmissions: true });
    if (!out) continue;
    const entry = { id: randomUUID(), ts: new Date(now).toISOString(), actor: 'system', actorEmail: null, action: 'purge_archived_group', groupId: g.id, assessmentId: g.assessmentId, reason: g.archivedReason ?? null, ...out.counts };
    console.log(JSON.stringify(entry));
    (db.data.auditLog ??= []).push(entry);
    purged.push(g.id);
  }
  if (purged.length) removed.archivedGroups = purged.length;

  // 過期的 Email 驗證／密碼重設權杖：留著沒用，清掉
  let tokens = 0;
  for (const u of db.data.users ?? []) {
    if (u.emailVerifyTokenHash && (u.emailVerifyExpires ?? 0) < now) { delete u.emailVerifyTokenHash; delete u.emailVerifyExpires; tokens += 1; }
    if (u.resetTokenHash && (u.resetTokenExpires ?? 0) < now) { delete u.resetTokenHash; delete u.resetTokenExpires; tokens += 1; }
  }
  if (tokens) removed.expiredTokens = tokens;
  // AI 營運員：撤銷或到期超過保留期的金鑰紀錄、已處理超過保留期的核准紀錄；沒人處理的待核准到期後標記為過期。
  const keysRemoved = sweepKeys(db, now);
  if (keysRemoved) removed.aiOperatorKeys = keysRemoved;
  const appr = sweepApprovals(db, now);
  if (appr.removed) removed.aiOperatorApprovals = appr.removed;
  // 敬業度調查：名單與連結截止 30 天、草稿名單 90 天、作答截止滿 1 年。
  Object.assign(removed, sweepEngagement(db, now));
  if (Object.keys(removed).length) db.persist();
  return removed;
}

/** 這位使用者最後一次有活動的時間（登入日、最近作答、註冊時間取最晚者）。 */
export function lastActivityAt(db, user) {
  const days = user.activeDays ?? [];
  const candidates = [
    days.length ? Date.parse(`${days[days.length - 1]}T23:59:59Z`) : null,
    ts(user.createdAt),
    ts(user.consent?.acceptedAt),
    ...(db.data.submissions ?? []).filter((s) => s.userId === user.id).map((s) => ts(s.createdAt)),
  ].filter((t) => t != null);
  return candidates.length ? Math.max(...candidates) : 0;
}

// 封存班不算「進行中的班級」：閒置帳號生命週期不能因為班級被封存（沒有結束日）就永遠跳過這些成員。
const inActiveGroup = (db, user, now) => (db.data.groups ?? []).some((g) => !g.archivedAt && (g.memberIds ?? []).includes(user.id) && (!g.endDate || Date.parse(g.endDate) > now));
const mailable = (u) => Boolean(u?.email) && !/\.invalid$/i.test(u.email);

export async function runInactiveAccounts(db, { now = Date.now(), months = Number(process.env.INACTIVE_ACCOUNT_MONTHS) || 0, send = sendMail, configured = isMailConfigured() } = {}) {
  if (!months || months < 6 || !configured) return { noticed: 0, scheduled: 0, cleared: 0 };
  const limit = months * 30 * DAY;
  let noticed = 0; let scheduled = 0; let cleared = 0;
  for (const user of db.data.users ?? []) {
    if (user.role !== 'user' || user.deletionScheduledFor || user.disabled) continue;
    const last = lastActivityAt(db, user);
    if (user.inactiveNoticeAt) {
      if (last > ts(user.inactiveNoticeAt)) { delete user.inactiveNoticeAt; cleared += 1; continue; } // 登入過了：保留
      if (now >= ts(user.inactiveNoticeAt) + INACTIVE_NOTICE_DAYS * DAY && !inActiveGroup(db, user, now)) {
        requestDeletion(db, user, now);
        delete user.inactiveNoticeAt;
        scheduled += 1;
        await send({ to: user.email, subject: '你的帳號已排定刪除（7 天內登入可取消）', text: `${user.name || '你'} 你好：\n\n因為長時間沒有使用，你的榕光評測帳號已進入刪除程序，7 天後會永久刪除。要保留，請在期限內登入一次並取消刪除：\n${appBaseUrl()}/\n` }).catch(() => {});
      }
      continue;
    }
    if (now - last < limit || inActiveGroup(db, user, now) || !mailable(user)) continue;
    const res = await send({ to: user.email, subject: '你的榕光評測帳號即將因閒置而刪除', text: `${user.name || '你'} 你好：\n\n你的榕光評測帳號已經超過 ${months} 個月沒有使用。為了保護你的個人資料，若 ${INACTIVE_NOTICE_DAYS} 天內仍沒有登入，帳號與資料會進入刪除程序。\n\n只要登入一次就會保留：\n${appBaseUrl()}/\n\n（你也可以先到「個人設定 → 我的資料」下載資料副本。）` });
    if (res.ok) { user.inactiveNoticeAt = new Date(now).toISOString(); noticed += 1; }
  }
  if (noticed || scheduled || cleared) db.persist();
  return { noticed, scheduled, cleared };
}
