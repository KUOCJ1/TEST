// AI 營運員 API（/api/operator/*）。設計見 docs/AI_OPERATOR_API.md。
//
// 這組端點「只」接受 Bearer 金鑰（lib/aiOperator.js），完全不讀 cookie；既有的管理員／教練／學員端點則不認金鑰（app.js）。
// 預設拒絕：每個端點都要在下面用 def() 宣告等級（A 直接做、B 需核准、C 不開放），沒宣告的路徑一律 403。
// 營運員端點是「窄介面」：輸入欄位白名單（不認得的欄位直接 400）、輸出欄位白名單，實際動作呼叫既有路由的處理函式
// （lib/operatorDispatch.js），所以既有的驗證、封存擋下、冷卻與稽核都照舊生效，也不會另寫一份邏輯而慢慢分岔。
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { createCoachRouter } from './coach.js';
import { createAdminRouter } from './admin.js';
import { createCompanyMaturityAdminRouter } from './companyMaturity.js';
import {
  operatorEnabled, ipAllowlist, verifyBearer, createOperatorGuards, KEY_PREFIX,
} from '../lib/aiOperator.js';
import { createDispatcher, operatorUser } from '../lib/operatorDispatch.js';
import { KINDS, NOTIFY_TYPE_IDS, createApproval, pendingApprovalCount } from '../lib/operatorApprovals.js';
import { isArchived } from '../lib/groupArchive.js';
import { learnerIdsOf, isLearnerAccount } from '../lib/learners.js';
import { MIN_GROUP } from '../lib/privacyThreshold.js';
import { clientMinOf } from '../lib/clientThreshold.js';
import { getGroupPhase } from '../lib/helpers.js';
import { appBaseUrl } from '../lib/mailer.js';
import { aiStatusView, pingOpenRouter } from '../lib/aiStatus.js';
import { getBuildInfo } from '../lib/buildInfo.js';
import { readBackupStatus } from '../lib/backupStatus.js';
import { mailFailureSummary } from '../lib/mailLog.js';
import { isRetiredAssessment } from '../lib/retired.js';

const noop = (_req, _res, next) => next();
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const IDEMPOTENCY_MAX = 500;
const FORBIDDEN_MESSAGE = '這項操作不開放給 AI 營運員，請管理員本人操作。';

/** 營運員呼叫既有功能用的 dispatcher（共用同一個 db）。 */
export function createOperatorContext({ db }) {
  return {
    coach: createDispatcher(createCoachRouter({ db, requireAuth: noop, requireCoach: noop }), db),
    admin: createDispatcher(createAdminRouter({ db, requireAuth: noop, requireAdmin: noop }), db),
    company: createDispatcher(createCompanyMaturityAdminRouter({ db, requireAuth: noop, requireAdmin: noop }), db),
  };
}

// ── 輸出白名單 ────────────────────────────────────────────────
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));

function groupView(db, g, { detail = false } = {}) {
  const learners = learnerIdsOf(db, g);
  const view = {
    ...pick(g, ['id', 'name', 'companyName', 'assessmentId', 'startDate', 'endDate', 'eventDate', 'targetHeadcount']),
    coachName: g.coachName ?? null,
    status: getGroupPhase(g),
    archived: isArchived(g),
    learnerCount: learners.length,
    joinCodeActive: Boolean(g.joinCode),
    stages: (g.stages ?? []).map((s) => pick(s, ['id', 'name', 'type', 'startDate', 'endDate', 'optional'])),
  };
  if (detail) {
    // 完成人數只在受測者達門檻時給，避免 1～2 人的班變成「某某人有沒有做完」。
    if (learners.length >= MIN_GROUP) {
      const done = (phase) => {
        const set = new Set();
        for (const s of db.data.submissions ?? []) {
          if (s.groupId === g.id && (s.raterType ?? 'self') === 'self' && (s.phase ?? 'pre') === phase && learners.includes(s.userId)) set.add(s.userId);
        }
        return set.size;
      };
      view.completed = { pre: done('pre'), post: done('post') };
    } else view.completed = null;
  }
  return view;
}

