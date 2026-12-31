// 學員自助刪除帳號（Sprint 39）。
//
// 流程：申請 → 立刻停止出現在班級報告與統計、不再寄任何信 → 7 天內登入可取消 → 到期永久刪除。
// 作法是「暫存移出」：申請當下把本人的資料從各集合搬到 user.deletionHold（班級報告、教練／管理端的
// 統計都是從集合讀的，搬走就自然不再出現，不必每個端點各自過濾）；取消時原封搬回；到期時丟掉。
//
// 例外：本人「幫別人做的 360° 他評」屬於對方的報告，搬走會讓對方的報告少一位評分者（甚至因此低於
// 匿名門檻而整份他評消失）。所以它留在原處，到期時「去識別化」——拿掉與帳號的連結、姓名與逐題作答，
// 只留評分者類別與結果分數（產品負責人 2026-11-17 決定）。
import { endPm, viewersForLearner } from './clientPms.js';
import { isInviteeOf } from './engagement.js';
import { isLeaderOf } from './psysafeLeaders.js';
import { exportScenarioAnswers } from './wpvLeader.js';
import { randomUUID } from 'node:crypto';
import { pruneFunnelStates } from './funnel.js';
import { endManagerRelations } from './managers.js';
import { settleSnapshots } from './othersSnapshot.js';

export const DELETION_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
export const SELF_SERVICE_ROLES = new Set(['user']);

const isSelf = (s) => (s.raterType ?? 'self') === 'self';
const rateeOf = (s) => s.rateeId ?? s.userId;

const dropEntryLinks = (db, user) => {
  db.data.entryLinks = (db.data.entryLinks ?? []).filter((l) => l.email !== user.email);
};

/** 申請刪除：搬移本人資料到 hold、退出班級。回傳排定刪除時間。 */
export function requestDeletion(db, user, now = Date.now()) {
  const id = user.id;
  const take = (key, pred) => {
    const list = db.data[key] ?? [];
    const out = list.filter(pred);
    db.data[key] = list.filter((x) => !pred(x));
    return out;
  };
  const groupIds = (db.data.groups ?? []).filter((g) => (g.memberIds ?? []).includes(id)).map((g) => g.id);
  for (const g of db.data.groups ?? []) {
    if ((g.memberIds ?? []).includes(id)) g.memberIds = g.memberIds.filter((m) => m !== id);
  }
  // 本人的企業作答 id（要在 take 之前算好）：顧問掛在這些作答底下的面談紀錄要跟著走。
  const companyResponseIds = new Set((db.data.companyMaturityResponses ?? []).filter((r) => r.userId === id).map((r) => r.id));
  user.deletionHold = {
    groupIds,
    // 本人的自評（含課後問卷）、別人對本人的評分：都是「本人的報告」
    submissions: take('submissions', (s) => (s.userId === id && isSelf(s)) || (rateeOf(s) === id && !isSelf(s))),
    goals: take('goals', (g) => g.userId === id),
    wpvScenarioAnswers: take('wpvScenarioAnswers', (r) => r.userId === id),
    readingList: take('readingList', (r) => r.userId === id),
    courseFollowUps: take('courseFollowUps', (r) => r.userId === id),
    sessionReflections: take('sessionReflections', (r) => r.userId === id),
    // DISC 風格對照：申請刪除後雙方都不再看到這組對照；取消刪除時搬回。
    styleCompareLinks: take('styleCompareLinks', (l) => l.ownerId === id),
    styleComparePairs: take('styleComparePairs', (p) => (p.userIds ?? []).includes(id)),
    // 別人對本人的 360° 開放題：屬於本人的報告，一起搬走。本人寫給別人的留在原處，到期去識別化（同他評）。
    raterComments: take('raterComments', (c) => c.rateeId === id),
    // 追蹤 360°：本人發起的追蹤與別人對本人的回覆搬走；本人替別人填的回覆留在原處，到期去識別化。
    pulseChecks: take('pulseChecks', (p) => p.rateeId === id),
    pulseResponses: take('pulseResponses', (r) => r.rateeId === id),
    // 企業 AI 成熟度評測：本人的作答（草稿與已送出）。取消刪除時搬回，到期隨帳號永久刪除。
    companyMaturityResponses: take('companyMaturityResponses', (r) => r.userId === id),
    // 顧問對這些作答留下的面談紀錄（C3-3）：作答被搬走，紀錄也一起搬走（管理員在寬限期內看不到；取消刪除時一起搬回）。
    // 主管關係：本人是學員的指派（含分享同意）搬走，主管立即看不到。
    managerAssignments: take('managerAssignments', (a) => a.learnerId === id),
    managerOthersSnapshots: take('managerOthersSnapshots', (x) => x.learnerId === id),
    developmentPlans: take('developmentPlans', (p) => p.learnerId === id),
    // 敬業度調查：只有邀請名單對得到本人（作答匿名，查不到也刪不掉）。
    engagementInvitees: take('engagementInvitees', isInviteeOf(user)),
    // 心理安全感盤點的團隊負責人：設定與本人的主管版作答（記名）。
    psysafeLeaders: take('psysafeLeaders', isLeaderOf(user)),
    companyMeetingNotes: take('companyMeetingNotes', (n) => companyResponseIds.has(n.responseId)),
  };
  // 本人是主管的指派：關係結束（學員資料不動），取消刪除也不恢復，要由教練重新指派。
  endManagerRelations(db, id, 'manager_deleted', now);
  // 專用入口的登入連結（30 分鐘有效）直接刪掉，取消刪除時不用搬回：要登入再寄一封就好。
  dropEntryLinks(db, user);
  user.deletionRequestedAt = new Date(now).toISOString();
  user.deletionScheduledFor = new Date(now + DELETION_GRACE_MS).toISOString();
  db.persist();
  return user.deletionScheduledFor;
}

