import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { asyncHandler, auditLog } from '../lib/helpers.js';
import { requireFeature } from '../lib/features.js';
import { completionState } from '../lib/completion.js';
import { archivedConflict, isArchived } from '../lib/groupArchive.js';
import { buildInviteMail } from '../lib/inviteMail.js';
import { isMailConfigured, sendMail } from '../lib/mailer.js';
import { inviteState, normalizeEmail } from '../lib/memberInvites.js';
import { assign, checkRows, revokeUnusedInvites } from '../lib/managers.js';
import { buildManagerInviteMail } from '../lib/managerMail.js';
import { canManage, isOpenToClient, progressOf, refOf, viewersOf, visibleGroup } from '../lib/clientPms.js';
import { withClientNotice } from '../lib/clientPmMail.js';
import { checkRoster, DAILY_INVITES, invitedToday, inviteRow, MAX_ROSTER_ROWS, removedPeople, removePerson, restorePerson } from '../lib/clientRoster.js';
import { buildClientReport, releasedReport, releaseReport, withdrawReport } from '../lib/clientReport.js';
import { groupView } from './clientPm.js';

const NOT_FOUND = { error: '找不到這個頁面' };
const NO_PERSON = { code: 'NOT_FOUND', error: '找不到這位學員，請重新整理名單' };

