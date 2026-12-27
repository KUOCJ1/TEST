import { isRetiredAssessment } from '../lib/retired.js';
import { possibleDuplicates } from '../lib/testData.js';
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { publicUser } from '../auth.js';
import {
  asyncHandler, normalizeSubmission, auditLog, hashToken, revokeUserTokens, validateResultShape, getGroupPhase,
} from '../lib/helpers.js';

import { getBuildInfo } from '../lib/buildInfo.js';
import { deepHealthCheck } from '../lib/health.js';
import { aiStatusView, pingOpenRouter } from '../lib/aiStatus.js';
import { RETEST_MIN_GAP_DAYS, retestRiskGroups } from '../lib/retestRisk.js';
import { archivedGroupsView, archivedConflict, isArchived, unarchiveGroup, purgeGroup, archivePurgeNotices } from '../lib/groupArchive.js';
import { isMailConfigured } from '../lib/mailer.js';
import { buildFunnel } from '../lib/funnel.js';
import { closableGroups } from '../lib/coachWorkbench.js';
import { mailFailureSummary } from '../lib/mailLog.js';
import { readBackupStatus } from '../lib/backupStatus.js';
import { operatorEnabled, keysExpiringSoon } from '../lib/aiOperator.js';
import { pendingApprovalCount } from '../lib/operatorApprovals.js';
import { operatorActivity } from './operatorAdmin.js';
import { stripRaterDetails, isStrictPrivacy } from '../lib/compassPrivacy.js';
import { retentionForGroup } from '../lib/goalActivity.js';
import { surveyOn, surveyTypeOf } from '../lib/surveyTypes.js';
import { statusOf } from '../lib/engagement.js';
import { sanitizeTemplate, publicTemplate } from '../lib/projectTemplates.js';
import {
  sanitizeOverrides, sanitizeNote, getContentRecord, publishOverrides, isEmptyOverrides, countOverrideFields,
} from '../lib/assessmentContent.js';

const VALID_RATER_TYPES = new Set(['self', 'manager', 'peer', 'subordinate']);

/**
 * 這個 IP 是不是本機或內網位址？req.ip 讀到這種位址，而請求明明是從外部網路
 * 連進來的，就代表 trust proxy 層數設太低——Express 把反向代理（Nginx）自己的
 * 位址當成了使用者 IP，rate limit 會變成全站共用一份額度（見 PLATFORM_MANUAL 第 8 節）。
 */
export function isInternalIp(ip) {
  if (!ip) return true;
  const v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (/^127\./.test(v4) || v4 === '::1') return true;
  if (/^10\./.test(v4) || /^192\.168\./.test(v4)) return true;
  const m = v4.match(/^172\.(\d+)\./);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  if (/^169\.254\./.test(v4)) return true;
  if (/^f[cd][0-9a-f]{2}:/i.test(v4) || /^fe80:/i.test(v4)) return true;
  return false;
}

