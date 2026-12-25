import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { asyncHandler, auditLog } from '../lib/helpers.js';
import { requireFeature } from '../lib/features.js';
import { isArchived, archivedConflict } from '../lib/groupArchive.js';
import { appBaseUrl, isMailConfigured, sendMail } from '../lib/mailer.js';
import { inviteState, maskEmail, normalizeEmail } from '../lib/memberInvites.js';
import { acceptManagerInvite, activeRelation, assign, checkRows, endAssignment, findManagerInvite, learnerSide, openAssignments, PLEDGE_VERSION, relationsOf, revokeUnusedInvites } from '../lib/managers.js';
import { buildManagerInviteMail, managerInviteLink } from '../lib/managerMail.js';
import { coachPlanView, planForManager, planProgress, planStatus, planSummary } from '../lib/plans.js';
import { lastManualAt, MANUAL_COOLDOWN_DAYS, prepareManual, sendManualReminder } from '../lib/planReminders.js';
import { buildSummary, classAssessmentDone, shareableFor } from '../lib/managerSummary.js';
import { readSnapshot, syncShare } from '../lib/othersSnapshot.js';

const MAX_ROWS = 300;
const NOT_FOUND = { code: 'NOT_FOUND', error: '找不到這位成員' };
const BAD_INVITE = { code: 'INVITE_INVALID', error: '這個主管邀請連結無效、已過期或已被收回，請向教練索取新的連結。' };

