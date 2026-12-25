// 寄信失敗紀錄（D1 管理員工作台）。只記「什麼時候、什麼錯誤」，不記收件人與信件內容——
// 這份紀錄只是讓管理員知道「寄信最近有沒有壞」，不該變成另一份個人資料。
// 只記 SMTP 真的送出失敗（SEND_ERROR）；沒設定寄信（CONFIG_ERROR）是另一種狀態，工作台另外顯示。
// 保留 30 天（lib/retention.js 清理）。
import { randomUUID } from 'node:crypto';
const DAY = 86400000;
export const MAIL_FAILURE_RETENTION_DAYS = 30;
const MAX_KEPT = 500;

/** 去掉錯誤訊息裡可能帶到的 Email 位址，再截短。 */
export function scrubError(msg) {
  return String(msg ?? '').replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '（Email）').slice(0, 200);
}

export function recordMailFailure(db, result, now = Date.now()) {
  if (!result || result.ok || result.code !== 'SEND_ERROR') return false;
  const list = (db.data.mailFailures ??= []);
  list.push({ id: randomUUID(), at: new Date(now).toISOString(), error: scrubError(result.error) });
  if (list.length > MAX_KEPT) db.data.mailFailures = list.slice(-MAX_KEPT);
  db.persist();
  return true;
}

export function mailFailureSummary(db, now = Date.now()) {
  const recent = (db.data.mailFailures ?? []).filter((f) => now - Date.parse(f.at) <= 7 * DAY);
  const last = recent[recent.length - 1] ?? null;
  return { last7d: recent.length, lastAt: last?.at ?? null, lastError: last?.error ?? null };
}
