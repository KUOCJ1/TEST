import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { auditLog } from '../lib/helpers.js';
import { POLICY_VERSION } from '../lib/policy.js';
import { bookingConfig } from '../lib/aiMaturity.js';
import { checkMeetingNotes, checkNextFocus, MEETINGS_PER_RESPONSE_MAX } from '../lib/meetingNotes.js';
import { companyComparison } from '../lib/aiIndividual.js';
import { pruneFunnelStates } from '../lib/funnel.js';
import { profileDeferred, isProfileComplete } from '../lib/profile.js';
import {
  defaultSettings, validateSettings, publicConfig, sanitizeDraft, missingFields, scoreResponse,
  respondentReport, prepSheet, listRow, adminGuide, VERSIONS,
} from '../lib/companyMaturity.js';

// 企業 AI 成熟度評測（company_ai_maturity）。自成一組集合，不走通用的 assessments／submissions：
//   companyMaturityConfig    一筆設定（等級切點、燈號門檻、預算換算、一致性門檻、追問規則），管理員在後台調整
//   companyMaturityResponses 每次作答一筆（草稿或已送出），逐題原始分數完整保存，可重新計分
// 權限：受測者只拿得到自己的「受測者版報告」；預備單、一致性旗標、承受度燈號、N5 全文只有管理員的端點給。
// 試用帳號可以作答（客群是剛註冊的中小企業主管）。答案不經過 AI 小幫手或任何第三方服務。

export function getSettings(db) {
  const rec = (db.data.companyMaturityConfig ?? []).find((c) => c.id === 'settings');
  if (rec) {
    const v = validateSettings(rec.settings);
    if (v.ok) return v.settings;
    console.error('[company-maturity] 資料庫裡的設定不合法，改用預設值：', v.errors.join('；'));
  }
  return defaultSettings();
}

const mine = (db, userId) => (db.data.companyMaturityResponses ?? []).filter((r) => r.userId === userId);
const userOf = (db, id) => (db.data.users ?? []).find((u) => u.id === id) ?? null;