/** 班級報告彙總：只含達 MIN_GROUP 人的彙總，排除非受測者（管理員、教練）與測試資料；絕不含個人分數。 */
export function groupReportSummary(db, g) {
  const users = new Map((db.data.users ?? []).map((u) => [u.id, u]));
  const learners = learnerIdsOf(db, g).filter((id) => !users.get(id)?.isTest);
  const min = clientMinOf(g.assessmentId); // 有些評量給客戶端的門檻是 5 人
  const out = { groupId: g.id, name: g.name, assessmentId: g.assessmentId, learnerCount: learners.length, minGroup: min, phases: {} };
  for (const phase of ['pre', 'post']) {
    const latest = new Map();
    for (const s of db.data.submissions ?? []) {
      if (s.groupId !== g.id || (s.raterType ?? 'self') !== 'self' || (s.phase ?? 'pre') !== phase || !learners.includes(s.userId)) continue;
      const prev = latest.get(s.userId);
      if (!prev || new Date(s.createdAt) > new Date(prev.createdAt)) latest.set(s.userId, s);
    }
    const subs = [...latest.values()];
    if (subs.length < min) {
      out.phases[phase] = { completed: subs.length >= 1 ? null : 0, available: false, reason: `完成人數少於 ${min} 位，為保護個人資料不提供分數` };
      continue;
    }
    const dims = new Map();
    for (const s of subs) {
      for (const d of s.result?.dimensions ?? []) {
        const e = dims.get(d.id) ?? { id: d.id, name: d.name, sum: 0, n: 0 };
        if (Number.isFinite(d.average)) { e.sum += d.average; e.n += 1; }
        dims.set(d.id, e);
      }
    }
    out.phases[phase] = {
      completed: subs.length,
      available: true,
      dimensions: [...dims.values()].filter((e) => e.n >= min).map((e) => ({ id: e.id, name: e.name, average: Math.round((e.sum / e.n) * 100) / 100 })),
    };
  }
  return out;
}

