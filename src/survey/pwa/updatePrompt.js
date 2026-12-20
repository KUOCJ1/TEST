// 新版本提示與自動更新（Service Worker）。
//
// 做法：新版 Service Worker 下載好之後先「等待」，不直接換掉，避免使用者作答到一半頁面突然重新載入。
// - 有新版時，畫面角落出現「有新版本」提示，使用者按「立即更新」就換上新版並重新載入。
// - 使用者離開這個分頁或把 App 切到背景時，自動換上新版（頁面看不到，重新載入不會打斷任何操作）。
// - 長時間開著不重新整理的人，也會定時（以及回到分頁時）檢查是否有新版。
//
// 這個檔案不直接 import 'virtual:pwa-register'（那是建置時才有的虛擬模組，測試環境沒有），
// 由 main.jsx 把載入函式傳進來，方便測試。

export const CHECK_INTERVAL_MS = 30 * 60 * 1000; // 開著不動時，每 30 分鐘問一次有沒有新版
export const MIN_CHECK_GAP_MS = 5 * 60 * 1000; // 回到分頁時的檢查，至少間隔 5 分鐘

const listeners = new Set();
let state = { available: false };
let applyFn = null;

export const getUpdateState = () => state;
export function subscribeUpdate(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function setState(next) {
  state = next;
  listeners.forEach((fn) => fn());
}

/** 新版已就緒。apply 會換上新版並重新載入頁面。 */
export function markUpdateAvailable(apply) {
  applyFn = apply;
  setState({ available: true });
}

/** 換上新版。沒有等待中的新版時什麼都不做。 */
export function applyUpdate() {
  if (!applyFn) return false;
  const run = applyFn;
  applyFn = null;
  setState({ available: false });
  try { run(); } catch { /* 換版失敗不影響目前頁面，下次開啟會自動換上 */ }
  return true;
}

/** 測試用：回到初始狀態。 */
export function resetUpdateState() {
  applyFn = null;
  state = { available: false };
  listeners.clear();
}

/** 回到分頁時要不要檢查：離上次檢查夠久才問，避免頻繁切換分頁一直打伺服器。 */
export function shouldCheckNow(lastCheckAt, now) {
  return !lastCheckAt || now - lastCheckAt >= MIN_CHECK_GAP_MS;
}

/** 定時與回到分頁時請瀏覽器檢查 sw.js 有沒有新版；回傳停止函式。 */
export function startUpdateChecks(registration, { doc = document, now = () => Date.now(), setIntervalFn = setInterval, clearIntervalFn = clearInterval } = {}) {
  let last = now();
  const check = () => {
    last = now();
    Promise.resolve(registration.update?.()).catch(() => {});
  };
  const timer = setIntervalFn(check, CHECK_INTERVAL_MS);
  const onVisible = () => {
    if (doc.visibilityState === 'visible' && shouldCheckNow(last, now())) check();
  };
  doc.addEventListener('visibilitychange', onVisible);
  return () => {
    clearIntervalFn(timer);
    doc.removeEventListener('visibilitychange', onVisible);
  };
}

/** 使用者離開分頁／切到背景時，有等待中的新版就自動換上。回傳停止函式。 */
export function autoApplyWhenHidden(doc = document) {
  const onChange = () => {
    if (doc.visibilityState === 'hidden' && state.available) applyUpdate();
  };
  doc.addEventListener('visibilitychange', onChange);
  return () => doc.removeEventListener('visibilitychange', onChange);
}

/**
 * 註冊 Service Worker 並接上更新流程。
 * @param {() => Promise<{registerSW: Function}>} loader main.jsx 傳入 () => import('virtual:pwa-register')
 */
export async function initServiceWorker(loader, { doc = document } = {}) {
  try {
    const { registerSW } = await loader();
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() { markUpdateAvailable(() => updateSW(true)); },
      onRegisteredSW(_url, registration) { if (registration) startUpdateChecks(registration, { doc }); },
    });
    autoApplyWhenHidden(doc);
  } catch {
    // 不支援或註冊失敗（例如無痕模式）：網站照常使用，只是沒有離線快取與更新提示。
  }
}
