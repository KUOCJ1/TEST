import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { asyncHandler, auditLog } from '../lib/helpers.js';
import { isArchived } from '../lib/groupArchive.js';
import { isStaffAccount } from '../lib/learners.js';
import { isMailConfigured, sendMail } from '../lib/mailer.js';
import { maskEmail, normalizeEmail } from '../lib/memberInvites.js';
import { POLICY_VERSION } from '../lib/policy.js';
import { completionState } from '../lib/completion.js';
import {
  acceptPm, canManage, CLIENT_PLEDGE_VERSION, createPm, displayName, endPm, findClientInvite, isVisible, livePms, NOTICE_DAYS, openRowsOf, pmState, progressOf, publicPerson,
  recordReminder, refOf, relationsFor, renewInvite, SENSITIVE_ASSESSMENTS, viewersForLearner, visibleGroup,
} from '../lib/clientPms.js';
import { featureOn, requireFeature } from '../lib/features.js';
import { openAssignments } from '../lib/managers.js';
import { removedPeople } from '../lib/clientRoster.js';
import { releasedReport } from '../lib/clientReport.js';
import { buildClientInviteMail, buildClientRemindMail, buildNoticeMail, clientInviteLink, linkFor, PREVIEW_LINK } from '../lib/clientPmMail.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NOT_FOUND = { error: '找不到這個頁面' };
const BAD_INVITE = { code: 'INVITE_INVALID', error: '這個窗口邀請連結無效、已過期或已被收回，請向教練索取新的連結。' };
const bad = (error, code = 'VALIDATION_ERROR') => ({ status: 400, code, error });

/** 一班的名單回應（白名單欄位）。manage 只給教練授權管理名單的窗口。 */
export function groupView(db, { pm, group, row }) {
  const p = progressOf(db, pm, group);
  if (!canManage(row)) return { group: p.group, people: p.people.map(publicPerson) };
  const managers = featureOn('manager') ? new Map(openAssignments(db).filter((a) => a.groupId === group.id).map((a) => [a.learnerId, { name: a.managerName, email: a.managerEmail, accepted: a.status === 'active' }])) : null;
  return {
    group: p.group,
    people: p.people.map((x) => ({ ...publicPerson(x), ...(managers && x.who.userId && { manager: managers.get(x.who.userId) ?? null }) })),
    manage: { managers: Boolean(managers), removed: removedPeople(db, group).map((u) => ({ ref: refOf(pm, `u:${u.id}`), name: u.name, email: u.email })) },
  };
}