export function createOperatorRouter({ db, ctx = createOperatorContext({ db }), guards = createOperatorGuards(), env = process.env }) {
  const router = Router();
  const idem = new Map(); // `${keyId}:${Idempotency-Key}:${method} ${path}` -> { at, status, body }
  /** 端點登錄表：測試會逐一列舉，確認每個路由都有宣告等級。 */
  const registry = [];

  const clientIp = (req) => req.ip ?? null;

  function writeAudit(req, status) {
    const op = req.operator;
    if (!op) return;
    const entry = {
      id: randomUUID(),
      ts: new Date().toISOString(),
      actor: 'ai_operator',
      actorEmail: `ai_operator:${op.keyName}`,
      action: 'operator_call',
      operatorKeyId: op.keyId,
      keyName: op.keyName,
      tier: req.operatorTier ?? 'unmatched',
      method: req.method,
      path: req.operatorRoute ?? String(req.path ?? '').slice(0, 120).replace(/[^\w/:.\-]/g, '?'),
      status,
      ip: clientIp(req),
      // 請求內容只記欄位名稱，不記值（個資與金鑰都不會進稽核）。
      fields: Object.keys(req.body && typeof req.body === 'object' ? req.body : {}),
      ...(req.approvalId ? { approvalId: req.approvalId } : {}),
    };
    console.log(JSON.stringify(entry));
    (db.data.auditLog ??= []).push(entry);
    db.persist();
  }

  // ① 總開關：關閉時所有營運員端點回 404，連「這組端點存在」都不透露。
  router.use((req, res, next) => {
    if (!operatorEnabled(env)) return res.status(404).json({ error: 'Not found' });
    return next();
  });

  // ② IP 白名單（空白＝不限制）、失敗封鎖、金鑰驗證、速率限制。Authorization 標頭只在這裡讀，不寫進任何日誌。
  router.use((req, res, next) => {
    const ip = clientIp(req);
    const allow = ipAllowlist(env);
    if (allow.length && !allow.includes(ip)) {
      guards.recordFailure(ip);
      return res.status(403).json({ code: 'IP_NOT_ALLOWED', error: '這個來源 IP 不在允許清單內' });
    }
    const block = guards.blocked(ip);
    if (block) {
      if (guards.shouldAuditBlock(ip)) {
        const entry = { id: randomUUID(), ts: new Date().toISOString(), actor: 'ai_operator', actorEmail: null, action: 'operator_auth_blocked', ip, reason: 'too_many_failures' };
        console.log(JSON.stringify(entry));
        (db.data.auditLog ??= []).push(entry);
        db.persist();
      }
      res.setHeader('Retry-After', String(block.retryAfterSec));
      return res.status(429).json({ code: 'TOO_MANY_FAILURES', error: '驗證失敗次數過多，請稍後再試', retryAfterSec: block.retryAfterSec });
    }
    const v = verifyBearer(db, req.headers.authorization);
    if (!v.ok) {
      guards.recordFailure(ip);
      // 只有「金鑰本身是對的、但已撤銷或過期」才告知原因（持有者才知道的資訊）；其餘一律同一個訊息。
      const code = v.reason === 'revoked' ? 'KEY_REVOKED' : v.reason === 'expired' ? 'KEY_EXPIRED' : 'INVALID_KEY';
      return res.status(401).json({ code, error: code === 'INVALID_KEY' ? '金鑰無效' : code === 'KEY_REVOKED' ? '這把金鑰已撤銷' : '這把金鑰已過期' });
    }
    guards.clearFailures(ip);
    req.operatorKey = v.key;
    req.operator = { keyName: v.key.name, keyId: v.key.keyId };
    v.key.lastUsedAt = new Date().toISOString();
    v.key.lastUsedIp = ip;
    return next();
  });
  router.use((req, res, next) => {
    // 速率限制要在「知道這個請求是不是寫入」之後才準，這裡以方法判斷。
    const isWrite = !['GET', 'HEAD'].includes(req.method);
    const limited = guards.consume(req.operatorKey.keyId, isWrite);
    if (limited) {
      res.setHeader('Retry-After', String(limited.retryAfterSec));
      writeAudit(req, 429);
      return res.status(429).json({ code: 'RATE_LIMITED', error: limited.scope === 'write' ? '寫入類請求太頻繁（每分鐘 20 次），請稍後再試' : '請求太頻繁（每分鐘 60 次），請稍後再試', retryAfterSec: limited.retryAfterSec });
    }
    res.on('finish', () => writeAudit(req, res.statusCode));
    return next();
  });

  /**
   * 宣告一個營運員端點。
   * spec: { tier:'A'|'B'|'C', method, path, fields:[允許的 body 欄位], group:true（路徑有班級 :id，先擋封存）, run(ctx) }
   * run 收到 { req, db, d(dispatchers), user, body, params, operator, approve(kind,payload) }，回傳 { status, body }。
   */
  function def(spec) {
    registry.push({ tier: spec.tier, method: spec.method, path: spec.path });
    router[spec.method.toLowerCase()](spec.path, async (req, res) => {
      req.operatorTier = spec.tier;
      req.operatorRoute = `/api/operator${spec.path}`;
      if (spec.tier === 'C') return res.status(403).json({ code: 'OPERATOR_FORBIDDEN', error: FORBIDDEN_MESSAGE });
      const isWrite = spec.method !== 'GET';
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
      const unknown = Object.keys(body).filter((k) => !(spec.fields ?? []).includes(k));
      if (unknown.length) return res.status(400).json({ code: 'UNKNOWN_FIELD', error: `不接受的欄位：${unknown.slice(0, 5).join('、')}`, allowed: spec.fields ?? [] });
      if (spec.group) {
        const g = (db.data.groups ?? []).find((x) => x.id === req.params.id);
        if (!g) return res.status(404).json({ code: 'NOT_FOUND', error: '找不到這個班級' });
        if (isArchived(g) && isWrite) return res.status(409).json({ code: 'GROUP_ARCHIVED', error: '這個班級已封存，不能再變更' });
        if (isArchived(g)) return res.status(409).json({ code: 'GROUP_ARCHIVED', error: '這個班級已封存，營運員不再讀取' });
      }
      // 冪等：同一把金鑰、同一個 Idempotency-Key、同一個端點，24 小時內只執行一次，重送回傳第一次的結果。
      const ikey = isWrite ? String(req.headers['idempotency-key'] ?? '').slice(0, 64) : '';
      const cacheKey = ikey ? `${req.operatorKey.keyId}:${ikey}:${spec.method} ${spec.path}:${JSON.stringify(req.params)}` : null;
      if (cacheKey) {
        const hit = idem.get(cacheKey);
        if (hit && Date.now() - hit.at < IDEMPOTENCY_TTL_MS) { res.setHeader('Idempotent-Replayed', 'true'); return res.status(hit.status).json(hit.body); }
      }
      let out;
      try {
        out = await spec.run({
          req, db, d: ctx, body, params: req.params, query: req.query,
          operator: req.operator, ip: clientIp(req), user: operatorUser(req.operatorKey),
          approve: (kind, payload) => {
            const check = KINDS[kind].validate(db, payload);
            if (!check.ok) return { status: check.code === 'NOT_FOUND' ? 404 : 409, body: { code: check.code, error: check.message } };
            const a = createApproval(db, { kind, key: req.operatorKey, payload });
            req.approvalId = a.id;
            return { status: 202, body: { approvalId: a.id, status: 'pending', summary: a.summary, expiresAt: a.expiresAt, message: '已送出，等待管理員在後台核准後才會執行' } };
          },
        });
      } catch (e) {
        console.error('[operator] error', spec.method, spec.path, e?.message);
        out = { status: 500, body: { code: 'SERVER_ERROR', error: '伺服器發生錯誤，請稍後再試' } };
      }
      if (cacheKey && out.status < 500) {
        if (idem.size >= IDEMPOTENCY_MAX) idem.delete(idem.keys().next().value);
        idem.set(cacheKey, { at: Date.now(), status: out.status, body: out.body });
      }
      return res.status(out.status).json(out.body ?? {});
    });
  }

  // 內部不認得的失敗：把 dispatcher 回傳的錯誤訊息整理成營運員看得到的形狀（只留 code 與 error）。
  const relayError = (r) => ({ status: r.status, body: { ...(r.body?.code ? { code: r.body.code } : {}), error: String(r.body?.error ?? '操作失敗') } });
  const ok = (r, shape) => (r.status >= 200 && r.status < 300 ? { status: r.status, body: shape(r.body) } : relayError(r));

  // ═════════ A 級：直接做 ═════════
  def({
    tier: 'A', method: 'GET', path: '/status',
    run: ({ db: _db }) => {
      const now = new Date();
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
      const calls = (db.data.auditLog ?? []).filter((e) => e.action === 'operator_call' && e.ts >= todayStart).length;
      const ai = aiStatusView(db);
      return {
        status: 200,
        body: {
          version: getBuildInfo(),
          ai: { configured: ai.configured, model: ai.model, lastSuccessAt: ai.lastSuccess?.at ?? null, lastFailureAt: ai.lastFailure?.at ?? null, consecutiveFailures: ai.consecutiveFailures },
          groups: { active: (db.data.groups ?? []).filter((g) => !isArchived(g)).length, archived: (db.data.groups ?? []).filter(isArchived).length },
          mail: mailFailureSummary(db),
          backup: readBackupStatus(),
          operator: { callsToday: calls, pendingApprovals: pendingApprovalCount(db) },
        },
      };
    },
  });
  def({
    tier: 'A', method: 'POST', path: '/status/ai-test',
    run: async () => {
      const r = await pingOpenRouter(db);
      return { status: 200, body: pick(r, ['ok', 'status', 'kind', 'at']) };
    },
  });
  def({
    tier: 'A', method: 'GET', path: '/groups',
    run: () => ({ status: 200, body: { groups: (db.data.groups ?? []).filter((g) => !isArchived(g)).map((g) => groupView(db, g)) } }),
  });
  def({
    tier: 'A', method: 'GET', path: '/groups/:id', group: true,
    run: ({ params }) => ({ status: 200, body: { group: groupView(db, (db.data.groups ?? []).find((g) => g.id === params.id), { detail: true }) } }),
  });
  def({
    tier: 'A', method: 'GET', path: '/groups/:id/report', group: true,
    run: ({ params }) => ({ status: 200, body: { report: groupReportSummary(db, (db.data.groups ?? []).find((g) => g.id === params.id)) } }),
  });
  def({
    tier: 'A', method: 'POST', path: '/groups',
    fields: ['coachId', 'name', 'companyName', 'templateId', 'eventDate', 'targetHeadcount', 'assessmentId'],
    run: async ({ d, body, operator, ip }) => {
      const coach = (db.data.users ?? []).find((u) => u.id === body.coachId);
      if (!coach || coach.disabled || (coach.role !== 'coach' && coach.role !== 'admin')) {
        return { status: 400, body: { code: 'BAD_COACH', error: 'coachId 必須是一位啟用中的教練（或管理員）帳號' } };
      }
      const { coachId: _c, ...rest } = body;
      const r = await d.coach('POST', '/groups', { user: coach, body: rest, operator, ip });
      return ok(r, (b) => ({ group: groupView(db, (db.data.groups ?? []).find((g) => g.id === b.group.id)) }));
    },
  });
  def({
    tier: 'A', method: 'PATCH', path: '/groups/:id', group: true,
    fields: ['name', 'companyName', 'startDate', 'endDate', 'stages'],
    run: async ({ d, params, body, user, operator, ip }) => {
      const r = await d.coach('PUT', '/groups/:id', { user, params: { id: params.id }, body, operator, ip });
      return ok(r, () => ({ group: groupView(db, (db.data.groups ?? []).find((g) => g.id === params.id), { detail: true }) }));
    },
  });
  def({
    tier: 'A', method: 'POST', path: '/groups/:id/stages/apply-template', group: true, fields: ['eventDate'],
    run: async ({ d, params, body, user, operator, ip }) => {
      const r = await d.coach('POST', '/groups/:id/stages/apply-template', { user, params: { id: params.id }, body, operator, ip });
      return ok(r, () => ({ group: groupView(db, (db.data.groups ?? []).find((g) => g.id === params.id), { detail: true }) }));
    },
  });
  const joinInfo = (g) => (g.joinCode ? { joinCode: g.joinCode, joinUrl: `${appBaseUrl()}/?join=${g.joinCode}` } : { joinCode: null, joinUrl: null });
  def({
    tier: 'A', method: 'POST', path: '/groups/:id/join-code', group: true,
    run: async ({ d, params, user, operator, ip }) => {
      const r = await d.coach('POST', '/groups/:id/join-code', { user, params: { id: params.id }, operator, ip });
      return ok(r, () => joinInfo((db.data.groups ?? []).find((g) => g.id === params.id)));
    },
  });
  def({
    tier: 'A', method: 'DELETE', path: '/groups/:id/join-code', group: true,
    run: async ({ d, params, user, operator, ip }) => {
      const r = await d.coach('DELETE', '/groups/:id/join-code', { user, params: { id: params.id }, operator, ip });
      return ok(r, () => ({ joinCode: null, joinUrl: null }));
    },
  });
  def({
    tier: 'A', method: 'POST', path: '/groups/:id/member-invites/:inviteId/regenerate', group: true,
    run: async ({ d, params, user, operator, ip }) => {
      const r = await d.coach('POST', '/groups/:id/member-invites/:inviteId/regenerate', { user, params: { id: params.id, inviteId: params.inviteId }, operator, ip });
      // 只回連結與狀態，不回受邀者的姓名與 Email；連結不寄信。
      return ok(r, (b) => pick(b.memberInvite ?? {}, ['id', 'link', 'state', 'expiresAt']));
    },
  });
  def({
    tier: 'A', method: 'PATCH', path: '/assessments/:id/enabled', fields: ['enabled'],
    run: async ({ d, params, body, user, operator, ip }) => {
      if (typeof body.enabled !== 'boolean') return { status: 400, body: { code: 'INVALID', error: 'enabled 要是 true 或 false' } };
      // 已下架題庫（L9D、70 題）：營運員一律不能上架。
      if (isRetiredAssessment(db, params.id) && body.enabled) return { status: 403, body: { code: 'ASSESSMENT_RETIRED', error: '這份題庫已下架，營運員不能上架。' } };
      const r = await d.admin('PATCH', '/assessments/:id', { user, params: { id: params.id }, body: { enabled: body.enabled }, operator, ip });
      return ok(r, (b) => pick(b.assessment ?? {}, ['id', 'enabled']));
    },
  });
  def({
    tier: 'A', method: 'PUT', path: '/company-maturity/config', fields: ['settings'],
    run: async ({ d, body, user, operator, ip }) => {
      const r = await d.company('PUT', '/company-maturity/config', { user, body, operator, ip });
      return ok(r, () => ({ ok: true }));
    },
  });

  // ═════════ B 級：需確認（只建立待核准，管理員核准後才執行）═════════
  const idList = (v) => (Array.isArray(v) && v.length <= 50 && v.every((x) => typeof x === 'string' && x.length <= 64) ? [...new Set(v)] : null);
  def({
    tier: 'B', method: 'POST', path: '/groups/:id/members', group: true, fields: ['add', 'remove'],
    run: ({ params, body, approve }) => {
      const add = body.add === undefined ? [] : idList(body.add);
      const remove = body.remove === undefined ? [] : idList(body.remove);
      if (!add || !remove) return { status: 400, body: { code: 'INVALID', error: 'add、remove 要是學員 id 的陣列（最多 50 個）' } };
      return approve('group.members', { groupId: params.id, add, remove });
    },
  });
  def({
    tier: 'B', method: 'POST', path: '/users/:id/disable',
    run: ({ params, approve }) => approve('user.disable', { userId: params.id }),
  });
  def({
    tier: 'B', method: 'POST', path: '/groups/:id/close', group: true,
    run: ({ params, approve }) => approve('group.archive', { groupId: params.id }),
  });
  def({
    tier: 'B', method: 'POST', path: '/assessments/:id/content/publish',
    run: ({ params, approve }) => approve('content.publish', { assessmentId: params.id }),
  });
  def({
    tier: 'B', method: 'POST', path: '/groups/:id/notify', group: true, fields: ['type'],
    run: ({ params, body, approve }) => {
      if (!NOTIFY_TYPE_IDS.includes(body.type)) return { status: 400, body: { code: 'INVALID', error: `type 要是 ${NOTIFY_TYPE_IDS.join('、')} 其中之一` } };
      const g = (db.data.groups ?? []).find((x) => x.id === params.id);
      return approve('notify', { groupId: params.id, type: body.type, recipients: learnerIdsOf(db, g).length });
    },
  });
  def({
    tier: 'B', method: 'POST', path: '/company-maturity/config/reset',
    run: ({ approve }) => approve('company.config.reset', {}),
  });

  // ═════════ C 級：不開放（一律 403，沒有對應的處理邏輯）═════════
  // 逐項列出（而不只靠最後的預設拒絕），讓測試可以用真實金鑰逐一驗證。
  const DENIED = [
    ['PATCH', '/submissions/:id'], ['PUT', '/submissions/:id'], ['DELETE', '/submissions/:id'], // 修改分數或作答紀錄
    ['POST', '/submissions'], ['POST', '/batch-import'],
    ['DELETE', '/users/:id'], ['DELETE', '/groups/:id'], ['DELETE', '/users/:id/data'], // 刪除帳號或資料
    ['GET', '/users/:id/submissions'], ['GET', '/users/:id/360'], ['GET', '/groups/:id/submissions'], // 個人 360° 與原始作答
    ['GET', '/groups/:id/raw'], ['GET', '/groups/:id/members'],
    ['GET', '/company-maturity/responses'], ['GET', '/company-maturity/responses/:id'], // 企業成熟度的旗標、燈號、追問
    ['GET', '/company-maturity/responses/:id/prep'], ['GET', '/company-maturity/contacts'],
    ['PUT', '/privacy-policy'], ['PATCH', '/privacy-policy/version'], // 隱私權政策
    ['GET', '/keys'], ['POST', '/keys'], ['DELETE', '/keys/:id'], // 管理金鑰本身
    ['POST', '/identity-reveal'], ['POST', '/groups/:id/unarchive'], // 身分還原、解除封存
    ['PATCH', '/users/:id/role'], ['POST', '/users/:id/reset-token'],
  ];
  for (const [method, path] of DENIED) def({ tier: 'C', method, path });

  // 預設拒絕：沒宣告的任何路徑（已通過金鑰驗證）一律 403。
  router.use((req, res) => {
    req.operatorTier = 'C';
    return res.status(403).json({ code: 'OPERATOR_FORBIDDEN', error: FORBIDDEN_MESSAGE });
  });

  router.registry = registry;
  return router;
}

export { KEY_PREFIX, isLearnerAccount };