export function createCompanyMaturityRouter({ db, requireAuth }) {
  const router = Router();
  const guard = (req, res, next) => {
    if (!getSettings(db).enabled) return res.status(404).json({ code: 'DISABLED', error: '這份評測目前沒有開放' });
    return next();
  };

  router.get('/company-maturity/config', requireAuth, (_req, res) => {
    res.json(publicConfig(getSettings(db)));
  });

  router.get('/company-maturity/me', requireAuth, guard, (req, res) => {
    const user = userOf(db, req.user.id);
    const rows = mine(db, req.user.id);
    const drafts = Object.fromEntries(VERSIONS.map((v) => {
      const d = rows.filter((r) => r.status === 'draft' && r.version === v).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      return [v, d ? { version: d.version, g1: d.g1, p1: d.p1, p2: d.p2, answers: d.answers, n: d.n, sx: d.sx, updatedAt: d.updatedAt } : null];
    }));
    const submissions = rows.filter((r) => r.status === 'submitted').sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
      .map((r) => ({ id: r.id, version: r.version, submittedAt: r.submittedAt, total: r.scoreAtSubmit?.total ?? null, level: r.scoreAtSubmit?.level ?? null }));
    res.json({ drafts, submissions, noticeAccepted: user?.companyMaturityNotice?.version === POLICY_VERSION });
  });

  // 首次進入時的資料使用說明：記下看過的政策版本與時間。
  router.post('/company-maturity/notice', requireAuth, guard, (req, res) => {
    const user = userOf(db, req.user.id);
    if (!user) return res.status(404).json({ error: '找不到帳號' });
    user.companyMaturityNotice = { version: POLICY_VERSION, at: new Date().toISOString() };
    db.persist();
    res.json({ ok: true });
  });

  // 自動儲存：同一人同一版本只有一份草稿。
  router.put('/company-maturity/draft', requireAuth, guard, (req, res) => {
    const out = sanitizeDraft(req.body);
    if (!out.ok) return res.status(400).json({ code: 'INVALID', error: out.error });
    const { draft } = out;
    const now = new Date().toISOString();
    const list = (db.data.companyMaturityResponses ??= []);
    let rec = list.find((r) => r.userId === req.user.id && r.status === 'draft' && r.version === draft.version);
    if (!rec) {
      rec = { id: randomUUID(), userId: req.user.id, status: 'draft', startedAt: now };
      list.push(rec);
    }
    Object.assign(rec, { version: draft.version, g1: draft.g1, p1: draft.p1, p2: draft.p2, answers: draft.answers, n: draft.n, sx: draft.sx, updatedAt: now });
    db.persist();
    res.json({ ok: true, updatedAt: now });
  });

  router.post('/company-maturity/submit', requireAuth, guard, (req, res) => {
    const version = req.body?.version;
    if (!VERSIONS.includes(version)) return res.status(400).json({ code: 'INVALID', error: '版本不正確' });
    const rec = (db.data.companyMaturityResponses ?? []).find((r) => r.userId === req.user.id && r.status === 'draft' && r.version === version);
    if (!rec) return res.status(404).json({ code: 'NO_DRAFT', error: '找不到作答進度，請重新開始' });
    const miss = missingFields(rec);
    if (miss.length) return res.status(400).json({ code: 'INCOMPLETE', error: `還有沒填的：${miss.join('、')}`, missing: miss });
    const settings = getSettings(db);
    const user = userOf(db, req.user.id);
    // 專用入口（/company-check）進來的人，公司與職稱延到送出前才補：面談預備單要有公司名稱與職稱，沒補不能送出。
    if (profileDeferred(user) && !isProfileComplete(user)) {
      return res.status(428).json({ code: 'PROFILE_REQUIRED', error: '請先補上公司／組織與職稱，才能產生報告。' });
    }
    const score = scoreResponse(rec, settings);
    if (user?.isTest === true) rec.isTest = true; // 測試資料隔離：跟著帳號
    rec.status = 'submitted';
    rec.submittedAt = new Date().toISOString();
    rec.policyVersion = POLICY_VERSION;
    rec.profileSnapshot = { name: user?.name ?? null, company: user?.profile?.company ?? '', title: user?.profile?.title ?? '' };
    rec.scoreAtSubmit = { total: score.total, level: score.level.label, at: rec.submittedAt };
    db.persist();
    res.status(201).json({ report: respondentReport(rec, settings, bookingConfig()) });
  });

  router.get('/company-maturity/results/:id', requireAuth, guard, (req, res) => {
    // 只能看自己的；別人的 id 一律回 404，不透露存在與否。
    const rec = mine(db, req.user.id).find((r) => r.id === req.params.id && r.status === 'submitted');
    if (!rec) return res.status(404).json({ error: '找不到這份結果' });
    res.json({ report: respondentReport(rec, getSettings(db), bookingConfig()) });
  });

  return router;
}

