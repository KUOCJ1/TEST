// AI 營運員的管理端（/api/admin/ai-operator/*）：產生、列出、撤銷金鑰；核准或拒絕待核准項目；看最近活動。
// 只認管理員 cookie（requireAdmin）。營運員金鑰打不到這裡（app.js 會擋下 aiop_ 的 Authorization 標頭）。
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { asyncHandler, auditLog } from '../lib/helpers.js';
import {
  createKey, revokeKey, keyView, keysExpiringSoon, operatorEnabled, ipAllowlist,
  MAX_ACTIVE_KEYS, DEFAULT_TTL_DAYS, MAX_TTL_DAYS, RATE_PER_MINUTE, WRITE_PER_MINUTE,
} from '../lib/aiOperator.js';
import { approvalView, decideApproval, sweepApprovals, pendingApprovalCount } from '../lib/operatorApprovals.js';
import { decryptSecret, verifyTotp } from '../lib/totp.js';

/** 近期營運員活動（管理員看）：只有欄位名稱、路徑、結果碼，沒有請求內容。 */
export function operatorActivity(db, { limit = 30, now = Date.now() } = {}) {
  const d = new Date(now);
  const todayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString();
  const all = (db.data.auditLog ?? []).filter((e) => e.actor === 'ai_operator');
  const calls = all.filter((e) => e.action === 'operator_call');
  return {
    callsToday: calls.filter((e) => e.ts >= todayStart).length,
    lastCallAt: calls.length ? calls[calls.length - 1].ts : null,
    recent: all.slice(-limit).reverse().map((e) => ({
      ts: e.ts, action: e.action, keyName: e.keyName ?? (e.actorEmail ?? '').replace(/^ai_operator:?/, '') ?? null,
      tier: e.tier ?? null, method: e.method ?? null, path: e.path ?? null, status: e.status ?? null,
      approvedBy: e.approvedBy ?? null,
    })),
  };
}

export function createOperatorAdminRouter({ db, requireAuth, requireAdmin, jwtSecret, ctx }) {
  const router = Router();
  router.use(requireAuth, requireAdmin);

  const e2e = Boolean(process.env.AUTH_RATE_LIMIT);
  // 產生金鑰要驗證碼：猜驗證碼的嘗試要有上限（只算失敗的）。
  const createLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, limit: e2e ? 10000 : 5, skipSuccessfulRequests: true,
    standardHeaders: true, legacyHeaders: false,
    message: { code: 'RATE_LIMIT', error: '驗證失敗次數過多，請稍後再試' },
  });

  router.get('/keys', (req, res) => {
    res.json({
      enabled: operatorEnabled(),
      totpEnabled: Boolean(req.user.totp?.enc),
      ipAllowlist: ipAllowlist().length > 0,
      limits: { maxActive: MAX_ACTIVE_KEYS, defaultTtlDays: DEFAULT_TTL_DAYS, maxTtlDays: MAX_TTL_DAYS, perMinute: RATE_PER_MINUTE, writesPerMinute: WRITE_PER_MINUTE },
      keys: (db.data.aiOperatorKeys ?? []).map((k) => keyView(k)).reverse(),
    });
  });

  router.post('/keys', createLimiter, (req, res) => {
    // 產生金鑰＝發出一把能代管平台的鑰匙：管理員必須已啟用兩步驟驗證，並在這個動作當下重新驗證。
    if (!req.user.totp?.enc) {
      return res.status(400).json({ code: 'TOTP_NOT_ENABLED', error: '請先在「個人設定」啟用兩步驟驗證，才能產生營運員金鑰。' });
    }
    const secret = decryptSecret(req.user.totp.enc, jwtSecret);
    const step = secret ? verifyTotp(secret, req.body?.totpCode, Date.now(), req.user.totp.lastStep ?? -1) : null;
    if (step == null) return res.status(401).json({ code: 'INVALID_TOTP', error: '驗證碼不正確，請輸入驗證 App 目前的 6 位數驗證碼。' });
    req.user.totp.lastStep = step;
    let created;
    try {
      created = createKey(db, { name: req.body?.name, ttlDays: req.body?.ttlDays, createdBy: req.user.id });
    } catch (e) {
      if (e.status) return res.status(e.status).json({ code: e.code, error: e.message });
      throw e;
    }
    db.persist();
    // 稽核只記名稱與到期日，不記金鑰與雜湊。
    auditLog(req, 'operator_key_create', { keyName: created.key.name, keyId: created.key.keyId, expiresAt: created.key.expiresAt });
    // 明文只在這一次回應裡出現；之後無論如何都查不到。
    res.status(201).json({ key: keyView(created.key), token: created.token, notice: '金鑰只會顯示這一次，請立即存放到安全的地方。' });
  });

  router.delete('/keys/:id', (req, res) => {
    const key = revokeKey(db, req.params.id);
    if (!key) return res.status(404).json({ error: '找不到這把金鑰' });
    auditLog(req, 'operator_key_revoke', { keyName: key.name, keyId: key.keyId });
    res.json({ key: keyView(key) });
  });

  router.get('/approvals', (req, res) => {
    sweepApprovals(db);
    const list = (db.data.aiOperatorApprovals ?? []).slice().sort((a, b) => (a.status === 'pending') === (b.status === 'pending') ? b.createdAt.localeCompare(a.createdAt) : a.status === 'pending' ? -1 : 1);
    res.json({ pending: pendingApprovalCount(db), approvals: list.slice(0, 100).map(approvalView) });
  });

  const decide = (decision) => asyncHandler(async (req, res) => {
    const out = await decideApproval(db, req.params.id, decision, { admin: req.user, dispatch: ctx, ip: req.ip });
    res.status(out.status).json(out.body);
  });
  router.post('/approvals/:id/approve', decide('approve'));
  router.post('/approvals/:id/reject', decide('reject'));

  router.get('/activity', (_req, res) => {
    res.json({ ...operatorActivity(db), pendingApprovals: pendingApprovalCount(db), keysExpiringSoon: keysExpiringSoon(db), enabled: operatorEnabled() });
  });

  return router;
}
