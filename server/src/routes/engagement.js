import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { asyncHandler, auditLog } from '../lib/helpers.js';
import { featureOn } from '../lib/features.js';
import { isMailConfigured } from '../lib/mailer.js';
import { bookingConfig } from '../lib/aiMaturity.js';
import { SURVEY_TYPES, isSurveyType, openQuestionsOf, specOf } from '../lib/surveyTypes.js';
import { validateWpvSettings } from '../lib/wpv.js';
import {
  GROUP_BY, IMPROVE_DELTA, MIN_ENGAGEMENT, actionOutcomes, bankApproved, buildReport, deleteSurvey, finalizeSurvey, groupByOf, issuePaperLinks, launchBlock, launchSurvey,
  list, openForm, parseRoster, rosterChanged, rosterSummary, sendBatch, sendReminders, shuffle, statusOf, submitAnswer, surveyTypeOf, toRemind, typeOfLink, wpvSettings, psysafeSettings,
} from '../lib/engagement.js';

import { LEADER_CONFLICT, leaderBlock, leaderInRoster, leadersOf, notifyLeaders, parseLeaders, saveLeaders } from '../lib/psysafeLeaders.js';
import { validatePsysafeSettings } from '../lib/psysafe.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (v) => typeof v === 'string' && DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
const text = (v, max) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);
export const ACTION_STATUS = ['todo', 'doing', 'done'];