/** 取消：原封搬回、回到原本的班級（班級已被刪除的略過）。 */
export function cancelDeletion(db, user) {
  const h = user.deletionHold ?? {};
  for (const key of ['submissions', 'goals', 'readingList', 'courseFollowUps', 'sessionReflections', 'styleCompareLinks', 'styleComparePairs', 'raterComments', 'pulseChecks', 'pulseResponses', 'companyMaturityResponses', 'companyMeetingNotes', 'managerAssignments', 'managerOthersSnapshots', 'developmentPlans', 'engagementInvitees', 'wpvScenarioAnswers', 'psysafeLeaders']) {
    if (h[key]?.length) (db.data[key] ??= []).push(...h[key]);
  }
  for (const g of db.data.groups ?? []) {
    if ((h.groupIds ?? []).includes(g.id) && !(g.memberIds ?? []).includes(user.id)) g.memberIds = [...(g.memberIds ?? []), user.id];
  }
  delete user.deletionHold;
  delete user.deletionRequestedAt;
  delete user.deletionScheduledFor;
  db.persist();
}

/** 永久刪除一位使用者（已到期）。 */
export function purgeUser(db, user) {
  const id = user.id;
  // 企業作答與掛在底下的面談紀錄：正常流程已在申請刪除時搬進 deletionHold、隨帳號一起消失；
  // 這裡再保險清一次，不管是哪條路徑刪帳號，都不會留下孤兒的面談紀錄。
  const ownResponseIds = new Set((db.data.companyMaturityResponses ?? []).filter((r) => r.userId === id).map((r) => r.id));
  db.data.companyMaturityResponses = (db.data.companyMaturityResponses ?? []).filter((r) => r.userId !== id);
  db.data.companyMeetingNotes = (db.data.companyMeetingNotes ?? []).filter((n) => !ownResponseIds.has(n.responseId));
  // 幫別人做的他評：去識別化保留
  for (const s of db.data.submissions ?? []) {
    if (s.userId === id && !isSelf(s)) {
      s.userId = `deleted-${randomUUID()}`;
      delete s.userName;
      delete s.userEmail;
      delete s.answers;
      s.deidentifiedAt = new Date().toISOString();
    }
  }
  // 寫給別人的 360° 開放題：去識別化保留（拿掉帳號連結）；別人寫給本人的一併刪除。
  for (const c of db.data.raterComments ?? []) {
    if (c.raterUserId === id) { c.raterUserId = `deleted-${randomUUID()}`; c.deidentifiedAt = new Date().toISOString(); }
  }
  db.data.raterComments = (db.data.raterComments ?? []).filter((c) => c.rateeId !== id);
  // 追蹤 360°：替別人填的回覆去識別化（拿掉帳號與逐題作答，保留平均）；本人的追蹤與別人的回覆刪除；
  // 別人追蹤名單上的本人改成匿名代號。
  for (const r of db.data.pulseResponses ?? []) {
    if (r.raterUserId === id) { r.raterUserId = `deleted-${randomUUID()}`; delete r.answers; r.deidentifiedAt = new Date().toISOString(); }
  }
  db.data.pulseResponses = (db.data.pulseResponses ?? []).filter((r) => r.rateeId !== id);
  db.data.pulseChecks = (db.data.pulseChecks ?? []).filter((p) => p.rateeId !== id);
  for (const p of db.data.pulseChecks ?? []) {
    for (const r of p.raters ?? []) if (r.userId === id) r.userId = `deleted-${randomUUID()}`;
  }
  // 邀請、班級排除名單裡的參照
  db.data.raterInvites = (db.data.raterInvites ?? []).filter((i) => i.rateeId !== id && i.raterUserId !== id);
  db.data.groupInvites = (db.data.groupInvites ?? []).filter((i) => i.userId !== id);
  db.data.memberInvites = (db.data.memberInvites ?? []).filter((i) => i.joinedUserId !== id && String(i.email ?? '').toLowerCase() !== String(user.email ?? '').toLowerCase());
  for (const g of db.data.groups ?? []) {
    if ((g.memberIds ?? []).includes(id)) g.memberIds = g.memberIds.filter((m) => m !== id);
    if ((g.excludedUserIds ?? []).includes(id)) g.excludedUserIds = g.excludedUserIds.filter((m) => m !== id);
  }
  db.data.learningResourceClicks = (db.data.learningResourceClicks ?? []).filter((c) => c.userId !== id);
  // 提醒紀錄與 LINE 綁定碼（lib/reminders.js、routes/line.js）：只屬於本人，一併刪除。
  db.data.reminderLog = (db.data.reminderLog ?? []).filter((r) => r.userId !== id);
  db.data.lineLinkCodes = (db.data.lineLinkCodes ?? []).filter((c) => c.userId !== id);
  for (const s of db.data.coachingSessions ?? []) {
    // 教練筆記與下次焦點：一對一會談是專門寫這位學員的，他刪帳號就一併清空；團隊會談的筆記是寫給整個班的，保留（只移除他的參與紀錄）。
    if (s.type === 'one-on-one' && (s.participantIds ?? []).includes(id)) { delete s.coachNotes; delete s.nextFocus; delete s.notesUpdatedAt; }
    if ((s.participantIds ?? []).includes(id)) s.participantIds = s.participantIds.filter((m) => m !== id);
    if ((s.remindedIds ?? []).includes(id)) s.remindedIds = s.remindedIds.filter((m) => m !== id);
  }
  db.data.sessionReflections = (db.data.sessionReflections ?? []).filter((r) => r.userId !== id);
  db.data.styleCompareLinks = (db.data.styleCompareLinks ?? []).filter((l) => l.ownerId !== id);
  db.data.styleComparePairs = (db.data.styleComparePairs ?? []).filter((p) => !(p.userIds ?? []).includes(id));
  // 主管關係：本人是學員的刪除；本人是主管的結束並去識別化。
  endManagerRelations(db, id, 'manager_deleted');
  db.data.managerAssignments = (db.data.managerAssignments ?? []).filter((a) => a.learnerId !== id);
  for (const a of db.data.managerAssignments) if (a.managerId === id || a.managerEmail === user.email) { a.status = 'ended'; a.endedAt ??= new Date().toISOString(); a.managerId = null; a.managerEmail = ''; a.managerName = '（已刪除的帳號）'; }
  // 主管看到的他評平均：本人是受評者的刪除；評分資料若有變動，相關的平均作廢重算。
  db.data.managerOthersSnapshots = (db.data.managerOthersSnapshots ?? []).filter((x) => x.learnerId !== id);
  settleSnapshots(db);
  // 發展計畫：本人的刪除；本人（主管）在別人計畫裡寫的追蹤紀錄屬於那位員工的計畫，保留內容、拿掉姓名與帳號。
  db.data.developmentPlans = (db.data.developmentPlans ?? []).filter((p) => p.learnerId !== id);
  db.data.wpvScenarioAnswers = (db.data.wpvScenarioAnswers ?? []).filter((r) => r.userId !== id);
  for (const p of db.data.developmentPlans) for (const n of p.notes ?? []) if (n.authorId === id) { n.authorId = null; n.authorName = '（已刪除的帳號）'; }
  db.data.managerInvites = (db.data.managerInvites ?? []).filter((v) => v.joinedUserId !== id && v.email !== user.email);
  // 客戶窗口：本人是窗口的關係結束並去識別化；本人是學員的手動催信與告知失敗紀錄刪除。
  for (const p of db.data.clientPms ?? []) if (p.userId === id || p.email === user.email) { endPm(db, p, 'account_deleted'); Object.assign(p, { userId: null, email: '', name: '（已刪除的帳號）' }); }
  db.data.completionReminders = (db.data.completionReminders ?? []).filter((r) => r.userId !== id);
  db.data.clientRosterRemovals = (db.data.clientRosterRemovals ?? []).filter((r) => r.userId !== id);
  // 彙總報告沒有個人資料；比對用的內部編號換成亂數（仍算「有變動的一人」，擋得住兩版相減）。
  for (const r of db.data.clientReports ?? []) r.basis = r.basis.map((b) => (b.userId === id ? { ...b, userId: randomUUID(), submissionId: null } : b));
  for (const r of db.data.clientPmGroups ?? []) r.noticeFailed = (r.noticeFailed ?? []).filter((k) => k.userId !== id);
  // 稽核紀錄保留「做了什麼、什麼時候」，不再保留 Email
  for (const e of db.data.auditLog ?? []) {
    if (e.actor === id && e.actorEmail) e.actorEmail = null;
  }
  db.data.engagementInvitees = (db.data.engagementInvitees ?? []).filter((i) => !isInviteeOf(user)(i));
  db.data.psysafeLeaders = (db.data.psysafeLeaders ?? []).filter((l) => !isLeaderOf(user)(l));
  for (const s of db.data.engagementSurveys ?? []) if (s.coachId === id) s.coachId = null;
  for (const p of db.data.projects ?? []) p.coachIds = p.coachIds.filter((c) => c !== id);
  dropEntryLinks(db, user);
  db.data.users = db.data.users.filter((u) => u.id !== id);
  pruneFunnelStates(db); // 他的企業作答不在了：只剩他的名單帳戶（含備註）也一併清掉
  (db.data.auditLog ??= []).push({ id: randomUUID(), ts: new Date().toISOString(), actor: null, actorEmail: null, action: 'account_purged', targetUserId: id });
}