/** 主管角色（S3，MANAGER_ROLE_ENABLED；規格 docs/MANAGER_ROLE.md）。開關關閉時每一條都是 404。 */
export function createTeamRouter({ db, requireAuth, requireCoach, requireAdmin }) {
  const router = Router();
  const on = requireFeature('manager');
  // 邀請連結：只算查不到或被拒的次數。同公司的主管常共用一個對外 IP，成功的也算會讓後面的人看到「邀請無法使用」。
  const inviteLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: { code: 'RATE_LIMIT', error: '嘗試次數過多，請一分鐘後再試' } });
  const lookup = rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, message: { error: '請求過於頻繁，請稍後再試' } });
  const nameOf = (id) => db.data.assessments.find((a) => a.id === id)?.name ?? id;
  const groupInfo = (g) => ({ id: g.id, name: g.name, startDate: g.startDate ?? null, endDate: g.endDate ?? null });
  const row = ({ a, group, learner }) => ({
    learnerId: learner.id, name: learner.name, email: learner.email, group: groupInfo(group),
    assessment: { name: nameOf(group.assessmentId), completed: classAssessmentDone(db, learner.id, group) },
    plan: planStatus(db, learner.id, group.id), planProgress: planProgress(planForManager(db, learner.id, group.id)),
    sharedCount: Object.keys(a.shares ?? {}).filter((id) => shareableFor(db).includes(id)).length,
  });

  // ── 主管端 ──
  router.get('/team', on, requireAuth, (req, res) => {
    res.json({ members: relationsOf(db, req.user.id).map(row) });
  });

  // ── 學員端（要放在 /team/:learnerId 前面）──
  const mine = (userId) => openAssignments(db).filter((a) => a.learnerId === userId && a.status === 'active' && learnerSide(db, a));
  const managerView = (a) => ({
    id: a.id, managerName: db.data.users.find((u) => u.id === a.managerId)?.name ?? a.managerName,
    groupName: db.data.groups.find((g) => g.id === a.groupId)?.name ?? '',
    assessments: shareableFor(db).map((id) => ({ id, name: nameOf(id), shared: Boolean(a.shares?.[id]) })),
  });
  router.get('/team/my-managers', on, requireAuth, (req, res) => res.json({ managers: mine(req.user.id).map(managerView) }));

  router.put('/team/my-managers/:id/shares', on, requireAuth, (req, res) => {
    const a = mine(req.user.id).find((x) => x.id === req.params.id);
    if (!a) return res.status(404).json(NOT_FOUND);
    const { assessmentId, shared } = req.body ?? {};
    if (!shareableFor(db).includes(assessmentId) || typeof shared !== 'boolean') return res.status(400).json({ code: 'VALIDATION_ERROR', error: '分享設定不正確' });
    a.shares ??= {};
    if (shared !== Boolean(a.shares[assessmentId])) {
      if (shared) a.shares[assessmentId] = new Date().toISOString(); else delete a.shares[assessmentId];
      syncShare(db, a, assessmentId, shared);
      db.persist();
      auditLog(req, shared ? 'manager_share_grant' : 'manager_share_revoke', { assignmentId: a.id, groupId: a.groupId, managerId: a.managerId, assessmentId });
    }
    res.json({ manager: managerView(a) });
  });

  // ── 主管邀請 ──
  router.get('/team/invite/:code', on, inviteLimiter, (req, res) => {
    const found = findManagerInvite(db, req.params.code);
    if (!found) return res.status(404).json(BAD_INVITE);
    const { invite, group } = found;
    res.json({ groupName: group.name, name: invite.name, email: invite.email, accountExists: db.data.users.some((u) => u.email === invite.email), expiresAt: invite.expiresAt, pledgeVersion: PLEDGE_VERSION });
  });

  router.post('/team/invite/:code/accept', on, requireAuth, inviteLimiter, (req, res) => {
    const found = findManagerInvite(db, req.params.code);
    if (!found) return res.status(404).json(BAD_INVITE);
    if (found.invite.email !== normalizeEmail(req.user.email)) return res.status(403).json({ code: 'INVITE_EMAIL_MISMATCH', error: `這個邀請是寄給另一個 Email（${maskEmail(found.invite.email)}），請改用那個帳號登入。` });
    if (req.user.role === 'admin') return res.status(403).json({ code: 'FORBIDDEN', error: '管理員帳號不能當主管' });
    if (req.body?.acceptPledge !== true) return res.status(400).json({ code: 'PLEDGE_REQUIRED', error: '請先閱讀並同意主管保密聲明' });
    const count = acceptManagerInvite(db, found, req.user);
    db.persist();
    auditLog(req, 'manager_invite_accept', { groupId: found.group.id, count, pledge: PLEDGE_VERSION });
    res.json({ ok: true, count });
  });

  router.get('/team/:learnerId', on, requireAuth, (req, res) => {
    const rel = activeRelation(db, req.user.id, req.params.learnerId, typeof req.query.groupId === 'string' ? req.query.groupId : null);
    if (!rel) return res.status(404).json(NOT_FOUND);
    const shared = shareableFor(db).filter((id) => rel.a.shares?.[id]);
    const summaries = shared.map((assessmentId) => buildSummary(db, { learnerId: rel.learner.id, groupId: rel.group.id, assessmentId, others: readSnapshot(db, rel.a.othersSnapshots?.[assessmentId], req.user.id) }));
    auditLog(req, 'manager_view_learner', { learnerId: rel.learner.id, groupId: rel.group.id, assessmentIds: shared });
    const last = lastManualAt(db, req.user.id, rel.learner.id);
    res.json({ member: row(rel), remindAgainAt: last && Date.now() - last < MANUAL_COOLDOWN_DAYS * 86400000 ? new Date(last + MANUAL_COOLDOWN_DAYS * 86400000).toISOString() : null, summaries, notShared: shareableFor(db).filter((id) => !shared.includes(id)).map(nameOf) });
  });

  // ── 主管手動提醒 ──
  const remindInput = (req) => ({ manager: req.user, learnerId: req.params.learnerId, groupId: typeof req.body?.groupId === 'string' ? req.body.groupId : null, kind: req.body?.kind, message: req.body?.message });
  const refuse = (res, r) => (r ? res.status(r.status).json({ code: r.code, error: r.error }) : res.status(404).json(NOT_FOUND));
  router.post('/team/:learnerId/remind/preview', on, requireAuth, lookup, (req, res) => {
    const r = prepareManual(db, remindInput(req));
    if (!r?.ok) return refuse(res, r);
    res.json({ subject: r.mail.subject, text: r.mail.text });
  });
  router.post('/team/:learnerId/remind', on, requireAuth, lookup, asyncHandler(async (req, res) => {
    const input = remindInput(req);
    const r = await sendManualReminder(db, input);
    if (!r?.ok) return refuse(res, r);
    auditLog(req, 'manager_remind', { learnerId: input.learnerId, groupId: input.groupId, kind: input.kind, channel: r.channel });
    res.json({ ok: true });
  }));

  // ── 管理員：全部主管關係（改派用教練同一組端點）──
  router.get('/admin/managers', on, requireAuth, requireAdmin, (req, res) => {
    const assignments = openAssignments(db).map((a) => ({ a, side: learnerSide(db, a) })).filter((x) => x.side).map(({ a, side }) => ({
      id: a.id, groupId: a.groupId, groupName: side.group.name, learnerName: side.learner.name, learnerEmail: side.learner.email,
      managerName: a.managerName, managerEmail: a.managerEmail, status: a.status, createdAt: a.createdAt,
    })).sort((x, y) => x.groupName.localeCompare(y.groupName, 'zh-Hant') || x.learnerName.localeCompare(y.learnerName, 'zh-Hant'));
    res.json({ assignments });
  });

  // ── 教練與管理員：指派 ──
  const own = (req, res, next) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group || (req.user.role !== 'admin' && group.coachId !== req.user.id)) return res.status(403).json({ error: '無權限' });
    if (isArchived(group)) return archivedConflict(res);
    req.group = group;
    next();
  };
  const coachOf = [on, requireAuth, requireCoach, own];
  const listing = (group) => ({
    mailConfigured: isMailConfigured(),
    summary: planSummary(db, group.id),
    assignments: openAssignments(db).filter((a) => a.groupId === group.id).map((a) => {
      const learner = db.data.users.find((u) => u.id === a.learnerId);
      return { id: a.id, learnerId: a.learnerId, learnerName: learner?.name ?? '（已刪除的帳號）', learnerEmail: learner?.email ?? '', managerName: a.managerName, managerEmail: a.managerEmail, status: a.status, createdAt: a.createdAt };
    }).sort((x, y) => x.learnerName.localeCompare(y.learnerName, 'zh-Hant')),
    invites: (db.data.managerInvites ?? []).filter((v) => v.groupId === group.id && ['invited', 'expired'].includes(inviteState(v)))
      .map((v) => ({ id: v.id, name: v.name, email: v.email, state: inviteState(v), link: managerInviteLink(v.code, appBaseUrl()), expiresAt: v.expiresAt, lastSentAt: v.lastSentAt })),
  });
  const rowsOf = (req, res) => {
    const rows = req.body?.rows;
    if (!Array.isArray(rows) || !rows.length || rows.length > MAX_ROWS) { res.status(400).json({ code: 'VALIDATION_ERROR', error: `請提供 1 到 ${MAX_ROWS} 列名單` }); return null; }
    return checkRows(db, req.group, rows);
  };

  router.get('/coach/groups/:id/managers', coachOf, (req, res) => res.json(listing(req.group)));
  router.get('/coach/groups/:id/plans/:learnerId', coachOf, (req, res) => {
    const { learnerId } = req.params;
    if (!openAssignments(db).some((a) => a.groupId === req.group.id && a.learnerId === learnerId)) return res.status(404).json({ error: '找不到這位學員的主管指派' });
    const plan = coachPlanView(planForManager(db, learnerId, req.group.id));
    if (plan) auditLog(req, 'coach_view_plan', { groupId: req.group.id, learnerId });
    res.json({ plan });
  });
  router.post('/coach/groups/:id/managers/preview', coachOf, (req, res) => {
    const rows = rowsOf(req, res);
    if (rows) res.json({ rows: rows.map(({ previousId, ...r }) => r) });
  });
  const apply = (req, r) => {
    const a = assign(db, req.group, r, req.user.id);
    auditLog(req, r.action === 'reassign' ? 'manager_reassign' : 'manager_assign', { groupId: req.group.id, assignmentId: a.id, learnerId: r.learnerId, ...(r.previousId && { previousId: r.previousId }) });
  };
  router.post('/coach/groups/:id/managers', coachOf, (req, res) => {
    const rows = rowsOf(req, res);
    if (!rows) return;
    const result = { new: 0, reassign: 0, same: 0, error: 0 };
    for (const r of rows) {
      result[r.action] += 1;
      if (r.action === 'new' || r.action === 'reassign') apply(req, r);
    }
    revokeUnusedInvites(db, req.group.id);
    db.persist();
    res.json({ result, errors: rows.filter((r) => r.action === 'error').map(({ line, learnerEmail, error }) => ({ line, learnerEmail, error })), ...listing(req.group) });
  });

  const find = (req) => openAssignments(db).find((a) => a.id === req.params.assignmentId && a.groupId === req.group.id);
  router.patch('/coach/groups/:id/managers/:assignmentId', coachOf, (req, res) => {
    const a = find(req);
    if (!a) return res.status(404).json({ error: '找不到這筆指派' });
    const learner = db.data.users.find((u) => u.id === a.learnerId);
    const [r] = checkRows(db, req.group, [{ learnerName: learner?.name, learnerEmail: learner?.email, managerName: req.body?.managerName, managerEmail: req.body?.managerEmail }]);
    if (r.action === 'error') return res.status(400).json({ code: 'VALIDATION_ERROR', error: r.error });
    if (r.action === 'reassign') { apply(req, r); revokeUnusedInvites(db, req.group.id); db.persist(); }
    res.json(listing(req.group));
  });
  router.delete('/coach/groups/:id/managers/:assignmentId', coachOf, (req, res) => {
    const a = find(req);
    if (!a) return res.status(404).json({ error: '找不到這筆指派' });
    endAssignment(a, 'removed');
    revokeUnusedInvites(db, req.group.id);
    db.persist();
    auditLog(req, 'manager_unassign', { groupId: req.group.id, assignmentId: a.id, learnerId: a.learnerId });
    res.json(listing(req.group));
  });

  router.post('/coach/groups/:id/managers/send', coachOf, asyncHandler(async (req, res) => {
    if (!isMailConfigured()) return res.status(503).json({ code: 'CONFIG_ERROR', error: '尚未設定寄信服務，請先複製連結自行寄出。' });
    const recent = (v) => v.lastSentAt && Date.now() - Date.parse(v.lastSentAt) < 3600000; // 同一封 1 小時內不重寄
    const targets = (db.data.managerInvites ?? []).filter((v) => v.groupId === req.group.id && inviteState(v) === 'invited' && !recent(v) && (!req.body?.inviteId || v.id === req.body.inviteId));
    let sent = 0; let failed = 0;
    for (const v of targets) {
      const r = await sendMail({ to: v.email, ...buildManagerInviteMail({ group: req.group, invite: v }) });
      if (r.ok) { sent += 1; v.lastSentAt = new Date().toISOString(); v.sendCount = (v.sendCount ?? 0) + 1; } else failed += 1;
    }
    db.persist();
    auditLog(req, 'send_manager_invites', { groupId: req.group.id, sent, failed });
    res.json({ sent, failed, ...listing(req.group) });
  }));

  return router;
}
