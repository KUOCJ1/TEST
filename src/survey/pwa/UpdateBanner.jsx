import { useState, useSyncExternalStore } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { getUpdateState, subscribeUpdate, applyUpdate } from './updatePrompt.js';

// 有新版本時的提示。「稍後」只收起這一次（這次開啟期間不再跳出）；離開分頁時仍會自動換上新版。
export default function UpdateBanner() {
  const { available } = useSyncExternalStore(subscribeUpdate, getUpdateState, getUpdateState);
  const [dismissed, setDismissed] = useState(false);
  if (!available || dismissed) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-brass-200 bg-white px-4 py-3 shadow-lg shadow-slate-300/50 sm:inset-x-auto sm:bottom-4 sm:right-4 sm:mx-0 sm:flex-nowrap print:hidden"
    >
      <RefreshCw className="h-5 w-5 shrink-0 text-brass-600" aria-hidden="true" />
      <p className="min-w-0 flex-1 basis-[calc(100%-2.25rem)] text-sm leading-snug text-slate-700 sm:basis-auto">
        <span className="font-semibold text-slate-900">有新版本可以使用。</span>
        <span className="block text-slate-500">更新只要幾秒；你離開這個分頁時也會自動更新。</span>
      </p>
      <div className="ml-auto flex items-center gap-1">
        <button type="button" onClick={() => setDismissed(true)} aria-label="稍後再更新" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" onClick={() => applyUpdate()} className="btn-primary min-h-[44px] shrink-0 px-4">立即更新</button>
      </div>
    </div>
  );
}
