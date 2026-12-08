import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { auditLog, asyncHandler } from '../lib/helpers.js';
import { isLineConfigured, verifyLineSignature, replyLine, newLinkCode, LINK_CODE_TTL_MS } from '../lib/line.js';

// LINE 提醒綁定（預設停用，見 lib/line.js）。
//   GET    /api/me/line        綁定狀態與功能是否啟用
//   POST   /api/me/line/code   產生一次性綁定碼（10 分鐘）
//   DELETE /api/me/line        解除綁定（刪除 LINE userId）
//   POST   /api/line/webhook   LINE 呼叫：驗簽後處理「傳綁定碼」與「封鎖官方帳號」
export function createLineRouter({ db, requireAuth, fetchImpl }) {
  const router = Router();
  const codes = () => (db.data.lineLinkCodes ??= []);
  const prune = (now = Date.now()) => { db.data.lineLinkCodes = codes().filter((c) => c.expiresAt > now); };
  const codeLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: process.env.AUTH_RATE_LIMIT ? Number(process.env.AUTH_RATE_LIMIT) : 10, standardHeaders: true, legacyHeaders: false, message: { code: 'RATE_LIMIT', error: '請求過於頻繁，請稍後再試' } });

  router.get('/me/line', requireAuth, (req, res) => {
    res.json({ enabled: isLineConfigured(), linked: Boolean(req.user.line?.userId), linkedAt: req.user.line?.linkedAt ?? null });
  });

  router.post('/me/line/code', requireAuth, codeLimit, (req, res) => {
    if (!isLineConfigured()) return res.status(503).json({ code: 'LINE_DISABLED', error: 'LINE 提醒尚未開放' });
    prune();
    db.data.lineLinkCodes = codes().filter((c) => c.userId !== req.user.id); // 每人同時只有一組
    const code = newLinkCode();
    codes().push({ code, userId: req.user.id, expiresAt: Date.now() + LINK_CODE_TTL_MS });
    db.persist();
    res.json({ code, expiresInSeconds: LINK_CODE_TTL_MS / 1000 });
  });

  router.delete('/me/line', requireAuth, (req, res) => {
    if (req.user.line) {
      delete req.user.line;
      db.persist();
      auditLog(req, 'unlink_line');
    }
    res.json({ ok: true });
  });

  router.post('/line/webhook', asyncHandler(async (req, res) => {
    if (!isLineConfigured()) return res.status(404).end();
    if (!verifyLineSignature(req.rawBody, req.get('x-line-signature'))) return res.status(401).end();
    const events = Array.isArray(req.body?.events) ? req.body.events : [];
    for (const ev of events) {
      const lineUserId = ev?.source?.userId;
      if (!lineUserId || typeof lineUserId !== 'string') continue;
      if (ev.type === 'unfollow') {
        for (const u of db.data.users) if (u.line?.userId === lineUserId) delete u.line;
        db.persist();
      } else if (ev.type === 'message' && ev.message?.type === 'text') {
        prune();
        const text = String(ev.message.text ?? '').trim().toUpperCase();
        const entry = codes().find((c) => c.code === text);
        if (!entry) {
          // LINE_REPLY_UNKNOWN=0：改由真人在 OA Manager 回覆，webhook 不再自動回提示
          if (process.env.LINE_REPLY_UNKNOWN === '0') continue;
          await replyLine(ev.replyToken, '請到評測平台「個人設定 → LINE 提醒」按「產生綁定碼」，再把 8 碼綁定碼傳給我就能完成綁定。', { fetchImpl });
          continue;
        }
        const user = db.data.users.find((u) => u.id === entry.userId);
        db.data.lineLinkCodes = codes().filter((c) => c !== entry); // 一次性
        if (!user || user.disabled) continue;
        for (const u of db.data.users) if (u.id !== user.id && u.line?.userId === lineUserId) delete u.line; // 一個 LINE 帳號只綁一個平台帳號
        user.line = { userId: lineUserId, linkedAt: new Date().toISOString() };
        db.persist();
        await replyLine(ev.replyToken, `綁定完成！之後的學習提醒會傳到這裡（每週最多 1 則）。要停止，到平台「個人設定」解除綁定即可。`, { fetchImpl });
      }
    }
    res.json({ ok: true });
  }));

  return router;
}