/** 排程：刪除所有已到期的帳號。回傳刪除人數。 */
export function purgeDueDeletions(db, now = Date.now()) {
  const due = (db.data.users ?? []).filter((u) => u.deletionScheduledFor && new Date(u.deletionScheduledFor).getTime() <= now);
  for (const u of due) purgeUser(db, u);
  if (due.length) db.persist();
  return due.length;
}

/** 下載我的資料：本人可以拿走的全部內容（JSON）。別人對本人的個別評分不含在內（屬於評分者的匿名資料）。 */
export function exportUserData(db, user) {
  const id = user.id;
  const hold = user.deletionHold ?? {};
  const all = (key) => [...(db.data[key] ?? []), ...(hold[key] ?? [])];
  const groupName = (gid) => (db.data.groups ?? []).find((g) => g.id === gid)?.name ?? null;
  const subs = all('submissions');
  return {
    exportedAt: new Date().toISOString(),
    notice: '這是你在榕光評測的個人資料副本。別人對你的 360° 評分依匿名規則只出現在報告的彙總裡，這裡不含個別評分。',
    account: {
      id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt,
      consent: user.consent ?? null, preferences: user.preferences ?? {},
      activeDays: user.activeDays ?? [],
      emailVerifiedAt: user.emailVerifiedAt ?? null,
      profile: user.profile ?? null,
      googleLinked: Boolean(user.googleSub),
      trial: Boolean(user.trial), trialEndedAt: user.trialEndedAt ?? null,
      entry: user.entry ?? null,
      twoFactorEnabled: Boolean(user.totp?.enc),
      lineLinked: Boolean(user.line?.userId), lineLinkedAt: user.line?.linkedAt ?? null,
      deletionScheduledFor: user.deletionScheduledFor ?? null,
      managerPledge: user.managerPledge ?? null,
    },
    // 主管關係：誰是我的主管、分享了哪些評測摘要；本人是主管時只列筆數與時間，不含部屬姓名。
    managers: all('managerAssignments').filter((a) => a.learnerId === id).map((a) => ({ managerName: a.managerName, group: groupName(a.groupId), status: a.status, shared: Object.keys(a.shares ?? {}), createdAt: a.createdAt, endedAt: a.endedAt ?? null })),
    leaderScenarioAnswers: exportScenarioAnswers(db, all('wpvScenarioAnswers').filter((r) => r.userId === id)),
    developmentPlans: all('developmentPlans').filter((p) => p.learnerId === id).map(({ learnerId, groupId, notes, decideReminded, commentNotified, ...p }) => ({ ...p, group: groupName(groupId), notes: (notes ?? []).map(({ by, authorName, text, at, goal }) => ({ by, authorName, text, at, ...(goal && { goal }) })) })),
    // 客戶窗口：哪些窗口看得到我是否完成、我被手動提醒的紀錄；本人是窗口時列出自己的關係，不含學員資料。
    clientContacts: viewersForLearner(db, id).map((v) => ({ name: v.name, group: v.groupName })),
    completionReminders: (db.data.completionReminders ?? []).filter((r) => r.userId === id).map((r) => ({ group: groupName(r.groupId), at: r.at, by: r.by })),
    clientRosterRemovals: (db.data.clientRosterRemovals ?? []).filter((r) => r.userId === id).map((r) => ({ group: groupName(r.groupId), at: r.at })),
    clientContactRole: (db.data.clientPms ?? []).filter((p) => p.userId === id || p.email === user.email).map((p) => ({ project: (db.data.projects ?? []).find((x) => x.id === p.projectId)?.name ?? null, name: p.name, email: p.email, status: p.status, pledge: p.pledge, weeklyDigest: !p.digestOff, createdAt: p.createdAt, activatedAt: p.activatedAt, endedAt: p.endedAt })),
    // 敬業度調查的邀請名單；作答是匿名的，系統查不到你填了什麼。
    projects: (db.data.projects ?? []).filter((p) => p.coachIds.includes(user.id)).map((p) => p.name),
    psysafeLeadership: all('psysafeLeaders').filter(isLeaderOf(user)).map((l) => ({ organization: (db.data.engagementSurveys ?? []).find((s) => s.id === l.surveyId)?.orgName ?? null, team: l.team, email: l.email, answers: l.answers ?? null, submittedAt: l.submittedAt ?? null })),
    engagementInvitations: all('engagementInvitees').filter(isInviteeOf(user)).map((i) => ({ organization: (db.data.engagementSurveys ?? []).find((s) => s.id === i.surveyId)?.orgName ?? null, name: i.name, email: i.email, dept: i.dept, team: i.team, level: i.level })),
    // 分享羅盤時固定給主管看的他評平均：只列時間，不含數字（和你自己的報告相減可能推出個別評分者）。
    managerOthersAverages: all('managerOthersSnapshots').filter((x) => x.learnerId === id && x.dims).map((x) => ({ assessmentId: x.assessmentId, group: groupName(x.groupId), fixedAt: x.takenAt })),
    planNotesWrittenAsManager: (db.data.developmentPlans ?? []).flatMap((p) => (p.notes ?? []).filter((n) => n.by === 'manager' && n.authorId === id).map((n) => ({ text: n.text, at: n.at }))),
    managing: (db.data.managerAssignments ?? []).filter((a) => a.managerId === id).map((a) => ({ group: groupName(a.groupId), status: a.status, activatedAt: a.activatedAt, endedAt: a.endedAt ?? null })),
    groups: [...new Set([...(db.data.groups ?? []).filter((g) => (g.memberIds ?? []).includes(id)).map((g) => g.id), ...(hold.groupIds ?? [])])]
      .map((gid) => ({ id: gid, name: groupName(gid) })),
    // 專用入口寄給你的登入連結（只含時間與當時同意的政策版本，不含連結本身）。
    loginLinks: (db.data.entryLinks ?? []).filter((l) => l.email === user.email)
      .map(({ entry, createdAt, expiresAt, usedAt, consent }) => ({ entry, createdAt, expiresAt, usedAt, consent })),
    selfAssessments: subs.filter((s) => s.userId === id && isSelf(s)).map((s) => ({
      id: s.id, assessmentId: s.assessmentId ?? 'ai-competency', createdAt: s.createdAt, phase: s.phase ?? null,
      group: groupName(s.groupId ?? s.surveyGroupId), answers: s.answers ?? null, result: s.result ?? null,
      coachComments: (s.comments ?? []).map((c) => ({ coachName: c.coachName ?? null, text: c.text, tips: c.tips ?? [], createdAt: c.createdAt, updatedAt: c.updatedAt ?? null })),
    })),
    ratingsGivenToOthers: subs.filter((s) => s.userId === id && !isSelf(s)).map((s) => {
      const c = all('raterComments').find((x) => x.submissionId === s.id);
      return {
        assessmentId: s.assessmentId ?? 'ai-competency', raterType: s.raterType, createdAt: s.createdAt, answers: s.answers ?? null,
        ...(c ? { openComments: { keep: c.keep, change: c.change } } : {}),
      };
    }),
    goals: all('goals').filter((g) => g.userId === id).map(({ userId, ...g }) => g),
    practice: user.practice ?? null,
    // 平台自動寄給你的提醒：只有類型、管道與時間，沒有內容。
    reminders: (db.data.reminderLog ?? []).filter((r) => r.userId === id).map(({ kind, channel, at }) => ({ kind, channel, at })),
    readingList: all('readingList').filter((r) => r.userId === id).map(({ userId, ...r }) => r),
    courseFollowUps: all('courseFollowUps').filter((r) => r.userId === id).map(({ userId, ...r }) => r),
    // DISC 風格對照：和誰對照（對方姓名與建立時間）；對方的風格屬於對方的資料，不含在這裡。
    styleCompares: all('styleComparePairs').filter((p) => (p.userIds ?? []).includes(id)).map((p) => {
      const otherId = p.userIds.find((x) => x !== id);
      return { partnerName: db.data.users.find((u) => u.id === otherId)?.name ?? null, createdAt: p.createdAt };
    }),
    // 追蹤 360°：本人發起的（構面、時間、評分者人數）與本人替別人填的回覆。別人對本人的個別回覆不含在內。
    pulseChecks: all('pulseChecks').filter((p) => p.rateeId === id).map((p) => ({
      assessmentId: p.assessmentId, dimensionName: p.dimensionName, createdAt: p.createdAt, closesAt: p.closesAt, status: p.status, raterCount: (p.raters ?? []).length,
    })),
    pulseRatingsGivenToOthers: all('pulseResponses').filter((r) => r.raterUserId === id).map((r) => ({
      assessmentId: r.assessmentId, raterType: r.raterType, answers: r.answers ?? null, change: r.change ?? null, createdAt: r.createdAt,
    })),
    // 企業 AI 成熟度評測：本人自己填的內容（逐題分數、需求、同意聯繫與否）。顧問的面談預備單不屬於這份資料。
    companyMaturity: all('companyMaturityResponses').filter((r) => r.userId === id).map((r) => ({
      version: r.version, status: r.status, g1: r.g1, headcount: r.p1, industry: r.p2, answers: r.answers, needs: r.n, sx: r.sx ?? null,
      startedAt: r.startedAt, submittedAt: r.submittedAt ?? null, consentContact: r.n?.n6 === true,
    })),
    coachingReflections: all('sessionReflections').filter((r) => r.userId === id).map(({ userId, ...r }) => {
      const s = (db.data.coachingSessions ?? []).find((x) => x.id === r.sessionId);
      return { ...r, session: s ? { title: s.title, type: s.type, sessionDate: s.sessionDate } : null };
    }),
  };
}