/** 客戶窗口 M2（名單、指派主管）與 M3（下載彙總報告）；CLIENT_PM_MANAGE_ENABLED，docs/CLIENT_PM_ROLE.md 第 8、9 節。 */
export function createClientPmManageRouter({ db, requireAuth, requireCoach }) {
  const router = Router();
  const on = requireFeature('clientPmManage');
  const limiter = rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, message: { code: 'RATE_LIMIT', error: '嘗試次數過多，請一分鐘後再試' } });
  const seen = (req, res, next) => { req.rel = visibleGroup(db, req.user, req.params.id); return req.rel ? next() : res.status(404).json(NOT_FOUND); };
  const manages = (req, res, next) => (canManage(req.rel.row) ? next() : res.status(404).json(NOT_FOUND));
  const win = [on, requireAuth, seen];
  const mgr = [...win, limiter, manages];
  const person = (req) => progressOf(db, req.rel.pm, req.rel.group).people.find((x) => x.ref === req.body?.ref);

  // ── M2 名單 ──
  const rowsOf = (req, res) => {
    const rows = req.body?.rows;
    if (!Array.isArray(rows) || !rows.length || rows.length > MAX_ROSTER_ROWS) { res.status(400).json({ code: 'VALIDATION_ERROR', error: `請提供 1 到 ${MAX_ROSTER_ROWS} 列名單` }); return null; }
    if (!completionState(db, req.rel.group).open) { res.status(409).json({ code: 'NOT_OPEN', error: '這個班目前不在施測期間，不能新增學員。' }); return null; }
    return checkRoster(db, req.rel.group, rows);
  };
  router.post('/client-pm/groups/:id/roster/preview', mgr, (req, res) => {
    const rows = rowsOf(req, res);
    if (rows) res.json({ rows });
  });
  router.post('/client-pm/groups/:id/roster', mgr, asyncHandler(async (req, res) => {
    const rows = rowsOf(req, res);
    if (!rows) return;
    if (!isMailConfigured()) return res.status(503).json({ code: 'CONFIG_ERROR', error: '目前無法寄信，請聯絡教練。' });
    const { group } = req.rel;
    const fresh = rows.filter((r) => r.action === 'new');
    if (invitedToday(db, req.user.id) + fresh.length > DAILY_INVITES) return res.status(429).json({ code: 'DAILY_LIMIT', error: `每天最多邀請 ${DAILY_INVITES} 人，請明天再繼續。` });
    const invites = fresh.map((r) => inviteRow(db, group, r, req.user.id)); // 先全部存好再寄：同時送兩次也只會有一份邀請
    group.updatedAt = new Date().toISOString();
    db.persist();
    let sent = 0;
    for (const invite of invites) {
      const r = await sendMail({ to: invite.email, ...withClientNotice(buildInviteMail({ group, invite }), isOpenToClient(db, group) ? viewersOf(db, group) : []) });
      if (r.ok) { sent += 1; invite.lastSentAt = new Date().toISOString(); invite.sendCount += 1; }
    }
    db.persist();
    const errors = rows.filter((r) => r.action === 'error');
    auditLog(req, 'client_pm_roster_import', { groupId: group.id, invited: invites.length, sent, same: rows.length - fresh.length - errors.length, errors: errors.length });
    res.json({ invited: invites.length, sent, failed: invites.length - sent, errors, ...groupView(db, req.rel) });
  }));
  router.post('/client-pm/groups/:id/remove', mgr, (req, res) => {
    const p = person(req);
    if (!p) return res.status(404).json(NO_PERSON);
    removePerson(db, req.rel.group, p.who, req.rel.pm.id);
    db.persist();
    auditLog(req, 'client_pm_remove_member', { groupId: req.rel.group.id, ...p.who });
    res.json(groupView(db, req.rel));
  });
  router.post('/client-pm/groups/:id/restore', mgr, (req, res) => {
    const { pm, group } = req.rel;
    const u = removedPeople(db, group).find((x) => refOf(pm, `u:${x.id}`) === req.body?.ref);
    if (!u) return res.status(404).json(NO_PERSON);
    restorePerson(db, group, u.id);
    db.persist();
    auditLog(req, 'client_pm_restore_member', { groupId: group.id, userId: u.id });
    res.json(groupView(db, req.rel));
  });

  // ── M2 指派直屬主管（主管功能也要開）──
  router.post('/client-pm/groups/:id/manager', requireFeature('manager'), mgr, asyncHandler(async (req, res) => {
    const p = person(req); const { group } = req.rel;
    if (!p?.who.userId) return res.status(404).json(NO_PERSON);
    const refuse = (error, code = 'VALIDATION_ERROR', status = 400) => res.status(status).json({ code, error });
    // 窗口永遠看不到發展計畫與分享內容，所以不能把自己設成別人的主管。
    if (normalizeEmail(req.body?.managerEmail) === normalizeEmail(req.user.email)) return refuse('不能指派您自己。如果您就是這位學員的直屬主管，請聯絡教練設定。');
    const [r] = checkRows(db, group, [{ learnerName: p.name, learnerEmail: p.email, managerName: req.body?.managerName, managerEmail: req.body?.managerEmail }]);
    if (r.action === 'error') return refuse(/管理員|不能使用/.test(r.error) ? '這個 Email 不能設為主管，請聯絡教練。' : r.error);
    if (r.action === 'reassign' && req.body?.confirmReassign !== true) return refuse(`目前的主管是 ${r.previousManager}。確定要更換嗎？`, 'REASSIGN_CONFIRM', 409);
    let mailed = null;
    if (r.action !== 'same') {
      const a = assign(db, group, r, req.user.id);
      revokeUnusedInvites(db, group.id);
      db.persist();
      auditLog(req, r.action === 'reassign' ? 'manager_reassign' : 'manager_assign', { groupId: group.id, assignmentId: a.id, learnerId: r.learnerId, by: 'client', ...(r.previousId && { previousId: r.previousId }) });
      const invite = a.status === 'pending' && (db.data.managerInvites ?? []).find((v) => v.groupId === group.id && v.email === a.managerEmail && inviteState(v) === 'invited');
      if (invite && !invite.lastSentAt) { // 同一位主管只寄一封，之後指派的學員接受邀請時一起生效
        mailed = isMailConfigured() && (await sendMail({ to: invite.email, ...buildManagerInviteMail({ group, invite }) })).ok;
        if (mailed) { invite.lastSentAt = new Date().toISOString(); invite.sendCount += 1; db.persist(); }
      }
    }
    res.json({ mailed, ...groupView(db, req.rel) });
  }));

  // ── M3 報告 ──
  router.get('/client-pm/groups/:id/report', win, (req, res) => {
    const r = releasedReport(db, req.rel.group.id);
    if (!r) return res.status(404).json(NOT_FOUND);
    auditLog(req, 'client_pm_view_report', { groupId: req.rel.group.id, reportId: r.id });
    res.json({ releasedAt: r.releasedAt, report: r.data });
  });
  const own = (req, res, next) => {
    const g = (db.data.groups ?? []).find((x) => x.id === req.params.id);
    if (!g || (req.user.role !== 'admin' && g.coachId !== req.user.id)) return res.status(404).json({ error: '找不到這個班級' });
    if (isArchived(g)) return archivedConflict(res);
    req.group = g;
    return next();
  };
  const coachOf = [on, requireAuth, requireCoach, own];
  const status = (group) => ({ releasedAt: releasedReport(db, group.id)?.releasedAt ?? null, viewers: viewersOf(db, group) });
  router.get('/coach/groups/:id/client-report', coachOf, (req, res) => {
    const b = buildClientReport(db, req.group);
    res.json({ ...status(req.group), blocked: b.error ?? null, preview: b.data ?? null });
  });
  router.post('/coach/groups/:id/client-report', coachOf, (req, res) => {
    if (!viewersOf(db, req.group).length) return res.status(409).json({ code: 'NO_VIEWER', error: '這個班還沒有開放給任何窗口。' });
    const b = buildClientReport(db, req.group);
    if (b.error) return res.status(409).json({ code: 'REPORT_BLOCKED', error: b.error });
    const r = releaseReport(db, req.group, b, req.user.id);
    db.persist();
    auditLog(req, 'client_report_release', { groupId: req.group.id, reportId: r.id, respondents: r.data.respondents });
    res.status(201).json(status(req.group));
  });
  router.delete('/coach/groups/:id/client-report', coachOf, (req, res) => {
    withdrawReport(db, req.group.id);
    db.persist();
    auditLog(req, 'client_report_withdraw', { groupId: req.group.id });
    res.json(status(req.group));
  });
  return router;
}
