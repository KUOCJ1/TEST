import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import AnalyticsTab from './AnalyticsTab';
import UsersTab from './UsersTab';
import GroupsTab from './GroupsTab';
import QuickAnalysisTab from '../analysis/QuickAnalysisTab';
import LoadingState from '../components/LoadingState';
import SystemStatusTab from './SystemStatusTab';
import ContentEditorTab from './ContentEditorTab';
import AuditLogTab from './AuditLogTab';
import AiOperatorTab from './AiOperatorTab';
import RaterRevealTab from './RaterRevealTab';
import FunnelTab from './FunnelTab';
import AdminWorkbench from './AdminWorkbench';
import CompanyMaturityTab from '../companyMaturity/CompanyMaturityTab';
import ProjectTemplatesTab from './ProjectTemplatesTab';
import { FRONTEND_BUILD, isVersionMismatch } from '../utils/buildInfo';
import { useIsMobile } from '../hooks/useIsMobile';
import { ADMIN_TABS as TABS, ADMIN_GROUPS as GROUPS } from './adminTabs';

const ManagerRelations = lazy(() => import('./ManagerRelations'));
// 內含 xlsx（體積較大），只有點開「批次上傳」分頁才需要，獨立拆成自己的 chunk。
const BatchUploadSection = lazy(() => import('./BatchUploadSection'));

const TAB_IDS = new Set(TABS.map((t) => t.id));
const tabById = (id) => TABS.find((t) => t.id === id);

// 手機上顯示「建議用電腦操作」提示的分頁。
const DESKTOP_RECOMMENDED = ['import', 'content', 'reveal'];