/** 客戶專案經理（窗口）：docs/CLIENT_PM_ROLE.md。窗口端回應一律用白名單欄位，看不到就是 404。 */
export function createClientPmRouter({ db, requireAuth, requireCoach, requireAdmin }) {
  const router = Router();
  const on = requireFeature('clientPm');
  const limiter = (o = {}) => rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, message: { code: 'RATE_LIMIT', error: '嘗試次數過多，請一分鐘後再試' }, ...o });
  const inviteLimiter = limiter({ skipSuccessfulRequests: true });
  const remindLimiter = limiter();
  const refuse = (res, e) => res.status(e.status).json({ code: e.code, error: e.error });

  // ── 學員與導覽 ──
  router.get('/client-pm/mine', on, requireAuth, (req, res) => res.json({ viewers: viewersForLearner(db, req.user.id) }));
  router.get('/client-pm/status', on, requireAuth, (req, res) => res.json({ active: relationsFor(db, req.user).length > 0 }));

  // ── 邀請 ──
  router.get('/client-pm/invite/:code', on, inviteLimiter, (req, res) => {
    const found = findClientInvite(db, req.params.code);
    if (!found) return res.status(404).json(BAD_INVITE);
    const { invite, project } = found;
    res.json({ projectName: project.name, name: invite.name, email: invite.email, accountExists: db.data.users.some((u) => u.email === invite.email), expiresAt: invite.expiresAt, pledgeVersion: CLIENT_PLEDGE_VERSION });
  });
  router.post('/client-pm/invite/:code/accept', on, requireAuth, inviteLimiter, (req, res) => {
    const found = findClientInvite(db, req.params.code);
    if (!found) return res.status(404).json(BAD_INVITE);
    if (found.invite.email !== normalizeEmail(req.user.email)) return res.status(403).json({ code: 'INVITE_EMAIL_MISMATCH', error: `這個邀請是寄給另一個 Email（${maskEmail(found.invite.email)}），請改用那個帳號登入。` });
    if (isStaffAccount(req.user)) return res.status(403).json({ code: 'FORBIDDEN', error: '教練與管理員帳號不能當窗口' });
    if (req.user.consent?.version !== POLICY_VERSION) return res.status(403).json({ code: 'CONSENT_REQUIRED', error: '請先閱讀並同意最新的隱私權政策與服務條款' });
    if (req.body?.acceptPledge !== true) return res.status(400).json({ code: 'PLEDGE_REQUIRED', error: '請先閱讀並同意保密聲明' });
    acceptPm(db, found.invite, req.user);
    db.persist();
    auditLog(req, 'client_pm_accept', { clientPmId: found.invite.id, projectId: found.project.id, pledge: CLIENT_PLEDGE_VERSION });
    res.json({ ok: true });
  });

  // ── 窗口端 ──
  const reportInfo = (g) => { const r = featureOn('clientPmManage') && releasedReport(db, g.id); return r ? { reportReleasedAt: r.releasedAt } : {}; };
  router.get('/client-pm', on, requireAuth, (req, res) => {
    const mine = relationsFor(db, req.user);
    if (!mine.length) return res.status(404).json(NOT_FOUND);
    auditLog(req, 'client_pm_view', { projectIds: mine.map((p) => p.projectId) });
    res.json({
      digestOff: mine.every((p) => p.digestOff),
      projects: mine.map((pm) => {
        const open = openRowsOf(db, pm);
        return {
          name: db.data.projects.find((p) => p.id === pm.projectId).name,
          groups: open.filter((x) => isVisible(x.row)).map((x) => ({ ...progressOf(db, pm, x.group).group, ...reportInfo(x.group) })),
          waiting: open.filter((x) => !isVisible(x.row)).map((x) => ({ name: x.group.name, visibleFrom: x.row.visibleFrom })),
        };
      }),
    });
  });
  router.put('/client-pm/digest', on, requireAuth, (req, res) => {
    const mine = relationsFor(db, req.user);
    if (!mine.length) return res.status(404).json(NOT_FOUND);
    if (typeof req.body?.off !== 'boolean') return res.status(400).json({ code: 'VALIDATION_ERROR', error: '設定不正確' });
    for (const pm of mine) pm.digestOff = req.body.off;
    db.persist();
    res.json({ digestOff: req.body.off });
  });
  const seen = (req, res, next) => {
    req.rel = visibleGroup(db, req.user, req.params.id);
    return req.rel ? next() : res.status(404).json(NOT_FOUND);
  };
  router.get('/client-pm/groups/:id', on, requireAuth, seen, (req, res) => {
    auditLog(req, 'client_pm_view_group', { groupId: req.rel.group.id });
    res.json(groupView(db, req.rel));
  });

  /** 這次要催誰：沒給 ref 就是整班未完成的人。預覽與送出共用，送出時重新判斷。 */
  const targets = (req) => {
    const { pm, group } = req.rel;
    const p = progressOf(db, pm, group);
    const one = req.body?.ref === undefined ? null : p.people.find((x) => x.ref === req.body.ref);
    if (req.body?.ref !== undefined && !one) return { error: { status: 404, code: 'NOT_FOUND', error: '找不到這位學員，請重新整理名單' } };
    const list = (one ? [one] : p.people).filter((x) => !x.completed);
    const send = list.filter((x) => x.canRemind);
    if (!send.length) return { error: { status: 409, code: 'NOTHING_TO_REMIND', error: one?.remindNote || (one ? '這位學員已經完成，不需要提醒。' : '目前沒有可以提醒的人。') } };
    return { phase: p.group.phase, send, skipped: list.filter((x) => !x.canRemind).map((x) => ({ name: x.name, reason: x.remindNote })) };
  };
  router.post('/client-pm/groups/:id/remind/preview', on, requireAuth, seen, remindLimiter, (req, res) => {
    const t = targets(req);
    if (t.error) return refuse(res, t.error);
    const { pm, group } = req.rel;
    const mail = buildClientRemindMail({ group, phase: t.phase, pmName: displayName(db, pm), name: t.send[0].name, link: PREVIEW_LINK });
    res.json({ subject: mail.subject, text: mail.text, recipients: t.send.map((x) => ({ name: x.name, email: x.email })), skipped: t.skipped });
  });
  router.post('/client-pm/groups/:id/remind', on, requireAuth, seen, remindLimiter, asyncHandler(async (req, res) => {
    if (!isMailConfigured()) return res.status(503).json({ code: 'CONFIG_ERROR', error: '目前無法寄信，請聯絡教練。' });
    const t = targets(req);
    if (t.error) return refuse(res, t.error);
    const { pm, group } = req.rel;
    const undo = t.send.map((x) => recordReminder(db, group.id, x.who, 'client')); // 先全部記下再寄：同時按兩次也只寄一封
    db.persist();
    let sent = 0; let failed = 0;
    for (const [i, x] of t.send.entries()) {
      const r = await sendMail({ to: x.email, ...buildClientRemindMail({ group, phase: t.phase, pmName: displayName(db, pm), name: x.name, link: linkFor(db, x) }) });
      if (r.ok) sent += 1; else { failed += 1; undo[i](); }
    }
    db.persist();
    auditLog(req, 'client_pm_remind', { groupId: group.id, sent, failed, skipped: t.skipped.length });
    res.json({ sent, failed, skipped: t.skipped });
  }));

  // ── 教練與管理員 ──
  const isAdmin = (req) => req.user.role === 'admin';
  const project = (req, res, next) => {
    req.project = (db.data.projects ?? []).find((p) => p.id === req.params.id && (isAdmin(req) || p.coachIds.includes(req.user.id)));
    return req.project ? next() : res.status(404).json({ error: '找不到這個專案' });
  };
  const coachOf = [on, requireAuth, requireCoach, project];
  const owns = (req, g) => isAdmin(req) || g.coachId === req.user.id;
  const ownGroups = (req) => (db.data.groups ?? []).filter((g) => g.projectId === req.project.id && !isArchived(g) && owns(req, g));
  const canEnd = (req, pm) => isAdmin(req) || openRowsOf(db, pm).every((x) => owns(req, x.group));
  const listing = (req) => ({
    mailConfigured: isMailConfigured(), noticeDays: NOTICE_DAYS,
    choices: ownGroups(req).map((g) => ({ id: g.id, name: g.name, blocked: SENSITIVE_ASSESSMENTS.has(g.assessmentId) })),
    clientPms: livePms(db).filter((p) => p.projectId === req.project.id).map((pm) => {
      const open = openRowsOf(db, pm); const mine = open.filter((x) => owns(req, x.group)); const state = pmState(pm);
      return {
        id: pm.id, name: pm.name, email: pm.email, state, expiresAt: pm.status === 'pending' ? pm.expiresAt : null, link: state === 'pending' ? clientInviteLink(pm.code) : null, canEnd: canEnd(req, pm),
        groups: mine.map((x) => ({ id: x.group.id, name: x.group.name, canManage: x.row.canManage === true, visibleFrom: x.row.visibleFrom, noticeFailed: x.row.noticeFailed.map((k) => nameOf(k)).filter(Boolean) })), otherGroups: open.length - mine.length,
      };
    }),
  });
  const nameOf = ({ userId, inviteId }) => (userId ? db.data.users.find((u) => u.id === userId)?.name : (db.data.memberInvites ?? []).find((i) => i.id === inviteId)?.name);

  /** 要新開放的班：只能是自己的班；要確認全班都是這家公司的人；敏感評量不行。 */
  const checkOpen = (req, ids) => {
    const list = ids.map((id) => ownGroups(req).find((g) => g.id === id));
    if (list.some((g) => !g)) return { status: 404, code: 'NOT_FOUND', error: '找不到這個班級' };
    if (list.some((g) => SENSITIVE_ASSESSMENTS.has(g.assessmentId))) return bad('這個班的評量內容敏感，不能開放給窗口', 'SENSITIVE_ASSESSMENT');
    if (list.length && req.body?.sameCompany !== true) return bad('請先確認這些班的學員都屬於這家公司', 'SAME_COMPANY_REQUIRED');
    if (list.length && !isMailConfigured()) return { status: 503, code: 'CONFIG_ERROR', error: '尚未設定寄信服務，無法先告知學員，所以不能開放。' };
    return list;
  };
  /** 先寄告知信給全班（含還沒加入的人），寄完才開始算 3 天。一封都寄不出去就不開放。 */
  const notify = async (group, pm) => {
    const c = completionState(db, group);
    const to = [...c.members.map((m) => ({ key: { userId: m.id }, name: m.name, email: m.email })), ...c.invites.map((i) => ({ key: { inviteId: i.id }, name: i.name, email: i.email }))].filter((x) => normalizeEmail(x.email) !== pm.email);
    const noticeFailed = [];
    for (const x of to) if (!(await sendMail({ to: x.email, ...buildNoticeMail({ group, pmName: pm.name, name: x.name }) })).ok) noticeFailed.push(x.key);
    return to.length && noticeFailed.length === to.length ? null : { noticeFailed, sent: to.length - noticeFailed.length };
  };
  const openGroups = async (req, pm, groups) => {
    const opened = [];
    for (const group of groups) {
      const n = await notify(group, pm);
      // 寄信要時間：寄完再確認關係與班級都還成立，才記成開放。
      if (!n || pm.status === 'ended' || group.projectId !== pm.projectId || isArchived(group)) continue;
      opened.push({ groupId: group.id, openedBy: req.user.id, openedAt: new Date().toISOString(), visibleFrom: new Date(Date.now() + NOTICE_DAYS * 86400000).toISOString(), ...n });
    }
    return opened;
  };
  const save = (req, pm, opened) => {
    for (const { sent, ...o } of opened) {
      if (!db.data.clientPmGroups.some((r) => r.clientPmId === pm.id && r.groupId === o.groupId)) db.data.clientPmGroups.push({ id: `${pm.id}:${o.groupId}`, clientPmId: pm.id, ...o });
      auditLog(req, 'client_pm_open_groups', { clientPmId: pm.id, projectId: pm.projectId, groupId: o.groupId, noticeSent: sent, noticeFailed: o.noticeFailed.length });
    }
  };
  /** 逐班授權窗口管理名單；只動自己的班。沒帶 manageIds 就不變。 */
  const grant = (req, pm) => {
    const ids = idsOf(req.body?.manageIds);
    if (!ids || !featureOn('clientPmManage')) return;
    for (const { row, group } of openRowsOf(db, pm)) {
      const want = ids.includes(group.id);
      if (!owns(req, group) || want === (row.canManage === true)) continue;
      row.canManage = want;
      auditLog(req, 'client_pm_manage_grant', { clientPmId: pm.id, groupId: group.id, on: want });
    }
  };
  const idsOf = (v) => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? [...new Set(v)] : null);
  const NOTICE_FAILED = { status: 502, code: 'NOTICE_FAILED', error: '告知信寄不出去，所以沒有開放。請確認寄信服務後再試。' };
  const busy = new Set(); // 寄告知信期間，同一專案同一 Email 不能重複送出
  const sendInvite = async (req, pm) => {
    const r = await sendMail({ to: pm.email, ...buildClientInviteMail({ project: req.project, invite: pm, coachName: req.user.name }) });
    if (r.ok) pm.lastSentAt = new Date().toISOString();
    return r.ok;
  };

  router.get('/coach/projects/:id/client-pms', coachOf, (req, res) => res.json(listing(req)));
  router.post('/coach/projects/:id/client-pms', coachOf, asyncHandler(async (req, res) => {
    const email = normalizeEmail(req.body?.email).slice(0, 120); const name = String(req.body?.name ?? '').trim().slice(0, 100); const ids = idsOf(req.body?.groupIds);
    if (!name || !EMAIL.test(email)) return refuse(res, bad('請填窗口的姓名與正確的 Email'));
    if (!ids?.length) return refuse(res, bad('請至少勾選一個要開放的班級'));
    const account = db.data.users.find((u) => u.email === email);
    if (isStaffAccount(account)) return refuse(res, bad('教練與管理員帳號不能當窗口'));
    if (account?.disabled || account?.deletionScheduledFor) return refuse(res, bad('這個帳號目前不能使用'));
    const groups = checkOpen(req, ids);
    if (!Array.isArray(groups)) return refuse(res, groups);
    const key = `${req.project.id}|${email}`; const exists = () => livePms(db).some((p) => p.projectId === req.project.id && p.email === email);
    if (busy.has(key) || exists()) return res.status(409).json({ code: 'ALREADY_INVITED', error: '這位窗口已經在這個專案，請直接調整開放的班級。' });
    busy.add(key);
    try {
      const opened = await openGroups(req, { email, name, projectId: req.project.id }, groups);
      if (!opened.length) return refuse(res, NOTICE_FAILED);
      const pm = createPm(db, { projectId: req.project.id, email, name, createdBy: req.user.id });
      auditLog(req, 'client_pm_invite', { clientPmId: pm.id, projectId: pm.projectId });
      save(req, pm, opened); grant(req, pm);
      const inviteSent = await sendInvite(req, pm);
      db.persist();
      res.status(201).json({ inviteSent, notOpened: groups.length - opened.length, ...listing(req) });
    } finally { busy.delete(key); }
  }));

  const target = (req, res, next) => {
    req.pm = livePms(db).find((p) => p.id === req.params.pmId && p.projectId === req.project.id);
    return req.pm ? next() : res.status(404).json({ error: '找不到這位窗口' });
  };
  // groupIds＝自己的班裡要開放哪些；別的教練的班不受影響。
  router.patch('/coach/projects/:id/client-pms/:pmId', coachOf, target, asyncHandler(async (req, res) => {
    const ids = idsOf(req.body?.groupIds);
    if (!ids) return refuse(res, bad('班級設定不正確'));
    const mine = new Set(ownGroups(req).map((g) => g.id));
    const now = new Set(openRowsOf(db, req.pm).map((x) => x.group.id).filter((id) => mine.has(id)));
    if (ids.some((id) => !mine.has(id))) return refuse(res, { status: 404, code: 'NOT_FOUND', error: '找不到這個班級' });
    const groups = checkOpen(req, ids.filter((id) => !now.has(id)));
    if (!Array.isArray(groups)) return refuse(res, groups);
    if (busy.has(req.pm.id)) return res.status(409).json({ code: 'BUSY', error: '正在寄告知信，請稍候再試。' });
    busy.add(req.pm.id);
    try {
      const closed = [...now].filter((id) => !ids.includes(id)); // 關閉先做，立即失效
      if (closed.length) {
        db.data.clientPmGroups = db.data.clientPmGroups.filter((r) => !(r.clientPmId === req.pm.id && closed.includes(r.groupId)));
        db.persist();
        auditLog(req, 'client_pm_close_groups', { clientPmId: req.pm.id, projectId: req.project.id, groupIds: closed });
      }
      const opened = (await openGroups(req, req.pm, groups)).filter(() => req.pm.status !== 'ended');
      if (groups.length && !opened.length) return refuse(res, NOTICE_FAILED);
      save(req, req.pm, opened); grant(req, req.pm);
      db.persist();
      res.json({ notOpened: groups.length - opened.length, ...listing(req) });
    } finally { busy.delete(req.pm.id); }
  }));
  router.post('/coach/projects/:id/client-pms/:pmId/send', coachOf, target, asyncHandler(async (req, res) => {
    const { pm } = req;
    if (pm.status !== 'pending') return res.status(409).json({ code: 'ALREADY_ACTIVE', error: '這位窗口已經接受邀請。' });
    if (!isMailConfigured()) return res.status(503).json({ code: 'CONFIG_ERROR', error: '尚未設定寄信服務，請複製連結自行寄出。' });
    if (pmState(pm) === 'pending' && pm.lastSentAt && Date.now() - Date.parse(pm.lastSentAt) < 3600000) return res.status(429).json({ code: 'COOLDOWN', error: '1 小時內已寄過邀請信，請稍後再寄。' });
    renewInvite(db, pm);
    const ok = await sendInvite(req, pm);
    db.persist();
    auditLog(req, 'client_pm_invite_send', { clientPmId: pm.id, projectId: pm.projectId, sent: ok ? 1 : 0 });
    if (!ok) return res.status(502).json({ code: 'SEND_ERROR', error: '邀請信寄送失敗，請複製連結自行寄出。' });
    res.json(listing(req));
  }));
  router.delete('/coach/projects/:id/client-pms/:pmId', coachOf, target, (req, res) => {
    if (!canEnd(req, req.pm)) return res.status(409).json({ code: 'HAS_OTHER_GROUPS', error: '這位窗口還看得到其他教練的班。請先取消您自己的班，或請管理員解除。' });
    endPm(db, req.pm, 'removed');
    db.persist();
    auditLog(req, 'client_pm_remove', { clientPmId: req.pm.id, projectId: req.project.id });
    res.json(listing(req));
  });

  // 管理員：每位窗口最近 30 天的使用次數（由稽核紀錄統計）。
  router.get('/admin/client-pm-usage', on, requireAuth, requireAdmin, (_req, res) => {
    const since = Date.now() - 30 * 86400000; const byUser = new Map();
    for (const pm of livePms(db).filter((p) => p.status === 'active')) {
      const u = db.data.users.find((x) => x.id === pm.userId);
      if (!u) continue;
      const row = byUser.get(u.id) ?? { name: u.name, email: u.email, projects: [], views: 0, reminds: 0, reminded: 0, lastViewAt: null };
      row.projects.push(db.data.projects.find((p) => p.id === pm.projectId)?.name ?? '');
      byUser.set(u.id, row);
    }
    for (const e of db.data.auditLog ?? []) {
      const row = byUser.get(e.actor);
      if (!row || Date.parse(e.ts) < since) continue;
      if (e.action === 'client_pm_view') { row.views += 1; if (!row.lastViewAt || e.ts > row.lastViewAt) row.lastViewAt = e.ts; }
      if (e.action === 'client_pm_remind') { row.reminds += 1; row.reminded += e.sent ?? 0; }
    }
    res.json({ usage: [...byUser.values()] });
  });

  return router;
}
