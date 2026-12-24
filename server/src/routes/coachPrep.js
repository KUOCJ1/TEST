import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { asyncHandler, auditLog } from '../lib/helpers.js';
import { requireFeature } from '../lib/features.js';
import { isArchived, archivedConflict } from '../lib/groupArchive.js';
import { isRetiredAssessment } from '../lib/retired.js';
import { classifyUpstream, studentResponse, safeUpstreamError, recordAiSuccess, recordAiFailure } from '../lib/aiStatus.js';
import { PREP_EXCLUDED, parsePrep, prepMessages, prepPayload, topicProblem } from '../lib/coachPrep.js';

// 學員關閉 AI、或結果沒有構面分數，回應完全相同：教練不能從狀態、代碼或文字看出是學員關閉的。
const PREP_UNAVAILABLE = { code: 'PREP_UNAVAILABLE', error: '這位學員目前無法產生備課草稿，請改用上方的帶人指南。' };
const TIMEOUT_MS = 60 * 1000;

/** 教練備課助手（S2，COACH_PREP_ENABLED）。草稿只回給教練，不存在伺服器、不傳給學員。 */
export function createCoachPrepRouter({ db, requireAuth, requireCoach, takeQuota }) {
  const router = Router();
  const limiter = rateLimit({ windowMs: 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, message: { code: 'RATE_LIMIT', error: '請求過於頻繁，請稍後再試。' } });

  router.post('/coach/groups/:id/prep', requireFeature('coachPrep'), requireAuth, requireCoach, limiter, asyncHandler(async (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group || (req.user.role !== 'admin' && group.coachId !== req.user.id)) return res.status(403).json({ error: '無權限' });
    if (isArchived(group)) return archivedConflict(res);
    const sub = db.data.submissions.find((s) => s.id === req.body?.submissionId);
    const assessmentId = sub?.assessmentId ?? 'ai-competency';
    // 只收「這個班、這份評量、班上成員的自評」；舊資料沒有 groupId 時用成員名單判斷（和班級詳情同一套）。
    const inGroup = sub && (sub.raterType ?? 'self') === 'self' && !sub.surveyGroupId
      && (group.memberIds ?? []).includes(sub.userId)
      && (sub.groupId ? sub.groupId === group.id : assessmentId === (group.assessmentId ?? 'ai-competency'));
    if (!inGroup) return res.status(404).json({ error: '找不到這筆自評' });
    if (PREP_EXCLUDED.has(assessmentId) || isRetiredAssessment(db, assessmentId)) return res.status(400).json({ code: 'PREP_NOT_SUPPORTED', error: '這份評量不提供 AI 備課。' });
    const names = (group.memberIds ?? []).map((id) => db.data.users.find((u) => u.id === id)?.name);
    const topic = req.body?.topic ?? '';
    const problem = topicProblem(topic, names);
    if (problem) return res.status(400).json({ code: 'INVALID_TOPIC', error: problem });
    if (req.user.preferences?.aiAssistant === false) return res.status(403).json({ code: 'AI_ASSISTANT_OFF', error: '您已在個人設定關閉 AI 小幫手。' });
    // 學員關閉了 AI：他的評測摘要也不送給 AI。
    if (db.data.users.find((u) => u.id === sub.userId)?.preferences?.aiAssistant === false) {
      return res.status(409).json(PREP_UNAVAILABLE);
    }

    const payload = prepPayload({ assessmentId, assessmentName: db.data.assessments.find((a) => a.id === assessmentId)?.name, result: sub.result, topic });
    if (!payload.dimensions.length) return res.status(409).json(PREP_UNAVAILABLE);
    const model = process.env.OPENROUTER_MODEL || 'deepseek/deepseek-v4-flash';
    const fail = (kind, extra = {}) => {
      recordAiFailure(db, { kind, model, source: 'coach-prep', ...extra });
      const r = studentResponse(kind);
      return res.status(r.http).json({ ...r.body, error: kind === 'rate_limit' ? '目前使用人數較多，請稍後再試。' : 'AI 備課暫時無法使用，請稍後再試。' });
    };
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) return fail('not_configured', { hint: '伺服器沒有 OPENROUTER_API_KEY（檢查 server/.env 並重啟服務）' });

    if (!takeQuota(req.user)) return res.status(429).json({ code: 'CHAT_DAILY_LIMIT', error: '今天的 AI 使用次數已達上限，請明天再試。' });
    let made = false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    res.on('close', () => { if (!res.writableEnded) controller.abort(); });
    try {
      // 內容不合格（格式錯、把風格寫成能力高低）時重試一次。
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST', signal: controller.signal,
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'HTTP-Referer': process.env.APP_URL || 'https://assess.rong-rise.com', 'X-Title': 'AI Assessment Platform' },
          body: JSON.stringify({ model, messages: prepMessages(payload), max_tokens: 1800, temperature: 0.4 }),
        });
        if (!r.ok) {
          const { kind, hint } = classifyUpstream(r.status);
          return fail(kind, { status: r.status, upstream: safeUpstreamError(await r.json().catch(() => ({}))), hint });
        }
        const draft = parsePrep((await r.json().catch(() => null))?.choices?.[0]?.message?.content, payload);
        if (draft) {
          made = true;
          recordAiSuccess(db, { status: r.status, model, source: 'coach-prep' });
          auditLog(req, 'coach_prep_generated', { groupId: group.id, assessmentId }); // 不記主題與內容
          return res.json({ draft });
        }
      }
      return fail('other', { hint: 'AI 回傳的備課草稿格式不合格（已重試一次）' });
    } catch (err) {
      if (controller.signal.aborted) return res.destroyed ? undefined : fail('timeout', { hint: `${TIMEOUT_MS / 1000} 秒內沒有回應` });
      return fail('network', { upstream: { code: err?.name ?? null, message: String(err?.message ?? '').slice(0, 200) }, hint: '連不到 OpenRouter（檢查伺服器對外網路）' });
    } finally { clearTimeout(timer); if (!made) takeQuota.refund?.(req.user); } // 沒產生草稿就不扣
  }));

  return router;
}