export default function AdminDashboard() {
  // 目前分頁放在網址 ?tab=（可分享、重新整理不會跳回第一頁、上一頁會回到前一個分頁）；沒帶或不認得就是「工作台」。
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const tab = TAB_IDS.has(requestedTab) ? requestedTab : 'home';
  const setTab = (id) => setSearchParams({ tab: id });
  const mobile = useIsMobile();
  const [overview, setOverview] = useState(null);
  const [adminAssessments, setAdminAssessments] = useState([]);
  const [adminGroups, setAdminGroups] = useState([]);
  const [error, setError] = useState('');
  const [toggling, setToggling] = useState(false);
  const [toggleError, setToggleError] = useState('');
  const [backendVersion, setBackendVersion] = useState(null);

  useEffect(() => {
    let active = true;
    Promise.all([api.adminOverview(), api.adminAssessments(), api.coachGroups()])
      .then(([ov, al, gs]) => {
        if (!active) return;
        setOverview(ov);
        setAdminAssessments(al);
        setAdminGroups(gs);
      })
      .catch((e) => active && setError(e.message || '載入失敗'));
    // 版本比對獨立抓、失敗就算了：只是提示用，不能影響管理後台本身載入。
    api.health().then((h) => active && setBackendVersion(h.version ?? null)).catch(() => {});
    return () => { active = false; };
  }, []);

  // 測試資料隔離（A5）：預設不含測試帳號與他們的作答；統計、名單、漏斗數字都用這份。
  const [showTest, setShowTest] = useState(false);
  const allUsers = useMemo(() => overview?.users ?? [], [overview]);
  const testIds = useMemo(() => new Set(allUsers.filter((u) => u.isTest).map((u) => u.id)), [allUsers]);
  const users = useMemo(() => (showTest ? allUsers : allUsers.filter((u) => !u.isTest)), [allUsers, showTest]);
  const submissions = useMemo(() => {
    const all = overview?.submissions ?? [];
    return showTest ? all : all.filter((s) => !testIds.has(s.userId) && !testIds.has(s.rateeId));
  }, [overview, showTest, testIds]);
  const testCount = testIds.size;
  // 已下架題庫（RETIRED_ASSESSMENT_IDS）：題庫內容、批次上傳不再列出；各評量統計排到最後並標「唯讀」。
  const retiredIds = useMemo(() => new Set(adminAssessments.filter((a) => a.retired).map((a) => a.id)), [adminAssessments]);

  const handleUserChanged = (updated) => {
    setOverview((prev) => ({
      ...prev,
      users: prev.users.map((x) => (x.id === updated.id ? { ...x, ...updated } : x)),
    }));
  };

  const handleGroupUpdated = (updated) => {
    setAdminGroups((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
  };

  // 啟用／停用題庫是會影響全站學員的寫入操作，原本藏在「數據分析」分頁裡、KPI
  // 數字上方，很容易被忽略也容易被誤觸（A-03）。移到頁首常駐區塊，不隨分頁切換。
  const handleToggleAssessment = async (assessment) => {
    setToggling(true);
    setToggleError('');
    try {
      const updated = await api.toggleAssessment(assessment.id, !assessment.enabled);
      setAdminAssessments((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    } catch (e) {
      setToggleError(e.message || '操作失敗');
    } finally {
      setToggling(false);
    }
  };

  if (!overview && !error) {
    return <LoadingState />;
  }

  const enabledCount = adminAssessments.filter((a) => a.enabled).length;
  const togglePanel = adminAssessments.length > 0 && (
    <section className="mb-5 rounded-2xl bg-white px-4 py-4 shadow-sm ring-1 ring-slate-100 sm:px-5">
      <h3 className="mb-1 text-sm font-semibold text-slate-500">題庫啟用狀態</h3>
      <p className="mb-3 text-xs text-slate-400">
        停用後，學員將無法在「選擇評量」看到並開始作答此題庫；既有作答紀錄與報告不受影響。
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-3">
        {adminAssessments.map((a) => (
          <div key={a.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-1.5 sm:justify-start">
            <span className="text-sm font-medium text-slate-700">{a.name}</span>
            {a.retired ? (
              <span className="shrink-0 whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500" title="已下架：資料保留，不能再啟用（伺服器 .env 的 RETIRED_ASSESSMENT_IDS）">已下架</span>
            ) : (
            <button
              type="button"
              disabled={toggling}
              onClick={() => handleToggleAssessment(a)}
              title={a.enabled ? '點擊停用此題庫' : '點擊啟用此題庫'}
              className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                a.enabled
                  ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'
                  : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
              }`}
            >
              {a.enabled ? '啟用中' : '已停用'}
            </button>
            )}
          </div>
        ))}
      </div>
      {toggleError && <p className="mt-2 text-xs text-red-600">{toggleError}</p>}
    </section>
  );

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:max-w-6xl xl:max-w-7xl">
      <header className="mb-5">
        <h2 className="text-2xl font-bold text-slate-900">管理後台</h2>
        <p className="mt-1 text-sm text-slate-500">
          以每位填答者「最新一筆」作答為母體，依題庫分別彙整能力落點。
        </p>
      </header>

      {['analytics', 'users', 'leads', 'companyMaturity'].includes(tab) && (
        <label className="mb-4 flex min-h-[44px] w-fit cursor-pointer items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={showTest} onChange={(e) => setShowTest(e.target.checked)} className="h-4 w-4" />
          顯示測試資料{testCount > 0 ? `（${testCount} 個測試帳號；預設不計入統計與名單）` : '（目前沒有標記的測試帳號）'}
        </label>
      )}

      {isVersionMismatch(FRONTEND_BUILD, backendVersion) && (
        <p role="alert" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          前端版本（{FRONTEND_BUILD.commit}）與後端版本（{backendVersion.commit}）不一致：可能只部署了其中一邊，
          或瀏覽器還在用舊的快取頁面。請先重新整理；仍不一致請重新執行部署，細節見「系統狀態」分頁。
        </p>
      )}

      {error && (
        <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600">
          {error}
        </p>
      )}

      {!mobile && tab !== 'home' && (tab === 'analytics' ? togglePanel : adminAssessments.length > 0 && (
        <p className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-500">
          <span>題庫啟用狀態：{enabledCount}／{adminAssessments.length} 啟用中</span>
          <button type="button" className="font-semibold text-ink-700 underline underline-offset-2" onClick={() => setTab('analytics')}>
            前往調整
          </button>
        </p>
      ))}

      {mobile && (
        /* 手機：分頁太多，橫向捲動看不出後面還有，改成下拉選單（依四組分段），任何分頁一步就能切到。 */
        <div className="mb-4">
          <label htmlFor="admin-tab-select" className="mb-1 block text-xs font-medium text-slate-400">管理功能</label>
          <select id="admin-tab-select" aria-label="管理分頁" value={tab} onChange={(e) => setTab(e.target.value)} className="input font-semibold">
            {GROUPS.map((g) => (
              <optgroup key={g.id} label={g.label}>
                {g.tabs.map((id) => <option key={id} value={id}>{tabById(id).label}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
      )}

      <div className={mobile ? '' : 'md:grid md:grid-cols-[12rem_minmax(0,1fr)] md:items-start md:gap-6 lg:block'}>
        {!mobile && (
          /* 平板：分組選單（營運／名單／題庫與資料／帳號與安全）。桌機（lg 以上）改用左側深色選單，這裡不重複。 */
          <nav aria-label="管理功能" className="mb-5 flex flex-wrap gap-x-6 gap-y-3 md:sticky md:top-20 md:mb-0 md:block md:space-y-4 lg:hidden">
            {GROUPS.map((g) => (
              <div key={g.id} className="min-w-[9rem]">
                <p className="px-3 pb-1 text-xs font-semibold tracking-wide text-slate-400">{g.label}</p>
                <ul className="flex flex-wrap gap-1 md:flex-col md:gap-0.5">
                  {g.tabs.map((id) => (
                    <li key={id}>
                      <button
                        type="button"
                        aria-current={tab === id ? 'page' : undefined}
                        onClick={() => setTab(id)}
                        className={`min-h-[44px] w-full rounded-lg px-3 py-2 text-left text-sm font-semibold transition-colors ${
                          tab === id ? 'bg-ink-700 text-paper-50' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-800'
                        }`}
                      >
                        {tabById(id).label}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        )}

        <div className="min-w-0 max-sm:[overflow-wrap:anywhere]">
      <p className="mb-4 text-sm text-slate-500">{tabById(tab)?.hint}</p>

      {/* 手機：題庫啟用狀態很長，放在分頁選單與說明之後、預設收合，避免把真正的內容擠到畫面外。 */}
      {mobile && tab !== 'home' && adminAssessments.length > 0 && (
        <details className="mb-4 rounded-xl bg-white ring-1 ring-slate-100">
          <summary className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 px-4 py-2 text-sm font-semibold text-slate-600">
            <span>題庫啟用狀態</span>
            <span className="text-xs font-medium text-slate-400">{enabledCount}／{adminAssessments.length} 啟用中</span>
          </summary>
          <div className="px-1 pb-1">{togglePanel}</div>
        </details>
      )}

      {/* 手機：這幾頁（大表格、長文字編輯、需要仔細核對的操作）建議用電腦，仍可進入。 */}
      {mobile && DESKTOP_RECOMMENDED.includes(tab) && (
        <p role="note" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          這一頁建議用電腦操作（表格大、需要仔細核對）。在手機上仍可使用，但請多留意。
        </p>
      )}

      {tab === 'home' && <AdminWorkbench onGoto={setTab} />}
      {tab === 'quickAnalysis' && (
        <QuickAnalysisTab users={users} />
      )}
      {tab === 'analytics' && (
        <AnalyticsTab
          submissions={submissions}
          users={users}
          adminAssessments={adminAssessments}
          retiredIds={retiredIds}
          groups={adminGroups}
        />
      )}
      {tab === 'users' && (
        <UsersTab users={users} groups={adminGroups} onUserChanged={handleUserChanged} />
      )}
      {tab === 'groups' && (
        <GroupsTab groups={adminGroups} users={allUsers} onGroupUpdated={handleGroupUpdated} />
      )}
      {tab === 'groups' && <Suspense fallback={null}><ManagerRelations /></Suspense>}
      {tab === 'leads' && <FunnelTab showTest={showTest} />}
      {tab === 'companyMaturity' && <CompanyMaturityTab showTest={showTest} />}
      {tab === 'templates' && <ProjectTemplatesTab />}
      {tab === 'content' && <ContentEditorTab retiredIds={retiredIds} />}
      {tab === 'reveal' && <RaterRevealTab />}
      {tab === 'audit' && <AuditLogTab />}
      {tab === 'operator' && <AiOperatorTab />}
      {tab === 'system' && <SystemStatusTab />}
      {tab === 'import' && (
        <Suspense fallback={<LoadingState />}>
          <BatchUploadSection retiredIds={retiredIds} />
        </Suspense>
      )}
        </div>
      </div>
    </main>
  );
}
