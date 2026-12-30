// 提醒中樞：所有「自動提醒」共用的上限與通道選擇。
//
// 規則（2026-12 決策）：
//  - 每位學員每 7 天最多收到 1 則自動提醒（Email 或 LINE 合計）。超過上限就延後：回傳 { ok:false, deferred:true }，
//    各個提醒的既有邏輯會把它當成「寄失敗」——不記已寄、下次排程再試，所以不會漏、也不會一次補寄一堆。
//  - 排程順序就是優先順序（server.js）：越前面的提醒越先用掉本週額度。
//  - 通道：已綁定 LINE 且 LINE 已設定 → 走 LINE；LINE 推播失敗（對方封鎖）→ 解除綁定、本次改寄 Email。
//  - 不受上限限制的是「交易型」通知：教練新評語、會後反思提醒、教練手動寄的催交信。
//  - 只記「寄過什麼類型、何時」（reminderLog），不存信件內容。
import { randomUUID } from 'node:crypto';
import { sendMail, isMailConfigured } from './mailer.js';
import { pushLine, isLineConfigured } from './line.js';

export const REMINDER_CAP_MS = 7 * 24 * 60 * 60 * 1000;

const log = (db) => (db.data.reminderLog ??= []);

export function lastReminderAt(db, userId) {
  let last = 0;
  for (const r of log(db)) {
    if (r.userId !== userId) continue;
    const t = new Date(r.at).getTime();
    if (t > last) last = t;
  }
  return last;
}

export const isCapped = (db, userId, now = Date.now()) => now - lastReminderAt(db, userId) < REMINDER_CAP_MS;

/** 保留最近 90 天的紀錄，避免無限長大。 */
export function pruneReminderLog(db, now = Date.now()) {
  const keep = log(db).filter((r) => now - new Date(r.at).getTime() < 90 * 24 * 60 * 60 * 1000);
  if (keep.length !== log(db).length) { db.data.reminderLog = keep; db.persist(); }
}

/** 信件文字轉成 LINE 的短訊息：標題＋內文第二段起到連結，去掉信尾的退訂說明。 */
function toLineText({ subject, text }) {
  const body = String(text).split('\n').filter((l) => !/^（不想再收到/.test(l)).join('\n').trim();
  return `${subject}\n\n${body}`;
}

/**
 * 產生「有上限、會選通道」的寄送函式，給各個提醒當 `send` 參數用。
 * capped=false：交易型通知（主管手動提醒、計畫送出／確認），不受也不佔每週上限。
 * @param {object} db
 * @param {{kind:string, capped?:boolean, now?:number, send?:Function, pushImpl?:Function, mailConfigured?:boolean, lineConfigured?:boolean}} opts
 */
export function createReminderSender(db, { kind, ref = null, capped = true, now = Date.now(), send = sendMail, pushImpl = pushLine, mailConfigured = isMailConfigured(), lineConfigured = isLineConfigured() } = {}) {
  return async (rawMessage) => {
    const { ref: messageRef, ...message } = rawMessage;
    const user = (db.data.users ?? []).find((u) => u.email && u.email === message.to);
    if (user?.deletionScheduledFor) return { ok: false, code: 'DELETION_PENDING' }; // 申請刪除帳號的等待期間不寄
    if (capped && user && isCapped(db, user.id, now)) return { ok: false, deferred: true, code: 'WEEKLY_CAP' };

    const record = (channel) => {
      if (!user || !capped) return; // 交易型通知不佔每週額度
      log(db).push({ id: randomUUID(), userId: user.id, kind, ref: messageRef ?? ref, channel, at: new Date(now).toISOString() });
      db.persist();
    };

    if (user?.line?.userId && lineConfigured) {
      const res = await pushImpl(user.line.userId, toLineText(message));
      if (res.ok) { record('line'); return { ok: true, channel: 'line' }; }
      if (res.code === 'UNREACHABLE') { delete user.line; db.persist(); } // 對方封鎖或退出好友：解除綁定，改寄 Email
    }
    if (!mailConfigured) return { ok: false, code: 'CONFIG_ERROR' };
    const res = await send(message);
    if (res.ok) record('email');
    return res;
  };
}

export const isReminderChannelConfigured = () => isMailConfigured() || isLineConfigured();

/** 給各個提醒用的工廠：createSender('goal-nudge') → 有上限、會選通道的 send 函式。 */
export const senderFactory = (db, opts = {}) => (kind, extra = {}) => createReminderSender(db, { ...opts, ...extra, kind });

/** 某個班級自動提醒的彙總（只有次數，沒有名單）給教練看。 */
/** Sprint T5：每個階段已自動提醒幾次（只有次數；ref 是「班:stage:階段:節點」）。 */
export function stageReminderCounts(db, group) {
  const out = {};
  for (const r of log(db)) {
    if (r.kind !== 'group-deadline' || !r.ref) continue;
    const m = String(r.ref).match(new RegExp(`^${group.id}:stage:(.+):(end-3|end-1|end\\+2)$`));
    if (m) out[m[1]] = (out[m[1]] ?? 0) + 1;
  }
  return out;
}

export function groupReminderSummary(db, group) {
  const entries = log(db).filter((r) => r.kind === 'group-deadline' && r.ref && String(r.ref).startsWith(`${group.id}:`));
  const last = entries.reduce((m, r) => (r.at > m ? r.at : m), '');
  return { enabled: group.autoRemind === true, sent: entries.length, lastAt: last || null };
}
