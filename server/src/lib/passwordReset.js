// 自助忘記密碼（Sprint 53）：輸入 Email → 寄重設連結（1 小時內有效、只能用一次）→ 設新密碼。
// 與管理員產生的重設連結（routes/admin.js，24 小時）共用同一組欄位與 /auth/reset-password。
// 不洩漏「這個 Email 有沒有註冊」：不論有沒有帳號，對外回應一樣；同一帳號 60 秒內只寄一次。
import { randomBytes } from 'node:crypto';
import { hashToken } from './helpers.js';
import { isMailConfigured, sendMail, appBaseUrl } from './mailer.js';

export const RESET_TTL_MS = 60 * 60 * 1000;
export const RESET_COOLDOWN_MS = 60 * 1000;

export const resetLink = (token) => `${appBaseUrl()}/?reset=${encodeURIComponent(token)}`;

export function buildResetMail(user, token) {
  return {
    to: user.email,
    subject: '重設你的榕光評測密碼',
    text: [
      `${user.name || ''} 你好：`,
      '',
      '我們收到重設密碼的要求。請在 1 小時內點下面的連結設定新密碼：',
      resetLink(token),
      '',
      '如果不是你本人操作，請忽略這封信，你的密碼不會改變。',
      '',
      '需要協助？請寫信到 info@rong-rise.com。',
    ].join('\n'),
  };
}

/** Google 登入、沒有密碼的帳號按了「忘記密碼」：不寄重設連結，改告訴他怎麼登入（回應畫面與一般帳號相同）。 */
export function buildGoogleOnlyMail(user) {
  return {
    to: user.email,
    subject: '你的榕光評測帳號是用 Google 登入的',
    text: [
      `${user.name || ''} 你好：`,
      '',
      '我們收到這個 Email 重設密碼的要求。不過這個帳號是用 Google 登入的，沒有設定密碼，所以不需要重設。',
      '',
      `請回到登入頁，按「使用 Google 帳號繼續」就能登入：${appBaseUrl()}/login`,
      '',
      '如果想同時能用 Email 和密碼登入，登入後到「個人設定 → 變更密碼」按「設定密碼」即可。',
      '如果不是你本人操作，請忽略這封信，你的帳號不會有任何變動。',
      '',
      '需要協助？請寫信到 info@rong-rise.com。',
    ].join('\n'),
  };
}

/** 已登入的 Google 帳號要自己設定密碼：寄一封帶連結的信（1 小時內有效），點連結後設定。 */
export function buildSetPasswordMail(user, token) {
  return {
    to: user.email,
    subject: '設定你的榕光評測密碼',
    text: [
      `${user.name || ''} 你好：`,
      '',
      '你在個人設定按了「設定密碼」。請在 1 小時內點下面的連結，設定一組密碼（之後可以用 Email 和密碼登入，Google 登入一樣能用）：',
      resetLink(token),
      '',
      '如果不是你本人操作，請忽略這封信，你的帳號不會有任何變動。',
      '',
      '需要協助？請寫信到 info@rong-rise.com。',
    ].join('\n'),
  };
}

/**
 * 處理一次忘記密碼的要求。
 * @returns {Promise<{status:'sent'|'skipped'|'mail_not_configured'|'send_failed'}>}
 *   'skipped'＝沒有這個帳號、已停用、申請刪除中或冷卻中——對外都當作成功回應。
 */
export async function requestPasswordReset(db, email, { now = Date.now(), send = sendMail, configured = isMailConfigured(), purpose = 'reset' } = {}) {
  if (!configured) return { status: 'mail_not_configured' };
  const norm = String(email ?? '').trim().toLowerCase();
  const user = db.data.users.find((u) => u.email === norm);
  if (!user || user.disabled || user.deletionScheduledFor) return { status: 'skipped' };
  const last = user.resetSentAt ? new Date(user.resetSentAt).getTime() : 0;
  if (now - last < RESET_COOLDOWN_MS) return { status: 'skipped' };
  // Google 登入、沒有密碼的帳號：自己在忘記密碼頁按送出時，不寄重設連結，改寄「你是用 Google 登入的」。
  // （purpose='set-password' 是已登入的本人在個人設定按「設定密碼」，才寄帶連結的信。）
  if (purpose === 'reset' && user.googleSub && !user.passwordHash) {
    const r = await send(buildGoogleOnlyMail(user));
    if (!r?.ok) return { status: 'send_failed' };
    user.resetSentAt = new Date(now).toISOString();
    db.persist();
    return { status: 'sent' };
  }
  const token = randomBytes(24).toString('hex');
  const res = await send(purpose === 'set-password' ? buildSetPasswordMail(user, token) : buildResetMail(user, token));
  if (!res?.ok) return { status: 'send_failed' };
  // 寄出成功才記錄權杖：寄失敗時不留下一個沒人拿得到的權杖，也不啟動冷卻。
  user.resetTokenHash = hashToken(token);
  user.resetTokenExpires = now + RESET_TTL_MS;
  user.resetSentAt = new Date(now).toISOString();
  db.persist();
  return { status: 'sent' };
}

/**
 * 排進背景處理，呼叫端馬上回應（Sprint 53 B4）：不論有沒有這個帳號、是否在冷卻中，對外的回應時間都一樣，
 * 不能用「回應比較慢＝有在寄信＝有帳號」來探測誰有註冊。寄信失敗只記在伺服器日誌。
 * 回傳的 done 給測試等待用；正式路由不等它。
 */
export function queuePasswordReset(db, email, opts = {}) {
  const done = Promise.resolve()
    .then(() => requestPasswordReset(db, email, opts))
    .then((out) => {
      if (out.status === 'send_failed') console.error('[forgot-password] 寄信失敗');
      return out;
    })
    .catch((err) => {
      console.error('[forgot-password] 處理失敗', err?.message ?? err);
      return { status: 'send_failed' };
    });
  return { done };
}