/** 匿名組織調查（docs/ORG_SURVEY.md）：敬業度與其他種類共用這組路由，用 surveyType 分開，各有功能開關。管理員與被指派的教練；作答端點不登入。 */
export function createEngagementRouter({ db, requireAuth, requireCoach }) {
  const router = Router();
  const message = { code: 'RATE_LIMIT', error: '請求過於頻繁，請稍後再試。' };
  // 整間公司常共用一個對外 IP，上限要放得下大家同時填。只在記憶體計數，不存。
  const answerLimiter = rateLimit({ windowMs: 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false, message });
  const typeOn = (type) => featureOn(SURVEY_TYPES[type].feature);
  const off = (res) => res.status(404).json({ error: '找不到這個功能' });
  router.use((_req, res, next) => (Object.keys(SURVEY_TYPES).some(typeOn) ? next() : off(res)));
  // 作答端點依連結所屬的種類檢查開關；連結無效就交給 openForm／submitAnswer 回一般的錯誤。
  const linkOn = (req, res, next) => { const type = typeOfLink(db, req.body?.code); return type && !typeOn(type) ? off(res) : next(); };
  /** 沒帶 surveyType＝敬業度（舊的呼叫方式）；不認得或沒開的種類一律 404。 */
  const withType = (pick) => (req, res, next) => { req.surveyType = pick(req) ?? 'engagement'; return isSurveyType(req.surveyType) && typeOn(req.surveyType) ? next() : off(res); };
  const queryType = withType((req) => req.query.surveyType); const bodyType = withType((req) => req.body?.surveyType);

  // ── 受訪者：不讀登入狀態、不寫稽核、不寫日誌 ──
  router.post('/answer/open', answerLimiter, linkOn, (req, res) => { const r = openForm(db, req.body?.code); res.set('Cache-Control', 'no-store').status(r.status).json(r.body); });
  router.post('/answer', answerLimiter, linkOn, (req, res) => { const r = submitAnswer(db, req.body); res.set('Cache-Control', 'no-store').status(r.status).json(r.body); });

  // ── 管理員與被指派的教練 ──
  router.use(requireAuth, requireCoach);
  const isAdmin = (req) => req.user.role === 'admin';
  const adminOnly = (req, res, next) => (isAdmin(req) ? next() : res.status(403).json({ error: '只有管理員可以使用' }));
  const conflict = (res, code, error) => res.status(409).json({ code, error });
  const bad = (res, error, extra = {}) => res.status(400).json({ error, ...extra });
  const coachName = (id) => db.data.users.find((u) => u.id === id)?.name ?? null;
  const surveys = () => list(db, 'engagementSurveys');
  const summary = (s) => ({ id: s.id, orgName: s.orgName, title: s.title, startDate: s.startDate, endDate: s.endDate, status: statusOf(s), groupBy: groupByOf(s), coachId: s.coachId, coachName: coachName(s.coachId), previousId: s.previousId ?? null, previousTitle: surveys().find((x) => x.id === s.previousId)?.title ?? null, bankVersion: s.bank.version, resultsPurged: Boolean(s.resultsPurged), surveyType: surveyTypeOf(s), ...(specOf(s).needsContact ? { companyContact: s.companyContact } : {}), ...(specOf(s).openOptional ? { openEnabled: Boolean(s.openEnabled) } : {}) });
  const bankInfo = (type) => { const bank = SURVEY_TYPES[type].bank(); return { ...bank, approved: bankApproved(db, bank.version, type) }; };
  const bankReady = (s) => bankApproved(db, s.previousId ? s.bank.version : specOf(s).bank().version, surveyTypeOf(s));
  const units = (s) => {
    if (s.groups && groupByOf(s) === 'level') return [{ id: 'root', name: s.orgName }, ...s.groups.levels.map(({ id, name }) => ({ id, name }))];
    if (s.groups) return Object.entries(s.groups.names).map(([id, n]) => ({ id, name: id === 'root' ? s.orgName : id.replaceAll('/', '．') }));
    return [{ id: 'root', name: s.orgName }];
  };
  const of = (key, s) => list(db, key).filter((r) => r.surveyId === s.id);
  function detail(req, s) {
    if (finalizeSurvey(db, s)) db.persist();
    const invitees = of('engagementInvitees', s).map(({ id, name, email, dept, team, level, sent }) => ({ id, name, email, dept, team, level, sent: Boolean(sent) }));
    const waiting = invitees.filter((i) => !i.sent);
    return {
      survey: { ...summary(s), invited: s.invited ?? invitees.length, answered: of('engagementTokens', s).filter((t) => t.used).length, rosterPurged: Boolean(s.launchedAt) && invitees.length === 0, bankApproved: bankReady(s), minInvited: specOf(s).minInvited, launchable: (launchBlock(s, invitees.length) ?? leaderBlock(db, s))?.error ?? null },
      bank: s.bank, units: units(s), invitees, roster: rosterSummary(db, s),
      sending: s.launchedAt ? { withEmail: waiting.filter((i) => i.email).length, withoutEmail: waiting.filter((i) => !i.email).length, toRemind: toRemind(db, s).length, mailConfigured: isMailConfigured() } : null,
      improveDelta: IMPROVE_DELTA,
      // 負責人是記名的；填答期間只說有沒有交，不給分數。
      ...(specOf(s).leaders ? { leaders: leadersOf(db, s).map((l) => ({ team: l.team, email: l.email, submitted: Boolean(l.answers), notified: Boolean(l.notified) })) } : {}),
      notes: of('engagementNotes', s).map(({ surveyId, ...n }) => n), actions: actionOutcomes(db, s, of('engagementActions', s).map(({ surveyId, ...a }) => a)), isAdmin: isAdmin(req),
    };
  }

  router.get('/', queryType, (req, res) => {
    let changed = false;
    for (const s of surveys()) if (finalizeSurvey(db, s)) changed = true;
    if (changed) db.persist();
    const mine = surveys().filter((s) => surveyTypeOf(s) === req.surveyType && (isAdmin(req) || s.coachId === req.user.id));
    res.json({
      surveys: mine.map(summary).reverse(), isAdmin: isAdmin(req), surveyType: req.surveyType, bank: bankInfo(req.surveyType),
      ...(isAdmin(req) ? { coaches: db.data.users.filter((u) => ['coach', 'admin'].includes(u.role) && !u.disabled).map(({ id, name }) => ({ id, name })) } : {}),
    });
  });
  router.post('/bank/approve', adminOnly, bodyType, (req, res) => {
    const type = req.surveyType; const { version } = SURVEY_TYPES[type].bank();
    if (req.body?.version !== version) return conflict(res, 'BANK_CHANGED', '題庫已經更新，請重新整理後再核可。');
    if (!bankApproved(db, version, type)) {
      const legacy = type === 'engagement'; // 敬業度的核可紀錄維持原本的樣子
      list(db, 'engagementBankApprovals').push({ id: legacy ? version : `${type}:${version}`, ...(legacy ? {} : { surveyType: type }), version, approvedAt: new Date().toISOString() });
      auditLog(req, 'approve_engagement_bank', { version, ...(legacy ? {} : { surveyType: type }) }); db.persist();
    }
    return res.json({ bank: bankInfo(type) });
  });
  // 各種類的切點（暫定值，管理員可以調整；docs/WPV_SURVEY.md、docs/PSYSAFE_SURVEY.md）。
  for (const [type, read, validate] of [['wpv', wpvSettings, validateWpvSettings], ['psysafe', psysafeSettings, validatePsysafeSettings]]) {
    router.use(`/settings/${type}`, adminOnly, (_req, res, next) => (typeOn(type) ? next() : off(res)));
    router.get(`/settings/${type}`, (_req, res) => res.json({ settings: read(db) }));
    router.put(`/settings/${type}`, (req, res) => {
      const v = validate(req.body?.settings);
      if (!v.ok) return bad(res, v.errors.join(' '));
      db.data.orgSurveyConfig = list(db, 'orgSurveyConfig').filter((c) => c.id !== type).concat({ id: type, settings: v.settings, updatedAt: new Date().toISOString() });
      auditLog(req, `update_${type}_settings`, v.settings); db.persist();
      return res.json({ settings: v.settings });
    });
  }

  const coachOk = (id) => id == null || db.data.users.some((u) => u.id === id && ['coach', 'admin'].includes(u.role) && !u.disabled);
  // 教練也能自己建立（2026-12-24 決策）：一律由本人負責，不能指派別人，複測只能接自己負責的場次。
  const TEAM_ONLY = '這種調查固定分團隊，不能分層級。';
  const CONTACT_ERROR = '請填公司申訴窗口（200 字內），填答頁會顯示給每一位同仁。';
  router.post('/', bodyType, (req, res) => {
    const b = isAdmin(req) ? req.body ?? {} : { ...req.body, coachId: req.user.id };
    const prev = b.previousId ? surveys().find((s) => s.id === b.previousId && surveyTypeOf(s) === req.surveyType && (isAdmin(req) || s.coachId === req.user.id)) : null;
    const orgName = text(b.orgName, 60) ?? prev?.orgName; const title = text(b.title, 60);
    if (!orgName || !title) return bad(res, '請填組織名稱與場次名稱（各 60 字內）。');
    if (!isDate(b.startDate) || !isDate(b.endDate) || b.endDate < b.startDate) return bad(res, '請填正確的起訖日。');
    if (!coachOk(b.coachId || null)) return bad(res, '找不到這位教練。');
    if (b.groupBy !== undefined && !GROUP_BY.includes(b.groupBy)) return bad(res, '請選擇分單位或分層級。');
    if (SURVEY_TYPES[req.surveyType].teamOnly && b.groupBy === 'level') return bad(res, TEAM_ONLY);
    if (b.previousId && !prev?.launchedAt) return bad(res, '找不到要比較的上一場。');
    const spec = SURVEY_TYPES[req.surveyType]; const companyContact = text(b.companyContact, 200);
    if (spec.needsContact && !companyContact) return bad(res, CONTACT_ERROR);
    const now = new Date().toISOString();
    const s = { id: randomUUID(), orgName, title, startDate: b.startDate, endDate: b.endDate, coachId: b.coachId || null, previousId: prev?.id ?? null, groupBy: prev ? groupByOf(prev) : b.groupBy ?? 'unit', bank: structuredClone(prev?.bank ?? spec.bank()), createdAt: now, updatedAt: now, ...(req.surveyType === 'engagement' ? {} : { surveyType: req.surveyType }), ...(spec.needsContact ? { companyContact } : {}), ...(spec.openOptional ? { openEnabled: b.openEnabled === true } : {}) };
    surveys().push(s);
    auditLog(req, 'create_engagement_survey', { surveyId: s.id }); db.persist();
    return res.status(201).json({ survey: summary(s) });
  });

  // 沒有權限與不存在回同一種答案。
  router.param('id', (req, res, next, id) => {
    const s = surveys().find((x) => x.id === id);
    if (!s || !typeOn(surveyTypeOf(s)) || !(isAdmin(req) || s.coachId === req.user.id)) return res.status(404).json({ error: '找不到這份調查' });
    req.survey = s;
    return next();
  });
  router.get('/:id', (req, res) => res.json(detail(req, req.survey)));
  router.patch('/:id', (req, res) => {
    const s = req.survey; const b = req.body ?? {};
    if (b.coachId !== undefined && !isAdmin(req)) return res.status(403).json({ error: '只有管理員可以指派教練' });
    if (b.coachId !== undefined && !coachOk(b.coachId || null)) return bad(res, '找不到這位教練。');
    if (b.coachId) { const block = leaderBlock(db, { ...s, coachId: b.coachId }); if (block?.code === 'LEADER_IS_COACH') return conflict(res, block.code, block.error); }
    const status = statusOf(s);
    if (b.groupBy !== undefined && !GROUP_BY.includes(b.groupBy)) return bad(res, '請選擇分單位或分層級。');
    if (specOf(s).teamOnly && b.groupBy === 'level') return bad(res, TEAM_ONLY);
    if (b.groupBy !== undefined && b.groupBy !== groupByOf(s) && (s.launchedAt || s.previousId)) return conflict(res, 'GROUP_BY_LOCKED', s.previousId ? '複測要和上一場用同一種分法。' : '發出後不能改成另一種分法。');
    const contact = specOf(s).needsContact && b.companyContact !== undefined ? text(b.companyContact, 200) : undefined;
    if (contact === null) return bad(res, CONTACT_ERROR);
    const openChanged = specOf(s).openOptional && b.openEnabled !== undefined && (b.openEnabled === true) !== Boolean(s.openEnabled);
    if (openChanged && s.launchedAt) return conflict(res, 'LAUNCHED', '發出後不能改開放題。');
    const next = { orgName: s.orgName, title: s.title, startDate: s.startDate, endDate: s.endDate };
    for (const k of Object.keys(next)) if (b[k] !== undefined) next[k] = b[k];
    const datesChanged = next.startDate !== s.startDate || next.endDate !== s.endDate;
    if (datesChanged && status === 'closed') return conflict(res, 'CLOSED', '已經截止的調查不能改日期。');
    if (next.startDate !== s.startDate && s.launchedAt) return conflict(res, 'LAUNCHED', '發出後不能改開始日。');
    if (!text(next.orgName, 60) || !text(next.title, 60) || !isDate(next.startDate) || !isDate(next.endDate) || next.endDate < next.startDate) return bad(res, '名稱或日期不正確。');
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    if (datesChanged && s.launchedAt && next.endDate < today) return bad(res, '截止日不能早於今天。要提前結束，請按「提前截止」。');
    Object.assign(s, { ...next, orgName: next.orgName.trim(), title: next.title.trim(), updatedAt: new Date().toISOString() });
    if (b.groupBy !== undefined) s.groupBy = b.groupBy;
    if (contact) s.companyContact = contact;
    if (openChanged) { s.openEnabled = b.openEnabled === true; delete s.submittedAt; } // 多問一題要重新送審
    if (b.coachId !== undefined) s.coachId = b.coachId || null;
    auditLog(req, 'update_engagement_survey', { surveyId: s.id }); db.persist();
    return res.json(detail(req, s));
  });
  router.delete('/:id', adminOnly, (req, res) => { deleteSurvey(db, req.survey); auditLog(req, 'delete_engagement_survey', { surveyId: req.survey.id }); db.persist(); res.json({ ok: true }); });

  // ── 名單 ──
  router.put('/:id/roster', (req, res) => {
    const s = req.survey;
    if (s.launchedAt) return conflict(res, 'LAUNCHED', '邀請已經發出，不能再改名單。');
    const rows = req.body?.rows;
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > 2000) return bad(res, '名單要有 1 到 2000 人。');
    const parsed = parseRoster(rows, { teamOnly: specOf(s).teamOnly });
    if (parsed.errors.length) return bad(res, `有 ${parsed.errors.length} 列需要修正。`, { errors: parsed.errors.slice(0, 50) });
    if (leaderInRoster(leadersOf(db, s), parsed.rows)) return res.status(409).json(LEADER_CONFLICT);
    db.data.engagementInvitees = list(db, 'engagementInvitees').filter((i) => i.surveyId !== s.id).concat(parsed.rows.map((r) => ({ id: randomUUID(), surveyId: s.id, ...r })));
    rosterChanged(s);
    auditLog(req, 'update_engagement_roster', { surveyId: s.id, count: parsed.rows.length }); db.persist();
    return res.json(detail(req, s));
  });
  // 團隊負責人（只有心理安全感盤點）：發出前整批設定；改了等於名單變動，要重新送審。
  const hasLeaders = (req, res, next) => (specOf(req.survey).leaders ? next() : off(res));
  router.put('/:id/leaders', hasLeaders, (req, res) => {
    const s = req.survey;
    if (s.launchedAt) return conflict(res, 'LAUNCHED', '邀請已經發出，不能再改團隊負責人。');
    const v = parseLeaders(db, s, req.body?.rows);
    if (!v.rows) return res.status(v.status).json(v.body);
    saveLeaders(db, s, v.rows); rosterChanged(s);
    auditLog(req, 'update_psysafe_leaders', { surveyId: s.id, count: v.rows.length }); db.persist();
    return res.json(detail(req, s));
  });
  const withInvitee = (req, res, next) => { req.invitee = of('engagementInvitees', req.survey).find((i) => i.id === req.params.inviteeId); return req.invitee ? next() : res.status(404).json({ error: '找不到這位受邀者' }); };
  router.get('/:id/invitees/:inviteeId/export', withInvitee, (req, res) => {
    const { name, email, dept, team, level, sent } = req.invitee;
    auditLog(req, 'export_engagement_invitee', { surveyId: req.survey.id });
    res.json({ invitee: { survey: req.survey.title, organization: req.survey.orgName, name, email, dept, team, level, invited: Boolean(sent) }, notice: '作答不記名，系統沒有記錄這個人是否填答或填了什麼。' });
  });
  router.delete('/:id/invitees/:inviteeId', withInvitee, (req, res) => {
    const s = req.survey;
    // 核准後、寄出前刪人等於改名單（可以把真人刪到只剩一位）：只有管理員能做。
    if (s.launchedAt && statusOf(s) !== 'closed' && !req.invitee.sent && !isAdmin(req)) return res.status(403).json({ code: 'NOT_SENT', error: '名單核准後，還沒寄出的人只能由管理員刪除。' });
    db.data.engagementInvitees = db.data.engagementInvitees.filter((i) => i !== req.invitee); rosterChanged(s);
    auditLog(req, 'delete_engagement_invitee', { surveyId: req.survey.id }); db.persist();
    res.json(detail(req, req.survey));
  });

  // ── 發出與截止 ──
  // 教練按「鎖定」只是送審；管理員看過人數與網域分布、帶著看到的名單版次才算核准並開放發送。
  router.post('/:id/launch', (req, res) => {
    const s = req.survey;
    if (s.launchedAt) return conflict(res, 'LAUNCHED', '邀請已經發出過。');
    if (s.submittedAt && !isAdmin(req)) return conflict(res, 'PENDING', '名單已經送出，等管理員核准。');
    if (!bankReady(s)) return conflict(res, 'BANK_NOT_APPROVED', '題庫還是草稿，管理員核可後才能發出。');
    const block = launchBlock(s, of('engagementInvitees', s).length) ?? leaderBlock(db, s);
    if (block) return conflict(res, block.code, block.error);
    if (Date.parse(`${s.endDate}T23:59:59+08:00`) <= Date.now()) return conflict(res, 'ENDED', '截止日已經過了，請先改日期。');
    const roster = rosterSummary(db, s);
    if (!isAdmin(req)) {
      s.submittedAt = new Date().toISOString(); s.updatedAt = s.submittedAt;
      auditLog(req, 'submit_engagement_roster', { surveyId: s.id, count: roster.total }); db.persist();
      return res.json(detail(req, s));
    }
    if (req.body?.rosterRev !== roster.rev) return conflict(res, 'ROSTER_CHANGED', '名單已經變動，請重新整理，看過最新名單再核准。');
    launchSurvey(db, s);
    auditLog(req, 'launch_engagement_survey', { surveyId: s.id, count: s.invited, withoutEmail: roster.withoutEmail, domains: roster.domains.length }); db.persist();
    return res.json(detail(req, s));
  });
  // 退回修改（管理員），或教練自己收回。
  router.post('/:id/return', (req, res) => {
    const s = req.survey;
    if (statusOf(s) !== 'pending') return conflict(res, 'NOT_PENDING', '這份名單目前不在等待核准。');
    delete s.submittedAt; s.updatedAt = new Date().toISOString();
    auditLog(req, 'return_engagement_roster', { surveyId: s.id }); db.persist();
    return res.json(detail(req, s));
  });
  const running = (req, res, next) => (['open', 'scheduled'].includes(statusOf(req.survey)) ? next() : conflict(res, 'NOT_RUNNING', '調查還沒發出或已經截止。'));
  router.post('/:id/send', running, asyncHandler(async (req, res) => {
    if (!isMailConfigured()) return res.status(503).json({ code: 'MAIL_NOT_CONFIGURED', error: '寄信功能尚未設定。' });
    const r = await sendBatch(db, req.survey);
    if (r.busy) return conflict(res, 'BUSY', '正在寄送中，請稍候。');
    auditLog(req, 'send_engagement_invites', { surveyId: req.survey.id, sent: r.sent, failed: r.failed });
    return res.json({ ...r, detail: detail(req, req.survey) });
  }));
  router.post('/:id/leaders/notify', hasLeaders, running, asyncHandler(async (req, res) => {
    if (!isMailConfigured()) return res.status(503).json({ code: 'MAIL_NOT_CONFIGURED', error: '寄信功能尚未設定。' });
    const r = await notifyLeaders(db, req.survey);
    auditLog(req, 'notify_psysafe_leaders', { surveyId: req.survey.id, sent: r.sent, failed: r.failed });
    return res.json({ ...r, detail: detail(req, req.survey) });
  }));
  // 對全體再寄一次不含連結的提醒（D-21）；不查、也不顯示誰還沒填。
  router.post('/:id/remind', asyncHandler(async (req, res) => {
    if (statusOf(req.survey) !== 'open') return conflict(res, 'NOT_OPEN', '填答期間才能寄提醒。');
    if (toRemind(db, req.survey).length === 0) return conflict(res, 'NONE_LEFT', '沒有可以提醒的人，提醒每人只寄一次。');
    if (!isMailConfigured()) return res.status(503).json({ code: 'MAIL_NOT_CONFIGURED', error: '寄信功能尚未設定。' });
    const r = await sendReminders(db, req.survey);
    if (r.busy) return conflict(res, 'BUSY', '正在寄送中，請稍候。');
    auditLog(req, 'send_engagement_reminder', { surveyId: req.survey.id, sent: r.sent, failed: r.failed });
    return res.json({ ...r, detail: detail(req, req.survey) });
  }));
  router.post('/:id/paper-links', running, (req, res) => {
    const links = issuePaperLinks(db, req.survey);
    if (!links.length) return conflict(res, 'NO_LINKS', '沒有需要產生連結的人，連結只能產生一次。');
    auditLog(req, 'issue_engagement_links', { surveyId: req.survey.id, count: links.length }); db.persist();
    return res.set('Cache-Control', 'no-store').json({ links });
  });
  router.post('/:id/close', running, (req, res) => {
    req.survey.closedAt = new Date().toISOString(); finalizeSurvey(db, req.survey);
    auditLog(req, 'close_engagement_survey', { surveyId: req.survey.id }); db.persist();
    res.json(detail(req, req.survey));
  });

  // ── 結果 ──
  const closed = (req, res, next) => {
    const s = req.survey;
    if (s.resultsPurged) return res.status(410).json({ code: 'EXPIRED', error: '結果已超過 1 年的保存期限，已經刪除。' });
    if (statusOf(s) !== 'closed') return conflict(res, 'NOT_CLOSED', '截止後才能看結果。');
    if (finalizeSurvey(db, s)) db.persist();
    return next();
  };
  router.get('/:id/report', closed, (req, res) => {
    const report = buildReport(db, req.survey);
    const { bookingUrl } = report.overall?.id === 'priority' ? bookingConfig() : {};
    res.json({ report: { ...report, ...(bookingUrl ? { bookingUrl } : {}) } });
  });
  // 文字題原文：管理員與負責的教練（2026-12-24 決策）；主管角色不行。
  router.get('/:id/comments', closed, (req, res) => {
    const all = of('engagementComments', req.survey);
    auditLog(req, 'view_engagement_comments', { surveyId: req.survey.id });
    res.json({ questions: openQuestionsOf(req.survey).map((q) => { const texts = all.filter((c) => c.questionId === q.id).map((c) => c.text); return texts.length < MIN_ENGAGEMENT ? { ...q, hidden: true } : { ...q, texts: shuffle(texts) }; }) });
  });

  // ── S6b：焦點團體與行動方案 ──
  const unitOk = (s, id) => units(s).some((u) => u.id === id);
  const parseNote = (s, b) => {
    const out = { unitId: b.unitId, date: b.date, text: text(b.text, 4000) };
    if (!unitOk(s, out.unitId)) return '請選擇單位。';
    if (!isDate(out.date)) return '請填日期。';
    return out.text ? out : '請填摘要（4000 字內）。';
  };
  const parseAction = (s, b) => {
    const out = { unitId: b.unitId, target: b.target, action: text(b.action, 500), ownerRole: text(b.ownerRole, 40), dueDate: b.dueDate, status: b.status ?? 'todo' };
    if (!unitOk(s, out.unitId)) return '請選擇單位。';
    if (![...s.bank.axes, ...s.bank.items].some((x) => x.id === out.target)) return '請選擇對應的題目或面向。';
    if (!out.action || !out.ownerRole) return '請填行動（500 字內）與負責角色（40 字內）。';
    if (!isDate(out.dueDate)) return '請填期限。';
    return ACTION_STATUS.includes(out.status) ? out : '狀態不正確。';
  };
  for (const [path, key, parse] of [['notes', 'engagementNotes', parseNote], ['actions', 'engagementActions', parseAction]]) {
    const find = (req) => of(key, req.survey).find((r) => r.id === req.params.rowId);
    const done = (req, res, action, status = 200) => { auditLog(req, action, { surveyId: req.survey.id }); db.persist(); return res.status(status).json(detail(req, req.survey)); };
    router.post(`/:id/${path}`, (req, res) => {
      if (!req.survey.launchedAt) return conflict(res, 'NOT_LAUNCHED', '發出邀請後才能記錄。');
      if (of(key, req.survey).length >= 200) return conflict(res, 'LIMIT', '最多 200 筆。');
      const v = parse(req.survey, req.body ?? {});
      if (typeof v === 'string') return bad(res, v);
      list(db, key).push({ id: randomUUID(), surveyId: req.survey.id, ...v });
      return done(req, res, `create_engagement_${path}`, 201);
    });
    router.patch(`/:id/${path}/:rowId`, (req, res) => {
      const row = find(req);
      if (!row) return res.status(404).json({ error: '找不到這筆紀錄' });
      const v = parse(req.survey, { ...row, ...(req.body ?? {}) });
      if (typeof v === 'string') return bad(res, v);
      Object.assign(row, v);
      return done(req, res, `update_engagement_${path}`);
    });
    router.delete(`/:id/${path}/:rowId`, (req, res) => {
      const row = find(req);
      if (!row) return res.status(404).json({ error: '找不到這筆紀錄' });
      db.data[key] = db.data[key].filter((r) => r !== row);
      return done(req, res, `delete_engagement_${path}`);
    });
  }
  return router;
}
