import { Suspense } from 'react';
import { Routes, Route, Navigate, Link } from 'react-router-dom';
import LoadingState from '../components/LoadingState';
import MyDataCard from '../account/MyDataCard';

// 專用入口（/company-check）進來的帳號，只看得到「企業 AI 成熟度評測」：沒有側邊導覽、沒有其他評量、沒有 AI 小幫手。
// 限制由伺服器強制（lib/trial.js 的 trialAssessmentIds），這裡只負責不讓人看到用不了的東西。
// 之後加入班級（邀請碼、報到）就不再是試用帳號，會自動換回完整的介面。
export default function EntryShell({ children, onLogout, userName }) {
  const base = import.meta.env.BASE_URL;
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-2 sm:px-6">
          <span className="flex items-center gap-2 text-base font-bold text-ink-700">
            <img src={`${base}favicon.svg`} alt="" className="h-7 w-7" />
            榕光評測
          </span>
          <div className="flex items-center gap-3 text-sm text-slate-600">
            {userName && <span className="hidden max-w-[10rem] truncate sm:inline">{userName}</span>}
            <Link to="/my-data" className="inline-flex min-h-[44px] items-center px-2 font-semibold text-ink-700 underline underline-offset-2">我的資料</Link>
            <button type="button" onClick={onLogout} className="min-h-[44px] px-2 font-semibold text-ink-700 underline underline-offset-2">登出</button>
          </div>
        </div>
      </header>
      <Suspense fallback={<LoadingState />}>
        <Routes>
          <Route path="/company-maturity" element={children} />
          {/* 下載與刪除自己的資料（隱私權政策第六條）：入口帳號沒有「個人設定」，在這裡提供。 */}
          <Route
            path="/my-data"
            element={(
              <main className="mx-auto max-w-2xl space-y-4 px-4 py-6 sm:px-6">
                <Link to="/company-maturity" className="inline-flex min-h-[44px] items-center text-sm font-semibold text-ink-700 underline underline-offset-2">回到評測</Link>
                <MyDataCard />
              </main>
            )}
          />
          <Route path="*" element={<Navigate to="/company-maturity" replace />} />
        </Routes>
      </Suspense>
    </div>
  );
}
