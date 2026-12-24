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

const ManagerRelations = lazy(() => import('./ManagerRelations'));
// 內含 xlsx（體積較大），只有點開「批次上傳」分頁才需要，獨立拆成自己的 chunk。
const BatchUploadSection = lazy(() => import('./BatchUploadSection'));

// 分頁名稱依「你要看什麼／做什麼」命名；hint 顯示在分頁列下方，說明這一頁的用途。
// 「班級分析」是選一個班看那一班；「各評量統計」是依評量看所有填答者的整體（原名「快速分析」「數據分析」）。
const TABS = [
  { id: 'home', label: '工作台', hint: '今天要處理什麼：新名單與到期的聯繫、可結案的班、寄信與備份是否正常、管理員帳號的安全設定。' },
  { id: 'quickAnalysis', label: '班級分析', hint: '選一個班級，看這一班的分數、強弱項與每位成員。' },
  { id: 'analytics', label: '各評量統計', hint: '選一份評量，看所有填答者的整體分佈、趨勢與明細（可匯出 CSV）。' },
  { id: 'users', label: '用戶管理', hint: '調整角色、停用帳號、產生重設密碼連結。' },
  { id: 'groups', label: '班別與發佈', hint: '管理所有班別的負責教練、施測期間，並發佈成果。（評量要不要對學員開放，在「題庫啟用狀態」區塊。）' },
  { id: 'leads', label: '名單', hint: '活動名單（/ai-check 快速評估）與企業評測「同意顧問聯繫」的人，一家公司一列：狀態、下次聯繫日、備註，可匯出 CSV。' },
  { id: 'companyMaturity', label: '企業成熟度', hint: '「企業 AI 成熟度評測」的作答：面談預備單與面談紀錄、等級切點與追問規則設定。顧問聯繫名單已併入「名單」。只有管理員看得到。' },
  { id: 'templates', label: '專案範本', hint: '客戶專案開班用的固定組合（評量、附加課後問卷、專屬班級）。教練開班選範本，評量就鎖定，不會選錯。' },
  { id: 'content', label: '題庫內容', hint: '修改題目、構面與評語的文字（草稿、預覽、發佈、還原）；不影響計分。' },
  { id: 'import', label: '批次上傳', hint: '用 CSV 匯入既有的作答與 360° 評分資料。' },
  { id: 'reveal', label: '身分還原', hint: '嚴格隱私評量（領導力羅盤）的評分者身分，只有管理員能查，必須填理由並留下稽核紀錄。' },
  { id: 'audit', label: '稽核紀錄', hint: '敏感操作的永久紀錄：還原評分者身分、刪班、調整成員、評語等（只讀）。' },
  { id: 'operator', label: 'AI 營運員', hint: '讓 Claude 透過專用金鑰代管建班、設定與匯出：產生與撤銷金鑰、核准需要確認的操作、看最近活動。' },
  { id: 'system', label: '系統狀態', hint: '版本、外部服務連線、寄信設定與伺服器看到的 IP。' },
];

// 分頁分成四組（D2）：桌機左側分組選單、手機下拉（optgroup）。同一組的功能放在一起，不用在 13 個橫排分頁裡找。
const GROUPS = [
  { id: 'ops', label: '營運', tabs: ['home', 'quickAnalysis', 'groups', 'templates'] },
  { id: 'lists', label: '名單', tabs: ['leads', 'companyMaturity'] },
  { id: 'data', label: '題庫與資料', tabs: ['analytics', 'content', 'import'] },
  { id: 'security', label: '帳號與安全', tabs: ['users', 'operator', 'reveal', 'audit', 'system'] },
];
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

      <div className={mobile ? '' : 'md:grid md:grid-cols-[12rem_minmax(0,1fr)] md:items-start md:gap-6'}>
        {!mobile && (
          /* 桌機：左側分組選單（營運／名單／題庫與資料／帳號與安全）。中等寬度（約 640–767px）改成放在內容上方、各組並排。 */
          <nav aria-label="管理功能" className="mb-5 flex flex-wrap gap-x-6 gap-y-3 md:sticky md:top-20 md:mb-0 md:block md:space-y-4">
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
