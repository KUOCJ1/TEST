// AI 小幫手（OpenRouter）的錯誤分流與「最近一次呼叫」紀錄。
//
// - 學員只會看到兩種白話訊息：一般無法使用（503 AI_UNAVAILABLE），或人多請稍後（429 AI_RATE_LIMIT）。
//   金鑰失效、額度不足、模型不存在這類要管理員處理的細節只寫進日誌與管理後台，不回給學員。
// - 只記狀態碼、上游錯誤代碼、時間與分類，不記金鑰、不記對話內容（對話只存在使用者瀏覽器）。
// - 最近一次成功／失敗存在 systemStatus 集合（id: aiChat），重啟後還在；成功很頻繁，所以成功最多每 5 分鐘寫一次資料庫。

const STATUS_ID = 'aiChat';
const SUCCESS_PERSIST_MS = 5 * 60 * 1000;

export const STUDENT_MESSAGE = {
  unavailable: '小幫手暫時無法使用，請稍後再試。',
  busy: '目前使用人數較多，請稍後再試。',
};

/** 日誌與狀態頁用的分類：看一眼就知道是金鑰、額度、模型、限流、上游故障、逾時還是網路。 */
export function classifyUpstream(status) {
  if (status === 401 || status === 403) return { kind: 'auth', hint: '金鑰無效、被撤銷或沒有權限（檢查 server/.env 的 OPENROUTER_API_KEY）' };
  if (status === 402) return { kind: 'credits', hint: 'OpenRouter 帳戶額度不足（到 OpenRouter 後台加值或調高額度上限）' };
  if (status === 404) return { kind: 'model', hint: '模型名稱不存在或無權限（檢查 OPENROUTER_MODEL）' };
  if (status === 429) return { kind: 'rate_limit', hint: '上游限流，通常稍後自動恢復' };
  if (status >= 500) return { kind: 'upstream', hint: 'OpenRouter 或模型供應商暫時故障' };
  return { kind: 'other', hint: `非預期的上游回應（HTTP ${status}）` };
}

/** 給學員的回應：429 → 429 AI_RATE_LIMIT；其餘一律 503 AI_UNAVAILABLE，不洩漏原因。 */
export function studentResponse(kind) {
  if (kind === 'rate_limit') return { http: 429, body: { code: 'AI_RATE_LIMIT', error: STUDENT_MESSAGE.busy } };
  return { http: 503, body: { code: 'AI_UNAVAILABLE', error: STUDENT_MESSAGE.unavailable } };
}

/** 上游錯誤內容只留代碼與短訊息，並遮掉任何長得像金鑰的字串。 */
export function safeUpstreamError(body) {
  const e = body?.error;
  const scrub = (s) => String(s ?? '').replace(/sk-[A-Za-z0-9_-]{6,}/g, 'sk-***').replace(/Bearer\s+\S+/gi, 'Bearer ***').slice(0, 200);
  if (e && typeof e === 'object') return { code: e.code == null ? null : scrub(e.code), message: scrub(e.message) || null };
  return { code: null, message: typeof e === 'string' ? scrub(e) : null };
}

const mem = { lastPersistedSuccessAt: 0 };

function record(db, patch) {
  if (!db) return;
  const list = (db.data.systemStatus ??= []);
  let rec = list.find((s) => s.id === STATUS_ID);
  if (!rec) { rec = { id: STATUS_ID }; list.push(rec); }
  Object.assign(rec, patch);
}

export function recordAiSuccess(db, { status = 200, model = null, source = 'chat', now = Date.now() } = {}) {
  if (!db) return;
  const rec = (db.data.systemStatus ?? []).find((s) => s.id === STATUS_ID);
  const needPersist = !rec?.lastSuccess || now - mem.lastPersistedSuccessAt > SUCCESS_PERSIST_MS || Boolean(rec?.consecutiveFailures);
  record(db, { lastSuccess: { at: new Date(now).toISOString(), status, model, source }, consecutiveFailures: 0 });
  if (needPersist) { mem.lastPersistedSuccessAt = now; db.persist(); }
}

/**
 * 記錄一次失敗並寫一行結構化日誌（401／402／404／429／5xx 分開看得到）。
 * @param {{status?:number|null, kind:string, upstream?:{code,message}|null, model?:string|null, source?:string, hint?:string}} f
 */
export function recordAiFailure(db, f, now = Date.now()) {
  const at = new Date(now).toISOString();
  const entry = { at, status: f.status ?? null, kind: f.kind, upstreamCode: f.upstream?.code ?? null, upstreamMessage: f.upstream?.message ?? null, model: f.model ?? null, source: f.source ?? 'chat' };
  console.error(`[ai-chat] 上游失敗 ${JSON.stringify(entry)}`);
  if (!db) return;
  const rec = (db.data.systemStatus ?? []).find((s) => s.id === STATUS_ID);
  record(db, { lastFailure: { ...entry, hint: f.hint ?? null }, consecutiveFailures: (rec?.consecutiveFailures ?? 0) + 1 });
  db.persist();
}

/** 管理後台用：不含金鑰，只有有沒有設定、模型名稱與最近一次結果。 */
export function aiStatusView(db) {
  const rec = (db.data.systemStatus ?? []).find((s) => s.id === STATUS_ID) ?? {};
  return {
    configured: Boolean(process.env.OPENROUTER_API_KEY),
    model: process.env.OPENROUTER_MODEL || 'deepseek/deepseek-v4-flash',
    lastSuccess: rec.lastSuccess ?? null,
    lastFailure: rec.lastFailure ?? null,
    consecutiveFailures: rec.consecutiveFailures ?? 0,
  };
}

/** 管理員按「測試連線」：送一則最短的請求（max_tokens 5），結果同樣記錄。 */
export async function pingOpenRouter(db, { fetchImpl = fetch } = {}) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  const model = process.env.OPENROUTER_MODEL || 'deepseek/deepseek-v4-flash';
  if (!apiKey) {
    recordAiFailure(db, { status: null, kind: 'not_configured', model, source: 'test', hint: '伺服器沒有 OPENROUTER_API_KEY' });
    return { ok: false, kind: 'not_configured' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetchImpl('https://openrouter.ai/api/v1/chat/completions', {
      signal: controller.signal,
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'HTTP-Referer': process.env.APP_URL || 'https://assess.rong-rise.com', 'X-Title': 'AI Assessment Platform' },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: 'hi' }], max_tokens: 5 }),
    });
    if (res.ok) { recordAiSuccess(db, { status: res.status, model, source: 'test' }); return { ok: true, status: res.status }; }
    const upstream = safeUpstreamError(await res.json().catch(() => ({})));
    const { kind, hint } = classifyUpstream(res.status);
    recordAiFailure(db, { status: res.status, kind, upstream, model, source: 'test', hint });
    return { ok: false, status: res.status, kind };
  } catch (err) {
    const kind = controller.signal.aborted ? 'timeout' : 'network';
    recordAiFailure(db, { status: null, kind, upstream: { code: err?.name ?? null, message: String(err?.message ?? '').slice(0, 200) }, model, source: 'test', hint: kind === 'timeout' ? '20 秒內沒有回應' : '連不到 OpenRouter（檢查伺服器對外網路）' });
    return { ok: false, kind };
  } finally {
    clearTimeout(timer);
  }
}
