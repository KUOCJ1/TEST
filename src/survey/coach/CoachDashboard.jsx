import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { COACH_PAGES } from './coachPages';
import { confirmLeaveCurrent } from '../hooks/useUnsavedGuard';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import GroupWorkspace from './GroupWorkspace';
import CoachWorkbench from './CoachWorkbench';
import MultiRaterTab from './MultiRaterTab';
import ProjectsPage from './ProjectsPage';
import OnboardingBanner from '../components/OnboardingBanner';
import { showCoachOnboarding } from '../utils/onboarding';
import LoadingState from '../components/LoadingState';
import { useConfirm } from '../components/useConfirm';
import { useToast } from '../components/useToast';
import { closeGroupFlow } from './closeGroupFlow';

export default function CoachDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const sub = useParams()['*'] ?? '';
  const page = COACH_PAGES.find((p) => p.id === sub);
  const goPage = async (path) => { if (await confirmLeaveCurrent()) navigate(path); };
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState('');
  const [openRequest, setOpenRequest] = useState(null); // 工作台點「進入班級」：{ id, n, report? }
  const [workbenchKey, setWorkbenchKey] = useState(0);
  const confirm = useConfirm();
  const showToast = useToast();
  // 工作台「可以結案了」每一列的「結案並封存」：和班別列表、標題列同一個流程與確認視窗。
  // 結案成功後重新載入工作台與班級區（班級清單才不會還留著剛封存的班）；「先產報告」直接進該班並開報告。
  const closeFromWorkbench = (id) => closeGroupFlow(id, {
    confirm, showToast,
    onError: (msg) => showToast(msg, 'error'),
    onOpenReport: (gid) => setOpenRequest({ id: gid, n: Date.now(), report: true }),
    onClosed: () => { setOpenRequest({ id: null, n: Date.now() }); setWorkbenchKey((k) => k + 1); },
  });

  // 從甘特圖／工作台「進入班級」：頁面要捲到班級區的最上面（班級總覽第一屏＝燈號、第幾站、下一個截止、時間軸）。
  // 只捲一次不夠：班級資料與上方的工作台、甘特圖可能晚到，版面一長高就把班級區推出第一屏（慢速網路必現）。
  // 所以在版面還在變動的幾秒內跟著對齊；使用者一自己操作（捲動、點按、按鍵）就立刻放手。
  useEffect(() => {
    if (!openRequest?.id) return undefined;
    let done = false;
    const align = () => { if (!done) document.getElementById('group-workspace')?.scrollIntoView?.({ block: 'start' }); };
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(align) : null;
    const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    const stop = () => { done = true; observer?.disconnect(); events.forEach((e) => window.removeEventListener(e, stop)); };
    const first = setTimeout(() => { align(); observer?.observe(document.body); }, 60);
    const last = setTimeout(stop, 8000);
    events.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    return () => { clearTimeout(first); clearTimeout(last); stop(); };
  }, [openRequest]);

  useEffect(() => {
    api.coachOverview()
      .then(setOverview)
      .catch((e) => setError(e.message || '載入失敗'));
  }, []);

  if (!overview && !error) return <LoadingState />;
  if (error) return <p className="py-20 text-center text-red-500">{error}</p>;

  if (!page) return <Navigate to="/coach" replace />;

  return (
    <main className="mx-auto max-w-5xl xl:max-w-7xl px-4 py-5 sm:px-6 sm:py-8">
      <OnboardingBanner role="coach" show={showCoachOnboarding(overview)} />
      {/* 手機的子頁面只留標題（說明省略），讓內容（例如報到 QR Code）留在第一屏。 */}
      <header className={page.id ? 'mb-3 sm:mb-5' : 'mb-5'}>
        <h2 className="text-2xl font-bold text-slate-900">{page.title}</h2>
        <p className={`mt-1 text-sm text-slate-500 ${page.id ? 'hidden sm:block' : ''}`}>{page.desc}</p>
      </header>

      {/* 手機：不再是「白色大卡片裡面又一堆卡片」，內容寬度用滿；桌機維持原樣。 */}
      <div className="sm:rounded-2xl sm:bg-white sm:px-7 sm:py-6 sm:shadow-lg sm:shadow-slate-200/60">
        {page.section ? (
          <>
            {page.section === 'overview' && (
              <CoachWorkbench key={workbenchKey} onOpenGroup={(id) => setOpenRequest({ id, n: Date.now() })} onCloseGroup={closeFromWorkbench} onOpenReport={(id) => setOpenRequest({ id, n: Date.now(), report: true })} />
            )}
            <div id="group-workspace" className="scroll-mt-4" />
            <GroupWorkspace key={openRequest?.n ?? 'initial'} users={overview.users} currentUserId={user.id} initialGroupId={openRequest?.id ?? null} initialOpenReport={Boolean(openRequest?.report)}
              page={page} onGoPage={(id) => goPage(id ? `/coach/${id}` : '/coach')} />
          </>
        ) : page.id === 'projects' ? (
          <ProjectsPage onOpenGroup={(id) => { setOpenRequest({ id, n: Date.now() }); goPage('/coach'); }} />
        ) : (
          <MultiRaterTab users={overview.users} submissions={overview.submissions} />
        )}
      </div>
    </main>
  );
}
