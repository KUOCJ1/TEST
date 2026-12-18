import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { asyncHandler } from '../lib/helpers.js';
import { classifyUpstream, studentResponse, safeUpstreamError, recordAiSuccess, recordAiFailure } from '../lib/aiStatus.js';

// ── AI 聊天代理（串流至 OpenRouter）──────────────────────────
// 使用者可以影響的欄位（評測摘要）要限制長度與型別：它們會被放進 system prompt。
const clip = (v, n = 80) => String(v ?? '').slice(0, n);

const MAX_MESSAGES = 30;
const MAX_CONTENT_CHARS = 4000;
const MAX_TOTAL_CHARS = 20000;
const UPSTREAM_TIMEOUT_MS = 90 * 1000;

/** 只接受 user／assistant 角色的純文字訊息（不能自帶 system 訊息去改寫小幫手的行為）。 */
export function validateChatMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) return false;
  let total = 0;
  for (const m of messages) {
    if (!m || typeof m !== 'object' || (m.role !== 'user' && m.role !== 'assistant')) return false;
    if (typeof m.content !== 'string' || !m.content.trim() || m.content.length > MAX_CONTENT_CHARS) return false;
    total += m.content.length;
  }
  return total <= MAX_TOTAL_CHARS;
}

function buildChatSystemPrompt(user, context) {
  const base = '你是「評測小幫手」，為榕光評測平台提供智慧助理服務。以繁體中文回應，語氣親切專業，回答簡潔有重點。';
  const roleCtx = {
    admin: '你正在服務管理員，可解釋整體統計、分析填答趨勢。',
    coach: '你正在服務教練，協助撰寫學員評語與精進建議，以學員資料為依據。',
    user:  '你正在服務學員，協助解讀評測結果、了解構面意義、規劃學習方向。',
  }[user.role] ?? '';

  let resultCtx = '';
  if (context?.result) {
    const r = context.result;
    const dims = Array.isArray(r.dimensions)
      ? r.dimensions.slice(0, 20).map((d) => `${clip(d.subtitle)} ${clip(d.score, 8)}/${clip(d.max, 8)}`).join('、')
      : '';
    resultCtx = `\n\n【本次評測結果】\n評量：${clip(r.assessmentName)} | 總分：${clip(r.total, 8)}/${clip(r.maxScore, 8)}（${clip(r.percent, 6)}%）| 等級：${clip(r.level?.badge)}\n最強構面：${clip(r.strongest?.subtitle)} | 優先加強：${clip(r.weakest?.subtitle)}\n各構面：${dims}`;
  }
  return `${base}\n\n${roleCtx}${resultCtx}`;
}

/** @param {{requireAuth}} deps */
export function createChatRouter({ requireAuth, db = null }) {
  const router = Router();

  // Rate limit for AI chat — 20 messages per minute per IP.
  // Created fresh per router instance (not module-level) so each createApp()
  // call — notably each test's own app — gets an independent counter.
  const chatLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { code: 'RATE_LIMIT', error: '請求過於頻繁，請稍後再試。' },
  });

  // 每位使用者每日額度：註冊免審，只靠「每 IP 每分鐘」擋不住用大量帳號燒 AI 額度。
  // 記憶體內計數（重啟歸零，單機足夠）；管理員額度較高。可用 CHAT_DAILY_LIMIT 調整。
  const dailyLimit = Number(process.env.CHAT_DAILY_LIMIT) || 100;
  const daily = new Map();
  const today = () => new Date().toISOString().slice(0, 10);
  function takeQuota(user) {
    const day = today();
    const e = daily.get(user.id);
    const used = e && e.day === day ? e.count : 0;
    const limit = user.role === 'admin' ? dailyLimit * 5 : dailyLimit;
    if (used >= limit) return false;
    daily.set(user.id, { day, count: used + 1 });
    if (daily.size > 5000) for (const [k, v] of daily) if (v.day !== day) daily.delete(k);
    return true;
  }

  router.post('/chat', requireAuth, chatLimiter, asyncHandler(async (req, res) => {
    // 學員可在個人設定關掉 AI 小幫手；關閉後伺服器也拒絕，避免只靠前端隱藏。
    if (req.user?.preferences?.aiAssistant === false) {
      return res.status(403).json({ code: 'AI_ASSISTANT_OFF', error: '你已在個人設定關閉 AI 小幫手。' });
    }
    const { messages = [], context = {} } = req.body ?? {};
    if (!validateChatMessages(messages)) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: '訊息格式錯誤，或內容太長（每則最多 4000 字）' });
    }
    if (!takeQuota(req.user)) {
      return res.status(429).json({ code: 'CHAT_DAILY_LIMIT', error: '今天的 AI 小幫手使用次數已達上限，請明天再試。' });
    }

    const model = process.env.OPENROUTER_MODEL || 'deepseek/deepseek-v4-flash';
    // 失敗統一在這裡記錄（日誌、管理後台狀態）並回給學員白話訊息；原因（金鑰、額度、模型…）只留在日誌與狀態頁。
    const fail = (kind, extra = {}) => {
      recordAiFailure(db, { kind, model, ...extra });
      const r = studentResponse(kind);
      return res.status(r.http).json(r.body);
    };
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) return fail('not_configured', { hint: '伺服器沒有 OPENROUTER_API_KEY（檢查 server/.env 並重啟服務）' });

    // 上游逾時，且使用者關掉頁面（連線中斷）時一併中止，不再空燒額度。
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    res.on('close', () => { if (!res.writableEnded) controller.abort(); });
    let orRes;
    try {
      orRes = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      signal: controller.signal,
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.APP_URL || 'https://assess.rong-rise.com',
        'X-Title': 'AI Assessment Platform',
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: buildChatSystemPrompt(req.user, context) },
          ...messages.map((m) => ({ role: m.role, content: m.content })),
        ],
        stream: true,
        max_tokens: 1024,
      }),
    });
    } catch (err) {
      clearTimeout(timer);
      if (controller.signal.aborted) {
        // 使用者自己關掉頁面也會走到這裡；那不是上游問題，不記錄。
        if (!res.writableEnded && res.destroyed) return undefined;
        return fail('timeout', { hint: `${UPSTREAM_TIMEOUT_MS / 1000} 秒內沒有回應` });
      }
      return fail('network', { upstream: { code: err?.name ?? null, message: String(err?.message ?? '').slice(0, 200) }, hint: '連不到 OpenRouter（檢查伺服器對外網路）' });
    }

    if (!orRes.ok) {
      clearTimeout(timer);
      const upstream = safeUpstreamError(await orRes.json().catch(() => ({})));
      const { kind, hint } = classifyUpstream(orRes.status);
      return fail(kind, { status: orRes.status, upstream, hint });
    }
    recordAiSuccess(db, { status: orRes.status, model });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    try {
      for await (const chunk of orRes.body) {
        res.write(chunk);
      }
    } catch (err) {
      // 串流中途斷線或逾時：結束回應即可（前端會用已收到的部分），不要讓例外往外冒。
      console.error('[chat] stream interrupted', err?.name ?? err?.message);
    } finally {
      clearTimeout(timer);
      res.end();
    }
  }));

  return router;
}