export function createCompanyMaturityAdminRouter({ db, requireAuth, requireAdmin }) {
  const router = Router();
  router.use('/company-maturity', requireAuth, requireAdmin);
  const submitted = () => (db.data.companyMaturityResponses ?? []).filter((r) => r.status === 'submitted');
  const audit = (req, action, extra) => auditLog(req, action, extra);

  // 預設不含測試資料；?includeTest=1 才一起列出（每列帶 isTest，前端可標示）。
  const visibleTo = (req) => (r) => req.query.includeTest === '1' || r.isTest !== true;

  router.get('/company-maturity/responses', (req, res) => {
    const settings = getSettings(db);
    const rows = submitted().filter(visibleTo(req)).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)).map((r) => listRow(r, userOf(db, r.userId), settings));
    res.json({ responses: rows });
  });

  // 顧問聯繫名單：只有勾了 N6 的人。
  router.get('/company-maturity/contacts', (req, res) => {
    const settings = getSettings(db);
    const rows = submitted().filter(visibleTo(req)).filter((r) => r.n?.n6 === true).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)).map((r) => listRow(r, userOf(db, r.userId), settings));
    res.json({ contacts: rows });
  });

  router.get('/company-maturity/responses/:id', (req, res) => {
    const rec = submitted().find((r) => r.id === req.params.id);
    if (!rec) return res.status(404).json({ error: '找不到這份作答' });
    audit(req, 'companyMaturity.viewSheet', { responseId: rec.id });
    res.json({ sheet: prepSheet(rec, userOf(db, rec.userId), getSettings(db)) });
  });

  // 指派到客戶專案（選填）：公司與員工對照報告用。既有資料沒有 projectId，不轉換。
  const projects = () => db.data.projects ?? [];
  router.put('/company-maturity/responses/:id/project', (req, res) => {
    const rec = submitted().find((r) => r.id === req.params.id); const { projectId } = req.body ?? {};
    if (!rec) return res.status(404).json({ error: '找不到這份作答' });
    if (projectId !== null && !projects().some((p) => p.id === projectId)) return res.status(400).json({ error: '找不到這個專案' });
    if (projectId) rec.projectId = projectId; else delete rec.projectId;
    db.persist(); audit(req, 'companyMaturity.assignProject', { responseId: rec.id, projectId });
    res.json({ projectId: rec.projectId ?? null });
  });
  // 公司與員工對照：不帶旗標、燈號、追問、預備單（lib/aiIndividual.js 的 companyComparison）。
  router.get('/company-maturity/projects/:projectId/comparison', (req, res) => {
    const project = projects().find((p) => p.id === req.params.projectId);
    if (!project) return res.status(404).json({ error: '找不到這個專案' });
    audit(req, 'companyMaturity.viewComparison', { projectId: project.id });
    res.json({ comparison: companyComparison(db, project, getSettings(db), { includeTest: req.query.includeTest === '1' }) });
  });

  router.delete('/company-maturity/responses/:id', (req, res) => {
    const list = db.data.companyMaturityResponses ?? [];
    const i = list.findIndex((r) => r.id === req.params.id);
    if (i < 0) return res.status(404).json({ error: '找不到這份作答' });
    list.splice(i, 1);
    // 掛在這份作答底下的面談紀錄一起刪（紀錄沒有作答就沒有意義，也不能留下孤兒資料）。
    const before = (db.data.companyMeetingNotes ?? []).length;
    db.data.companyMeetingNotes = (db.data.companyMeetingNotes ?? []).filter((n) => n.responseId !== req.params.id);
    const meetingsRemoved = before - db.data.companyMeetingNotes.length;
    pruneFunnelStates(db);
    db.persist();
    audit(req, 'companyMaturity.delete', { responseId: req.params.id, meetingsRemoved });
    res.json({ ok: true });
  });

  // ── 面談紀錄（C3-3）：顧問面談後留下的紀錄，掛在企業作答底下。只有管理員（本 router 整個要求 requireAdmin）；
  // 受測者、教練都拿不到，也不在「下載我的資料」裡。欄位規則與教練會談筆記共用（lib/meetingNotes.js）。
  const notes = () => (db.data.companyMeetingNotes ??= []);
  const meetingView = (n) => ({ id: n.id, responseId: n.responseId, meetingDate: n.meetingDate, notes: n.notes ?? '', nextFocus: n.nextFocus ?? '', createdAt: n.createdAt, updatedAt: n.updatedAt ?? null });
  const isDate = (v) => typeof v === 'string' && !Number.isNaN(new Date(v).getTime());

  router.get('/company-maturity/responses/:id/meetings', (req, res) => {
    if (!submitted().some((r) => r.id === req.params.id)) return res.status(404).json({ error: '找不到這份作答' });
    const list = notes().filter((n) => n.responseId === req.params.id).sort((a, b) => b.meetingDate.localeCompare(a.meetingDate) || b.createdAt.localeCompare(a.createdAt));
    res.json({ meetings: list.map(meetingView) });
  });

  router.post('/company-maturity/responses/:id/meetings', (req, res) => {
    if (!submitted().some((r) => r.id === req.params.id)) return res.status(404).json({ error: '找不到這份作答' });
    if (!isDate(req.body?.meetingDate)) return res.status(400).json({ error: '請填寫面談日期' });
    const n = checkMeetingNotes(req.body?.notes ?? '');
    if (!n.ok) return res.status(400).json({ error: n.error });
    const f = checkNextFocus(req.body?.nextFocus ?? '');
    if (!f.ok) return res.status(400).json({ error: f.error });
    if (!n.value && !f.value) return res.status(400).json({ error: '面談筆記與下次焦點至少要填一項' });
    if (notes().filter((x) => x.responseId === req.params.id).length >= MEETINGS_PER_RESPONSE_MAX) return res.status(409).json({ error: `同一份作答最多 ${MEETINGS_PER_RESPONSE_MAX} 筆面談紀錄` });
    const rec = { id: randomUUID(), responseId: req.params.id, authorId: req.user.id, meetingDate: new Date(req.body.meetingDate).toISOString(), notes: n.value, nextFocus: f.value, createdAt: new Date().toISOString() };
    notes().push(rec);
    db.persist();
    audit(req, 'companyMaturity.meetingCreate', { responseId: rec.responseId, meetingId: rec.id });
    res.status(201).json({ meeting: meetingView(rec) });
  });

  router.patch('/company-maturity/meetings/:mid', (req, res) => {
    const rec = notes().find((x) => x.id === req.params.mid);
    if (!rec) return res.status(404).json({ error: '找不到這筆面談紀錄' });
    const { meetingDate, notes: nextNotes, nextFocus } = req.body ?? {};
    let date; let nn; let nf;
    if (meetingDate !== undefined) { if (!isDate(meetingDate)) return res.status(400).json({ error: '面談日期格式不正確' }); date = new Date(meetingDate).toISOString(); }
    if (nextNotes !== undefined) { const c = checkMeetingNotes(nextNotes); if (!c.ok) return res.status(400).json({ error: c.error }); nn = c.value; }
    if (nextFocus !== undefined) { const c = checkNextFocus(nextFocus); if (!c.ok) return res.status(400).json({ error: c.error }); nf = c.value; }
    const finalNotes = nn ?? rec.notes ?? '';
    const finalFocus = nf ?? rec.nextFocus ?? '';
    if (!finalNotes && !finalFocus) return res.status(400).json({ error: '面談筆記與下次焦點至少要填一項（不要的話請刪除這筆紀錄）' });
    const changed = [];
    if (date !== undefined && date !== rec.meetingDate) { rec.meetingDate = date; changed.push('meetingDate'); }
    if (nn !== undefined && nn !== (rec.notes ?? '')) { rec.notes = nn; changed.push('notes'); }
    if (nf !== undefined && nf !== (rec.nextFocus ?? '')) { rec.nextFocus = nf; changed.push('nextFocus'); }
    if (changed.length) {
      rec.updatedAt = new Date().toISOString();
      db.persist();
      audit(req, 'companyMaturity.meetingUpdate', { responseId: rec.responseId, meetingId: rec.id, fields: changed });
    }
    res.json({ meeting: meetingView(rec) });
  });

  router.delete('/company-maturity/meetings/:mid', (req, res) => {
    const rec = notes().find((x) => x.id === req.params.mid);
    if (!rec) return res.status(404).json({ error: '找不到這筆面談紀錄' });
    db.data.companyMeetingNotes = notes().filter((x) => x.id !== rec.id);
    db.persist();
    audit(req, 'companyMaturity.meetingDelete', { responseId: rec.responseId, meetingId: rec.id });
    res.json({ ok: true });
  });

  router.get('/company-maturity/config', (_req, res) => {
    res.json({ settings: getSettings(db), defaults: defaultSettings(), adminGuide: adminGuide() });
  });

  router.put('/company-maturity/config', (req, res) => {
    const v = validateSettings(req.body?.settings);
    if (!v.ok) return res.status(400).json({ code: 'INVALID', error: '設定沒有通過檢查，未儲存', errors: v.errors });
    const list = (db.data.companyMaturityConfig ??= []);
    const rec = list.find((c) => c.id === 'settings');
    const now = new Date().toISOString();
    if (rec) Object.assign(rec, { settings: v.settings, updatedAt: now, updatedBy: req.user.id });
    else list.push({ id: 'settings', settings: v.settings, updatedAt: now, updatedBy: req.user.id });
    db.persist();
    audit(req, 'companyMaturity.config', {});
    res.json({ settings: v.settings });
  });

  router.post('/company-maturity/config/reset', (req, res) => {
    db.data.companyMaturityConfig = (db.data.companyMaturityConfig ?? []).filter((c) => c.id !== 'settings');
    db.persist();
    audit(req, 'companyMaturity.configReset', {});
    res.json({ settings: defaultSettings() });
  });

  return router;
}
