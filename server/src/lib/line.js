// LINE 官方帳號（Messaging API）通道：提醒信的另一條路。
//
// 預設停用：只有同時設定 LINE_CHANNEL_ACCESS_TOKEN 與 LINE_CHANNEL_SECRET 才啟用，沒設定時
// 整個功能（個人設定的綁定區塊、推播）都不出現，和 SMTP 未設定時一樣優雅降級。
// 正式啟用前必須先升版隱私權政策：LINE 是第三方，會收到「這位學員的 LINE 帳號＋提醒文字」。
//
// 綁定流程（不用 LINE Login，不需要第二個 OAuth 應用）：
//   1. 學員在個人設定按「產生綁定碼」→ 伺服器產生 8 碼一次性綁定碼（10 分鐘內有效）。
//   2. 學員把綁定碼傳給官方帳號 → LINE 呼叫 webhook → 驗簽後比對綁定碼 → 記下 LINE userId。
//   3. 之後提醒優先走 LINE（沒綁定才寄 Email）；學員可隨時解除，解除即刪除 userId。
import crypto from 'node:crypto';

export function isLineConfigured() {
  return Boolean(process.env.LINE_CHANNEL_ACCESS_TOKEN && process.env.LINE_CHANNEL_SECRET);
}

/** 驗證 LINE webhook 簽章：HMAC-SHA256(channel secret, 原始 body)，base64。 */
export function verifyLineSignature(rawBody, signature, secret = process.env.LINE_CHANNEL_SECRET) {
  if (!secret || !signature || !rawBody) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  let given;
  try { given = Buffer.from(String(signature), 'base64'); } catch { return false; }
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

async function callLine(path, body, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(`https://api.line.me/v2/bot/message/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.LINE_CHANNEL_ACCESS_TOKEN}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) return { ok: true };
    // 封鎖官方帳號或已退出好友：呼叫端會據此解除綁定，不再重試。
    return { ok: false, code: res.status === 400 || res.status === 403 ? 'UNREACHABLE' : 'SEND_ERROR', status: res.status };
  } catch (e) {
    return { ok: false, code: 'SEND_ERROR', error: e?.message };
  }
}

/** 推播一則文字訊息給已綁定的 LINE 使用者。 */
export async function pushLine(lineUserId, text, { fetchImpl } = {}) {
  if (!isLineConfigured()) return { ok: false, code: 'CONFIG_ERROR' };
  return callLine('push', { to: lineUserId, messages: [{ type: 'text', text: String(text).slice(0, 4500) }] }, fetchImpl);
}

/** 回覆 webhook 事件（綁定成功／失敗的說明）。 */
export async function replyLine(replyToken, text, { fetchImpl } = {}) {
  if (!isLineConfigured() || !replyToken) return { ok: false, code: 'CONFIG_ERROR' };
  return callLine('reply', { replyToken, messages: [{ type: 'text', text }] }, fetchImpl);
}

export const LINK_CODE_TTL_MS = 10 * 60 * 1000;
// 去掉容易看錯的字元（0/O、1/I）。
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newLinkCode() {
  return Array.from(crypto.randomBytes(8), (b) => ALPHABET[b % ALPHABET.length]).join('');
}
