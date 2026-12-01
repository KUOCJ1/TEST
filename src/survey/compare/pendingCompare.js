// 點了同事的對照連結（?compare=碼）但還沒登入或還沒做 DISC：先記在這台瀏覽器，
// 做完 DISC、看到結果頁的對照區塊時自動接受（見 StyleComparePanel）。
const KEY = 'aiassess_pending_compare';

export function readPendingCompare() {
  try { return window.localStorage.getItem(KEY) || null; } catch { return null; }
}
export function savePendingCompare(code) {
  try { window.localStorage.setItem(KEY, code); } catch { /* 無痕或封鎖儲存時略過 */ }
}
export function clearPendingCompare() {
  try { window.localStorage.removeItem(KEY); } catch { /* 略過 */ }
}
