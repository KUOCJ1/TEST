import { useCallback, useEffect, useRef } from 'react';

/**
 * 「有尚未儲存的變更」守門（Sprint B2）：表單類的區塊（目標人數、報到限制、成員名單、貼上的客戶名單…）有改動但還沒儲存時，
 * 切分頁、切班級、關掉頁面前都要先確認，不再默默把改動丟掉。開關類（按一下就存的）不需要登記。
 *
 *   const guard = useUnsavedGuard(confirm);
 *   guard.setDirty('members', true);          // 各區塊自己登記（key 不同就分開計）
 *   if (!(await guard.confirmLeave())) return; // 離開前問一次；使用者選「不儲存，離開」就清掉所有登記並回傳 true
 *
 * confirm 是 useConfirm() 的函式；沒有改動時直接回傳 true、不彈視窗。
 */
export function useUnsavedGuard(confirm) {
  const dirty = useRef(new Set());

  const setDirty = useCallback((key, value) => {
    if (value) dirty.current.add(key); else dirty.current.delete(key);
  }, []);
  const isDirty = useCallback(() => dirty.current.size > 0, []);
  const clear = useCallback(() => dirty.current.clear(), []);
  const confirmLeave = useCallback(async () => {
    if (dirty.current.size === 0) return true;
    const ok = await confirm({
      title: '有尚未儲存的變更',
      message: '離開這裡，剛才改的內容會消失。要先回去按「儲存」嗎？',
      confirmLabel: '不儲存，離開',
      cancelLabel: '回去儲存',
    });
    if (ok) dirty.current.clear();
    return ok;
  }, [confirm]);

  useEffect(() => registerLeaveCheck(confirmLeave), [confirmLeave]);

  useEffect(() => {
    const onBeforeUnload = (e) => {
      if (dirty.current.size === 0) return undefined;
      e.preventDefault();
      e.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  return { setDirty, isDirty, clear, confirmLeave };
}

/** 沒有守門時的預設（單獨渲染區塊的測試、其他頁面共用元件時用）。 */
export const noGuard = { setDirty: () => {}, isDirty: () => false, clear: () => {}, confirmLeave: async () => true };

// 左側選單、底部導覽在元件外面，換頁前要能問到目前畫面有沒有未儲存的變更。
let current = null;
export const confirmLeaveCurrent = async () => (current ? current() : true);
export const registerLeaveCheck = (fn) => { current = fn; return () => { if (current === fn) current = null; }; };
