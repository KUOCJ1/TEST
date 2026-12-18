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

/**
 * 處理一次忘記密碼的要求。
 * @returns {Promise<{status:'sent'|'skipped'|'mail_not_configured'|'send_failed'}>}
 *   'skipped'＝沒有這個帳號、已停用、申請刪除中或冷卻中——對外都當作成功回應。
 */
export async function requestPasswordReset(db, email, { now = Date.now(), send = sendMail, configured = isMailConfigured() } = {}) {
  if (!configured) return { status: 'mail_not_configured' };
  const norm = String(email ?? '').trim().toLowerCase();
  const user = db.data.users.find((u) => u.email === norm);
  if (!user || user.disabled || user.deletionScheduledFor) return { status: 'skipped' };
  const last = user.resetSentAt ? new Date(user.resetSentAt).getTime() : 0;
  if (now - last < RESET_COOLDOWN_MS) return { status: 'skipped' };
  const token = randomBytes(24).toString('hex');
  const res = await send(buildResetMail(user, token));
  if (!res?.ok) return { status: 'send_failed' };
  // 寄出成功才記錄權杖：寄失敗時不留下一個沒人拿得到的權杖，也不啟動冷卻。
  user.resetTokenHash = hashToken(token);
  user.resetTokenExpires = now + RESET_TTL_MS;
  user.resetSentAt = new Date(now).toISOString();
  db.persist();
  return { status: 'sent' };
}