/** @param {{db, requireAuth, requireAdmin}} deps */
export function createAdminRouter({ db, requireAuth, requireAdmin }) {
  const router = Router();
  router.use(requireAuth, requireAdmin);

  // 管理員工作台（Sprint D1）：「今天要處理什麼」——只有數字與少量清單，細節在各分頁。測試資料（A5）不計入。
  router.get('/workbench', (req, res) => {
    const now = Date.now();
    const pendingSurveys = (db.data.engagementSurveys ?? []).filter((s) => surveyOn(s) && statusOf(s) === 'pending');
    const funnel = buildFunnel(db, { now });
    const closable = closableGroups(db, req.user, now);
    const retestRisk = retestRiskGroups(db, now);
    const assessments = db.data.assessments ?? [];
    res.json({
      generatedAt: new Date(now).toISOString(),
      funnel: {
        total: funnel.summary.total,
        newAccounts: funnel.summary.byStatus.new,
        dueToday: funnel.summary.dueToday,
        due: funnel.accounts.filter((a) => a.dueToday).slice(0, 5).map((a) => ({ company: a.company, nextContactAt: a.nextContactAt, status: a.status })),
      },
      closableGroups: { count: closable.length, groups: closable.slice(0, 5).map((g) => ({ id: g.id, name: g.name, companyName: g.companyName, endedDaysAgo: g.endedDaysAgo })) },
      retestRisk: { minGapDays: RETEST_MIN_GAP_DAYS, count: retestRisk.length, groups: retestRisk.slice(0, 5).map((g) => ({ id: g.id, name: g.name, companyName: g.companyName, risky: g.risky, preDone: g.preDone })) },
      mail: { configured: isMailConfigured(), ...mailFailureSummary(db, now) },
      backup: readBackupStatus(now),
      admins: (db.data.users ?? []).filter((u) => u.role === 'admin' && !u.disabled).map((u) => ({ id: u.id, name: u.name, twoFactor: Boolean(u.totp) })),
      ai: aiStatusView(db),
      // AI 營運員（docs/AI_OPERATOR_API.md）：待核准件數、14 天內到期的金鑰、今天的呼叫數。
      aiOperator: { enabled: operatorEnabled(), pendingApprovals: pendingApprovalCount(db, now), keysExpiringSoon: keysExpiringSoon(db, now), callsToday: operatorActivity(db, { now }).callsToday },
      engagementPending: pendingSurveys.length, engagementPendingTypes: [...new Set(pendingSurveys.map(surveyTypeOf))],
      assessments: { total: assessments.length, enabled: assessments.filter((a) => a.enabled && !a.retired).length, retired: assessments.filter((a) => a.retired).length },
    });
  });

  router.get('/assessments', (_req, res) => {
    res.json({ assessments: db.data.assessments ?? [] });
  });

  router.patch('/assessments/:id', (req, res) => {
    const { enabled } = req.body ?? {};
    const list = db.data.assessments ?? [];
    const idx = list.findIndex((a) => a.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: '評量不存在' });
    if (list[idx].retired && enabled) return res.status(409).json({ code: 'ASSESSMENT_RETIRED', error: '這份題庫已下架，不能啟用。要還原請先從伺服器 .env 的 RETIRED_ASSESSMENT_IDS 移除並重啟。' });
    list[idx] = { ...list[idx], enabled: Boolean(enabled) };
    db.persist();
    auditLog(req, 'toggle_assessment', { assessmentId: req.params.id, enabled: Boolean(enabled) });
    res.json({ assessment: list[idx] });
  });

  // ── 題庫內容覆寫（Sprint 10）：草稿 → 發佈 → 還原 ──────────────────
  // 只開放文字層欄位（白名單見 lib/assessmentContent.js），不碰計分。讀取已發佈版本的
  // 公開端點在 routes/assessments.js；這裡全是管理者專用。
  const knownAssessment = (id) => (db.data.assessments ?? []).some((a) => a.id === id);
  const contentView = (rec) => ({
    id: rec.id, draft: rec.draft, published: rec.published, history: rec.history,
  });
  const RETIRED_WRITE = { code: 'ASSESSMENT_RETIRED', error: '這份題庫已下架，不能再修改或匯入（資料保留、可唯讀查看）。要還原請先從伺服器 .env 的 RETIRED_ASSESSMENT_IDS 移除並重啟。' };
  const withAssessment = (handler) => (req, res) => {
    if (!knownAssessment(req.params.id)) return res.status(404).json({ error: '評量不存在' });
    // 已下架題庫（lib/retired.js）：題庫內容只能看、不能再改（草稿、發佈、還原都擋）。
    if (req.method !== 'GET' && isRetiredAssessment(db, req.params.id)) return res.status(409).json(RETIRED_WRITE);
    return handler(req, res);
  };

  router.get('/assessment-content/:id', withAssessment((req, res) => {
    res.json({ content: contentView(getContentRecord(db, req.params.id)) });
  }));

  router.put('/assessment-content/:id/draft', withAssessment((req, res) => {
    let overrides;
    try { overrides = sanitizeOverrides(req.body?.overrides); } catch (e) { return res.status(400).json({ error: e.message }); }
    const rec = getContentRecord(db, req.params.id);
    rec.draft = { overrides, updatedAt: new Date().toISOString(), updatedBy: req.user.id, updatedByName: req.user.name ?? '' };
    db.persist();
    res.json({ content: contentView(rec) });
  }));

  router.delete('/assessment-content/:id/draft', withAssessment((req, res) => {
    const rec = getContentRecord(db, req.params.id);
    const had = Boolean(rec.draft);
    rec.draft = null;
    db.persist();
    if (had) auditLog(req, 'discard_assessment_content_draft', { assessmentId: req.params.id });
    res.json({ content: contentView(rec) });
  }));

  router.post('/assessment-content/:id/publish', withAssessment((req, res) => {
    const rec = getContentRecord(db, req.params.id);
    if (!rec.draft) return res.status(400).json({ error: '沒有草稿可發佈' });
    let note;
    try { note = sanitizeNote(req.body?.note); } catch (e) { return res.status(400).json({ error: e.message }); }
    const entry = publishOverrides(rec, { overrides: rec.draft.overrides, by: req.user.id, byName: req.user.name ?? '', note, kind: 'publish' });
    rec.draft = null;
    db.persist();
    // 稽核：誰、哪份題庫、哪個版本、備註（管理員自己寫的發佈說明）、與內建原文不同的欄位數；不記文字內容。
    auditLog(req, 'publish_assessment_content', { assessmentId: req.params.id, version: entry.version, note, fields: countOverrideFields(entry.overrides) });
    res.json({ content: contentView(rec) });
  }));

  // 還原也是「發佈一個新版本」，歷史不會被改寫。version = 0 代表還原成程式碼內建原文。
  router.post('/assessment-content/:id/rollback', withAssessment((req, res) => {
    const rec = getContentRecord(db, req.params.id);
    const target = Number(req.body?.version);
    if (!Number.isInteger(target) || target < 0) return res.status(400).json({ error: '請指定要還原的版本' });
    let overrides;
    if (target === 0) {
      overrides = sanitizeOverrides({});
    } else {
      const found = rec.history.find((h) => h.version === target);
      if (!found) return res.status(404).json({ error: '找不到該版本（歷史只保留最近 20 筆）' });
      overrides = found.overrides;
    }
    if (isEmptyOverrides(overrides) && !rec.published) return res.status(400).json({ error: '目前已經是內建原文' });
    let note = null;
    if (req.body?.note) {
      try { note = sanitizeNote(req.body.note); } catch (e) { return res.status(400).json({ error: e.message }); }
    }
    const entry = publishOverrides(rec, {
      overrides, by: req.user.id, byName: req.user.name ?? '', kind: 'rollback', rolledBackTo: target,
      note: note ?? (target === 0 ? '還原成內建原文' : `還原到版本 ${target}`),
    });
    db.persist();
    auditLog(req, 'rollback_assessment_content', { assessmentId: req.params.id, version: entry.version, rolledBackTo: target, note: entry.note, fields: countOverrideFields(entry.overrides) });
    res.json({ content: contentView(rec) });
  }));

  // 延伸閱讀使用情形：只回傳依「題庫+構面」彙總的點擊/加入清單次數，不揭露是
  // 誰點的、誰存的——個人的學習清單／閱讀紀錄設計上只有本人看得到（見
  // routes/readingList.js、components/GoalPanel.jsx 的隱私設計）。
  router.get('/learning-resources/stats', (_req, res) => {
    const key = (assessmentId, dimensionId) => `${assessmentId}::${dimensionId}`;
    const counts = new Map();
    const bump = (assessmentId, dimensionId, field) => {
      if (!assessmentId || !dimensionId) return;
      const k = key(assessmentId, dimensionId);
      const row = counts.get(k) ?? { assessmentId, dimensionId, clicks: 0, saves: 0 };
      row[field] += 1;
      counts.set(k, row);
    };
    (db.data.learningResourceClicks ?? []).forEach((c) => bump(c.assessmentId, c.dimensionId, 'clicks'));
    (db.data.readingList ?? []).forEach((i) => bump(i.assessmentId, i.dimensionId, 'saves'));
    const stats = [...counts.values()].sort((a, b) => (b.clicks + b.saves) - (a.clicks + a.saves));
    res.json({ stats });
  });

  // ── 系統狀態（Sprint 7 驗收條件 7.1、7.3）────────────────────
  // 部署後在管理後台一頁看完：跑的是哪一版、外部依賴、寄信有沒有設定、告警排程
  // 有沒有在跑，以及「伺服器看到的你的 IP」——後者是驗證 TRUST_PROXY 唯一可靠
  // 的方法：一定要從外部網路打開這一頁，才看得到真實情況。
  router.get('/system-status', asyncHandler(async (req, res) => {
    const deps = await deepHealthCheck();
    const watch = (db.data.systemStatus ?? []).find((s) => s.id === 'deepHealth');
    res.json({
      version: getBuildInfo(),
      deps,
      mail: { configured: isMailConfigured() },
      ai: aiStatusView(db),
      archivePurge: archivePurgeNotices(db),
      healthWatch: {
        intervalMinutes: Number(process.env.HEALTH_CHECK_INTERVAL_MINUTES ?? 5),
        lastCheckedAt: watch?.checkedAt ?? null,
      },
      connection: {
        ip: req.ip,
        ipLooksInternal: isInternalIp(req.ip),
        forwardedFor: req.headers['x-forwarded-for'] ?? null,
        remoteAddress: req.socket?.remoteAddress ?? null,
        trustProxy: req.app.get('trust proxy'),
      },
    });
  }));

  // AI 服務狀態：最近一次呼叫成功或失敗、狀態碼與時間（不含金鑰）；「測試連線」送一則最短的請求並記錄結果。
  router.get('/ai-status', (_req, res) => res.json(aiStatusView(db)));
  router.post('/ai-status/test', asyncHandler(async (req, res) => {
    const result = await pingOpenRouter(db);
    auditLog(req, 'ai.statusTest', { ok: result.ok, status: result.status ?? null, kind: result.kind ?? null });
    res.json({ result, status: aiStatusView(db) });
  }));

  // 封存班級（唯讀）：題庫下架時自動封存的班級。只有班名、公司、題庫、人數、封存日期與原因，成員只給作答筆數；
  // 不提供報告、匯出或寄信，也沒有「解除封存」（還原流程見 docs/RETIRE_L9D.md）。
  router.get('/archived-groups', (_req, res) => res.json({ groups: archivedGroupsView(db) }));

  // 解除封存：只有「教練結案」的班可以（題庫下架的班不行，要走 RETIRE_L9D.md 的還原流程）。報到碼與已取消的邀請不會復原。
  router.post('/groups/:id/unarchive', (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group || !isArchived(group)) return res.status(404).json({ error: '找不到這個封存班級' });
    if (!unarchiveGroup(group)) return res.status(409).json({ code: 'CANNOT_UNARCHIVE', error: '這個班級是因為題庫下架而封存的，不能解除封存。' });
    group.updatedAt = new Date().toISOString();
    db.persist();
    auditLog(req, 'unarchive_group', { groupId: group.id, groupName: group.name });
    res.json({ ok: true });
  });

  // 真刪除（管理員專屬，而且要先封存）：連動清掉會談、會後反思、各種邀請；作答保留、班級關聯改成 null。
  router.delete('/groups/:id', (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: '班別不存在' });
    if (!isArchived(group)) return res.status(409).json({ code: 'NOT_ARCHIVED', error: '請先讓教練結案並封存，再由管理員刪除。' });
    const out = purgeGroup(db, group.id, { deleteSubmissions: false });
    auditLog(req, 'delete_group', { groupId: out.group.id, groupName: out.group.name, ...out.counts });
    res.json({ ok: true, counts: out.counts });
  });

  router.get('/overview', (_req, res) => {
    res.json({
      // 管理員看得到會員資料（公司、職稱等）；教練的成員清單用 publicUser，看不到。
      users: (() => {
        const dup = possibleDuplicates(db.data.users);
        // 用戶管理的欄位（D4）：最近使用日（沿用既有的回訪紀錄 activeDays，只有日期、不是登入時間）、所屬班級（不含已封存的班）。
        const liveGroups = (db.data.groups ?? []).filter((g) => !isArchived(g));
        return db.data.users.map((u) => ({ ...publicUser(u), lastActiveDay: u.activeDays?.at(-1) ?? null, groupIds: liveGroups.filter((g) => (g.memberIds ?? []).includes(u.id)).map((g) => g.id), profile: u.profile ?? null, googleLinked: Boolean(u.googleSub), isTest: u.isTest === true, possibleDuplicate: dup.has(u.id) }));
      })(),
      // 嚴格隱私題庫（領導力羅盤）的他評同樣去識別化：管理員要還原評分者身分，
      // 只能走 /submissions/ratee/:id?deanonymize=1&reason=…（要填理由並留稽核）。
      submissions: stripRaterDetails(db.data.submissions.map((s) => ({
        ...normalizeSubmission(s),
        answers: undefined,
      }))),
    });
  });

  // 身分還原的候選名單（D4）：只列「真的有嚴格隱私（領導力羅盤）他評資料」的受評者，不再列出全部用戶——
  // 以前下拉選單塞滿所有用戶，選錯人只會得到「沒有他評」，也很容易誤點。
  router.get('/reveal-candidates', (req, res) => {
    const assessmentId = String(req.query.assessmentId ?? '');
    if (!isStrictPrivacy(assessmentId)) return res.status(400).json({ code: 'NOT_STRICT', error: '這份評量不需要還原身分' });
    const counts = new Map();
    for (const s of db.data.submissions ?? []) {
      const n = normalizeSubmission(s);
      if ((n.assessmentId ?? 'ai-competency') !== assessmentId || n.raterType === 'self') continue;
      counts.set(n.rateeId, (counts.get(n.rateeId) ?? 0) + 1);
    }
    const candidates = [];
    for (const [id, raterCount] of counts) {
      const u = (db.data.users ?? []).find((x) => x.id === id);
      if (u && u.role !== 'admin') candidates.push({ id, name: u.name, email: u.email, raterCount, isTest: u.isTest === true });
    }
    candidates.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    res.json({ candidates });
  });

  // 發展閉環漏斗（只有彙總數字，沒有任何個人內容）：看「訂目標 → 有行動 → 有追蹤 → 複測」每一步有多少人。
  // 「複測」＝目標設定之後、預計檢視日後 7 天內，又做了同一份評量的自評。
  router.get('/development-funnel', (_req, res) => {
    const goals = db.data.goals ?? [];
    const WEEK = 7 * 24 * 60 * 60 * 1000;
    const selfSubs = db.data.submissions.map(normalizeSubmission).filter((s) => s.raterType === 'self');
    const assessedUsers = new Set(selfSubs.map((s) => s.userId));
    const goalUsers = new Set(goals.map((g) => g.userId));
    const retestedInTime = (g) => g.reviewDate && selfSubs.some((s) => s.userId === g.userId
      && s.assessmentId === (g.assessmentId ?? 'ai-competency')
      && Date.parse(s.createdAt) > Date.parse(g.createdAt)
      && Date.parse(s.createdAt) <= Date.parse(g.reviewDate) + WEEK);
    res.json({
      assessedUsers: assessedUsers.size,
      usersWithGoal: goalUsers.size,
      goals: goals.length,
      goalsWithDoneAction: goals.filter((g) => (g.actions ?? []).some((a) => a.done)).length,
      goalsWithCheckin: goals.filter((g) => (g.checkins ?? []).length > 0).length,
      goalsAchieved: goals.filter((g) => g.achievedAt).length,
      goalsRetestedInTime: goals.filter(retestedInTime).length,
      goalsShared: goals.filter((g) => g.sharedWithCoach === true).length,
      goalsSnoozed: goals.filter((g) => (g.snoozeCount ?? 0) > 0).length,
    });
  });

  // 報告後回訪比例（Sprint 26）：各班「最新一次自評之後 7／30 天內有回來」的比例；
  // 只有彙總，視窗走完且符合條件的人少於 3 位時不顯示。回訪只記「哪一天有登入活動」，不記頁面。
  router.get('/retention', (_req, res) => {
    const groups = (db.data.groups ?? []).map((g) => ({
      id: g.id, name: g.name, companyName: g.companyName ?? '',
      d7: retentionForGroup(db, g, 7),
      d30: retentionForGroup(db, g, 30),
    }));
    res.json({ groups });
  });

  // 稽核紀錄（只讀、只增不改）：新的在前。可用 ?action=、?limit=（最多 200）、?before=（上一頁最後一筆的 ts）。
  router.get('/audit-log', (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const action = typeof req.query.action === 'string' ? req.query.action : '';
    const actor = typeof req.query.actor === 'string' ? req.query.actor : ''; // 例：ai_operator（AI 營運員代為執行的操作）
    const before = typeof req.query.before === 'string' ? req.query.before : '';
    const all = (db.data.auditLog ?? [])
      .filter((e) => (!action || e.action === action) && (!actor || e.actor === actor) && (!before || e.ts < before))
      .sort((a, b) => (a.ts < b.ts ? 1 : -1));
    const entries = all.slice(0, limit);
    const actions = [...new Set((db.data.auditLog ?? []).map((e) => e.action))].sort();
    res.json({ entries, hasMore: all.length > limit, actions });
  });

  // ── 角色管理與帳號停用（Sprint 11）──────────────────────────
  // 守門規則都在伺服器端（前端只是把按鈕藏起來，擋不住直接打 API）：
  // 不能改自己的角色或停用自己；不能把最後一位「有效」管理員降級或停用——否則沒有人
  // 能再進管理後台，只能去資料庫動手術。
  const VALID_ROLES = ['user', 'coach', 'admin'];
  const activeAdminCount = () => db.data.users.filter((u) => u.role === 'admin' && !u.disabled).length;

  router.patch('/users/:id/role', (req, res) => {
    const { role } = req.body ?? {};
    if (!VALID_ROLES.includes(role)) {
      return res.status(400).json({ error: '角色必須是 user、coach 或 admin' });
    }
    const user = db.data.users.find((u) => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: '使用者不存在' });
    if (user.id === req.user.id) return res.status(400).json({ error: '不能修改自己的角色' });
    if (user.role === role) return res.status(400).json({ error: '角色沒有變更' });
    if (role === 'admin' && user.disabled) return res.status(400).json({ error: '已停用的帳號不能設為管理員，請先重新啟用' });
    if (user.role === 'admin' && role !== 'admin' && !user.disabled && activeAdminCount() <= 1) {
      return res.status(400).json({ error: '至少要保留一位管理員' });
    }
    const prevRole = user.role;
    user.role = role;
    // 角色（權限）變了，該帳號現有的登入 session 一併撤銷，下次請求會被要求重新登入
    // 以取得反映新角色的 token；避免降級後舊 token 仍帶著舊權限繼續有效。
    revokeUserTokens(user);
    db.persist();
    auditLog(req, 'change_role', { targetUserId: user.id, from: prevRole, to: role });
    res.json({ user: publicUser(user) });
  });

  // 停用／重新啟用帳號：停用後無法登入、現有 session 立即失效、不寄通知信；
  // 作答紀錄與班級成員資格都保留，重新啟用即恢復。
  // 重設某人的兩步驟驗證（手機遺失又沒有備用碼）：關閉並讓該帳號現有登入失效，要本人登入後重新設定。
  router.delete('/users/:id/2fa', (req, res) => {
    const user = db.data.users.find((u) => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: '找不到使用者' });
    if (!user.totp && !user.totpPending) return res.json({ ok: true });
    delete user.totp;
    delete user.totpPending;
    revokeUserTokens(user);
    db.persist();
    auditLog(req, 'admin_reset_2fa', { targetUserId: user.id });
    res.json({ ok: true });
  });

  // 試用帳號轉為一般學員（推廣期，見 lib/trial.js）。只能解除，不能把人改回試用。
  router.patch('/users/:id/trial', (req, res) => {
    if (req.body?.trial !== false) return res.status(400).json({ error: '只能把試用帳號轉為一般學員（trial: false）' });
    const user = db.data.users.find((u) => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: '使用者不存在' });
    if (!user.trial) return res.status(400).json({ error: '這個帳號不是試用帳號' });
    delete user.trial;
    user.trialEndedAt = new Date().toISOString();
    db.persist();
    auditLog(req, 'end_trial', { targetUserId: user.id });
    res.json({ user: publicUser(user) });
  });

  // 手動標記／取消「測試資料」（A5）：只影響統計與名單的預設顯示，不刪任何資料。
  router.patch('/users/:id/test', (req, res) => {
    if (typeof req.body?.isTest !== 'boolean') return res.status(400).json({ error: 'isTest 必須是 true 或 false' });
    const user = db.data.users.find((u) => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: '使用者不存在' });
    user.isTest = req.body.isTest;
    for (const r of db.data.companyMaturityResponses ?? []) if (r.userId === user.id) r.isTest = req.body.isTest;
    db.persist();
    auditLog(req, 'mark_test_user', { targetUserId: user.id, isTest: user.isTest });
    res.json({ user: { id: user.id, isTest: user.isTest } });
  });

  router.patch('/users/:id/disabled', (req, res) => {
    if (typeof req.body?.disabled !== 'boolean') return res.status(400).json({ error: '請指定要停用或啟用' });
    const disabled = req.body.disabled;
    const user = db.data.users.find((u) => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: '使用者不存在' });
    if (user.id === req.user.id) return res.status(400).json({ error: '不能停用自己的帳號' });
    if (disabled && user.role === 'admin' && !user.disabled && activeAdminCount() <= 1) {
      return res.status(400).json({ error: '至少要保留一位管理員' });
    }
    if (Boolean(user.disabled) === disabled) return res.status(400).json({ error: disabled ? '帳號已經是停用狀態' : '帳號沒有被停用' });
    user.disabled = disabled;
    revokeUserTokens(user);
    db.persist();
    auditLog(req, disabled ? 'disable_user' : 'enable_user', { targetUserId: user.id });
    res.json({ user: publicUser(user) });
  });

  // 轉移班別給另一位教練（教練離職、換人帶班時用）。目標必須是有效的教練或管理員。
  router.patch('/groups/:id/coach', (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: '班別不存在' });
    if (isArchived(group)) return archivedConflict(res);
    const target = db.data.users.find((u) => u.id === req.body?.coachId);
    if (!target) return res.status(404).json({ error: '找不到指定的教練' });
    if (target.role !== 'coach' && target.role !== 'admin') return res.status(400).json({ error: '只能轉給教練或管理員' });
    if (target.disabled) return res.status(400).json({ error: '該帳號已停用' });
    if (group.coachId === target.id) return res.status(400).json({ error: '這個班本來就由這位教練負責' });
    const from = group.coachId;
    group.coachId = target.id;
    group.coachName = target.name;
    group.updatedAt = new Date().toISOString();
    db.persist();
    auditLog(req, 'transfer_group', { groupId: group.id, from, to: target.id });
    res.json({ group: { ...group, phase: getGroupPhase(group) } });
  });

  router.post('/users/:id/reset-token', (req, res) => {
    const user = db.data.users.find((u) => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: '使用者不存在' });
    const token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
    user.resetTokenHash = hashToken(token);
    user.resetTokenExpires = Date.now() + 24 * 60 * 60 * 1000;
    db.persist();
    auditLog(req, 'generate_reset_token', { targetUserId: user.id });
    res.json({ token, email: user.email, expiresInHours: 24 });
  });

  // ── 專案範本（客戶專案開班用，見 lib/projectTemplates.js）──────
  // 前後測間隔太短的班（只有班級名稱與人數，沒有名單）：課前做得太晚，複測開放日距離課前不到 14 天。
  router.get('/group-retest-risk', (_req, res) => {
    res.json({ minGapDays: RETEST_MIN_GAP_DAYS, groups: retestRiskGroups(db) });
  });

  router.get('/project-templates', (_req, res) => {
    res.json({ templates: (db.data.projectTemplates ?? []).map(publicTemplate) });
  });

  router.post('/project-templates', (req, res) => {
    const out = sanitizeTemplate(req.body, db.data);
    if (out.error) return res.status(400).json({ code: 'INVALID_TEMPLATE', error: out.error });
    const template = { id: randomUUID(), ...out.template, createdBy: req.user.id, createdAt: new Date().toISOString() };
    (db.data.projectTemplates ??= []).push(template);
    db.persist();
    auditLog(req, 'create_project_template', { templateId: template.id, name: template.name, assessmentId: template.assessmentId });
    res.status(201).json({ template: publicTemplate(template) });
  });

  router.put('/project-templates/:id', (req, res) => {
    const list = db.data.projectTemplates ?? [];
    const idx = list.findIndex((t) => t.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: '範本不存在' });
    const out = sanitizeTemplate(req.body, db.data);
    if (out.error) return res.status(400).json({ code: 'INVALID_TEMPLATE', error: out.error });
    list[idx] = { ...list[idx], ...out.template, updatedAt: new Date().toISOString() };
    db.persist();
    auditLog(req, 'update_project_template', { templateId: list[idx].id, name: list[idx].name, assessmentId: list[idx].assessmentId });
    res.json({ template: publicTemplate(list[idx]) });
  });

  router.delete('/project-templates/:id', (req, res) => {
    const list = db.data.projectTemplates ?? [];
    const t = list.find((x) => x.id === req.params.id);
    if (!t) return res.status(404).json({ error: '範本不存在' });
    db.data.projectTemplates = list.filter((x) => x.id !== t.id);
    db.persist();
    auditLog(req, 'delete_project_template', { templateId: t.id, name: t.name });
    res.json({ ok: true });
  });

  // 移除前先看會移除什麼：這份評量批次匯入的作答筆數與受評者（避免誤刪別的專案匯入的資料）。
  router.get('/batch-import/:assessmentId', (req, res) => {
    const { assessmentId } = req.params;
    if (!(db.data.assessments ?? []).some((a) => a.id === assessmentId)) {
      return res.status(404).json({ code: 'UNKNOWN_ASSESSMENT', error: '評量不存在' });
    }
    const rows = db.data.submissions.filter((s) => (s.assessmentId ?? 'ai-competency') === assessmentId && s.source === 'imported');
    const rateeIds = [...new Set(rows.map((s) => s.rateeId ?? s.userId))];
    const ratees = rateeIds.map((id) => {
      const u = db.data.users.find((x) => x.id === id);
      return { name: u?.name ?? '（已移除）', email: u?.email ?? '' };
    });
    res.json({ count: rows.length, ratees });
  });

  // ── 管理後台：移除某份評量「批次匯入」的作答 ─────────────────
  // 批次匯入的結果是匯入當下算好的快照；題庫的構面分組改了以後，舊的匯入結果不會跟著變，必須移除後重新匯入。
  // 只會移除 source 為 imported 的作答（學員自己填的不受影響）；匯入時建立的帳號保留，重新匯入會沿用同一個帳號。
  router.delete('/batch-import/:assessmentId', (req, res) => {
    const { assessmentId } = req.params;
    if (isRetiredAssessment(db, assessmentId)) return res.status(409).json(RETIRED_WRITE);
    if (!(db.data.assessments ?? []).some((a) => a.id === assessmentId)) {
      return res.status(404).json({ code: 'UNKNOWN_ASSESSMENT', error: '評量不存在' });
    }
    const keep = [];
    let removed = 0;
    for (const s of db.data.submissions) {
      if ((s.assessmentId ?? 'ai-competency') === assessmentId && s.source === 'imported') removed++;
      else keep.push(s);
    }
    if (removed > 0) {
      db.data.submissions.length = 0;
      db.data.submissions.push(...keep);
      db.persist();
    }
    auditLog(req, 'delete_imported_submissions', { assessmentId, removed });
    res.json({ removed });
  });

  // ── 管理後台：批次匯入 ────────────────────────────────────
  router.post('/batch-import', asyncHandler(async (req, res) => {
    const { assessmentId, rows } = req.body;
    if (!assessmentId || typeof assessmentId !== 'string') {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: '缺少 assessmentId' });
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: '沒有可匯入的資料列' });
    }
    if (rows.length > 2000) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: '單次最多匯入 2000 筆' });
    }
    if (isRetiredAssessment(db, assessmentId)) return res.status(409).json(RETIRED_WRITE);

    const now = new Date().toISOString();
    const baseTime = Date.now();
    let added = 0;
    let usersCreated = 0;
    const errors = [];

    const findOrCreateUser = async (email, name) => {
      const existing = db.data.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
      if (existing) return existing;
      const newUser = {
        id: randomUUID(),
        email: email.toLowerCase().trim(),
        name: name?.trim() || email.split('@')[0],
        role: 'user',
        source: 'imported',
        passwordHash: null,
        createdAt: now,
      };
      db.data.users.push(newUser);
      usersCreated++;
      return newUser;
    };

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      try {
        const { rateeEmail, rateeName, raterType, raterEmail, raterName, answers, result } = row;
        // 階段（選填）：只收 pre／post，其他值當成沒標記。
        const phase = row.phase === 'pre' || row.phase === 'post' ? row.phase : null;
        if (!rateeEmail || !raterType || !VALID_RATER_TYPES.has(raterType)) {
          errors.push({ row: i + 2, message: '缺少 ratee_email 或 rater_type 無效' });
          continue;
        }
        if (!answers || typeof answers !== 'object') {
          errors.push({ row: i + 2, message: '缺少答題資料' });
          continue;
        }
        const shapeError = validateResultShape(result);
        if (shapeError) {
          errors.push({ row: i + 2, message: `計算結果不正確：${shapeError}` });
          continue;
        }
        // 最後一道防線：結果是用哪一份評量算的，必須和上傳目標一致（防止別份評量的結果被存進這份評量）。
        if (result.assessmentId !== undefined && result.assessmentId !== assessmentId) {
          errors.push({ row: i + 2, message: `這筆結果是用「${result.assessmentId}」算的，與上傳目標「${assessmentId}」不一致，已拒絕` });
          continue;
        }

        const rateeUser = await findOrCreateUser(rateeEmail, rateeName);
        const effectiveRaterEmail = raterType === 'self' ? rateeEmail : (raterEmail || rateeEmail);
        const effectiveRaterName = raterType === 'self' ? rateeName : (raterName || rateeName);
        const raterUser = await findOrCreateUser(effectiveRaterEmail, effectiveRaterName);

        const submission = {
          id: randomUUID(),
          userId: raterUser.id,
          rateeId: rateeUser.id,
          assessmentId,
          raterType,
          answers: Object.entries(answers).map(([questionId, value]) => ({ questionId, value: Number(value) })),
          result,
          phase,
          source: 'imported',
          // 每列錯開 1 毫秒：檔案裡較後面的列視為較新（同一人同一階段重複時以最新一列為準），課前列先於課後列。
          createdAt: new Date(baseTime + i).toISOString(),
        };
        db.data.submissions.push(submission);
        added++;
      } catch (e) {
        errors.push({ row: i + 2, message: e.message || '未知錯誤' });
      }
    }

    db.persist();
    auditLog(req, 'batch_import', { assessmentId, added, usersCreated, errors: errors.length });
    res.json({ added, usersCreated, errors });
  }));

  return router;
}
