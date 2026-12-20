import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import GroupWorkspace from './GroupWorkspace';
import CoachWorkbench from './CoachWorkbench';
import MultiRaterTab from './MultiRaterTab';
import OnboardingBanner from '../components/OnboardingBanner';
import { showCoachOnboarding } from '../utils/onboarding';
import LoadingState from '../components/LoadingState';
import { useConfirm } from '../components/useConfirm';
import { useToast } from '../components/useToast';
import { closeGroupFlow } from './closeGroupFlow';

export default function CoachDashboard() {
  const { user } = useAuth();
  const [tab, setTab] = useState('group');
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
  useEffect(() => {
    if (!openRequest?.id) return;
    const t = setTimeout(() => document.getElementById('group-workspace')?.scrollIntoView?.({ block: 'start' }), 60);
    return () => clearTimeout(t);
  }, [openRequest]);

  useEffect(() => {
    api.coachOverview()
      .then(setOverview)
      .catch((e) => setError(e.message || '載入失敗'));
  }, []);

  if (!overview && !error) return <LoadingState />;
  if (error) return <p className="py-20 text-center text-red-500">{error}</p>;

  const TABS = [
    { id: 'group', label: '班級' },
    { id: 'multirater', label: '360° 進度' },
  ];

  return (
    <main className="mx-auto max-w-5xl xl:max-w-7xl px-4 py-5 sm:px-6 sm:py-8">
      <OnboardingBanner role="coach" show={showCoachOnboarding(overview)} />
      <header className="mb-5">
        <h2 className="text-2xl font-bold text-slate-900">教練後台</h2>
        <p className="mt-1 text-sm text-slate-500">
          為學員撰寫評語與精進建議，並管理班別整體評量。
        </p>
      </header>

      <div className="mb-5 flex gap-1 rounded-lg bg-slate-100 p-1 text-sm font-semibold w-fit">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => setTab(id)}
            className={`rounded-md px-4 py-1.5 transition-colors ${
              tab === id ? 'bg-white text-ink-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 手機：不再是「白色大卡片裡面又一堆卡片」，內容寬度用滿；桌機維持原樣。 */}
      <div className="sm:rounded-2xl sm:bg-white sm:px-7 sm:py-6 sm:shadow-lg sm:shadow-slate-200/60">
        {tab === 'group' && (
          <>
            <CoachWorkbench key={workbenchKey} onOpenGroup={(id) => setOpenRequest({ id, n: Date.now() })} onCloseGroup={closeFromWorkbench} onOpenReport={(id) => setOpenRequest({ id, n: Date.now(), report: true })} />
            <div id="group-workspace" className="scroll-mt-4" />
            <GroupWorkspace key={openRequest?.n ?? 'initial'} users={overview.users} currentUserId={user.id} initialGroupId={openRequest?.id ?? null} initialOpenReport={Boolean(openRequest?.report)} />
          </>
        )}
        {tab === 'multirater' && (
          <MultiRaterTab users={overview.users} submissions={overview.submissions} />
        )}
      </div>
    </main>
  );
}
