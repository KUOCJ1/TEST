import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Routes, Route, Navigate, Link, useNavigate, useLocation, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ClipboardList, ChartColumn, Users, UsersRound, GraduationCap, Shield, BookOpen, Gauge,
} from 'lucide-react';
import { useAuth } from './auth/useAuth';
import { ContentProvider } from './content/ContentProvider';
import { useContent } from './content/useContent';
import { api } from './api/client';
import { getAssessment } from './data/assessments/index.js';
import { computeNextStep } from './utils/nextStep';
import { formatDay } from './utils/format';
import AssessmentCard from './components/AssessmentCard';
import NextStepCard from './components/NextStepCard';
import GroupStatusBar from './components/GroupStatusBar';
import ThisWeekCard from './components/ThisWeekCard';
import GroupInvites from './components/GroupInvites';
import GoalReminders from './components/GoalReminders';
import RedeemInviteBox from './components/RedeemInviteBox';
import DraftResumeCard from './components/DraftResumeCard';
import RaterSetup from './components/RaterSetup';
import SurveyApp from './SurveyApp';
import CoursePostSurvey from './course/CoursePostSurvey.jsx';
import UserDashboard from './dashboard/UserDashboard';
import MultiRaterHome from './analysis/MultiRaterHome';
import MyLearningPage from './learning/MyLearningPage';
import ProfilePage from './profile/ProfilePage';
import HelpModal from './components/HelpModal';
import ChatBot from './components/ChatBot';
import UserMenu from './components/UserMenu';
import OfflineBanner from './components/OfflineBanner';
import SideNav from './components/SideNav';
import { ADMIN_NAV_CHILDREN } from './admin/adminTabs';
import { COACH_PAGES } from './coach/coachPages';
import { confirmLeaveCurrent } from './hooks/useUnsavedGuard';
import ErrorBoundary from './components/ErrorBoundary';
import LoadingState from './components/LoadingState';
import FollowUpBanner from './course/FollowUpBanner.jsx';
import InstallPrompt from './pwa/InstallPrompt.jsx';
import TrialLock from './trial/TrialLock';
import { useIsTrial } from './trial/useIsTrial';
import VerifyEmailBanner from './trial/VerifyEmailBanner';
import NavBadge from './components/NavBadge';
import NeedRoleNotice from './components/NeedRoleNotice';
import CompanyMaturityCard from './companyMaturity/CompanyMaturityCard';
import EntryShell from './companyMaturity/EntryShell';
import { useNavBadges } from './hooks/useNavBadges';
import { useMyTeam } from './team/useMyTeam';
import { useFeatures } from './hooks/useFeatures';
import { navLabel } from './utils/navBadges';
import { isSelf, selfSubmissions } from './utils/ownSubmissions.js';

const CoachDashboard = lazy(() => import('./coach/CoachDashboard'));

const PAGE_TITLES = [
  ['/home', '我的評量'], ['/analysis', '我的分析'], ['/360', '360° 評測'], ['/rater-setup', '360° 評測'],
  ['/learning', '我的學習'], ['/coach', '教練後台'], ['/admin', '管理後台'], ['/profile', '個人設定'],
  ['/company-maturity', '企業 AI 成熟度評測'], ['/team', '我的團隊'], ['/engagement', '敬業度調查'], ['/my-plan', '個人發展計畫'], ['/survey', '作答中'],
];
// 左側選單用的目前位置：管理後台的子頁面放在 ?tab=（工作台就是上層的「管理後台」）。
const sideNavPath = ({ pathname, search }) => {
  const tab = pathname === '/admin' ? new URLSearchParams(search).get('tab') : null;
  return tab && tab !== 'home' ? `/admin?tab=${tab}` : pathname;
};
const AdminDashboard = lazy(() => import('./admin/AdminDashboard'));
const TeamPage = lazy(() => import('./team/TeamPage'));
const MyPlanPage = lazy(() => import('./team/MyPlanPage'));
const TeamMemberPage = lazy(() => import('./team/TeamMemberPage'));
const EngagementPage = lazy(() => import('./engagement/EngagementPage'));
const EngagementDetail = lazy(() => import('./engagement/EngagementDetail'));
const CompanyMaturityApp = lazy(() => import('./companyMaturity/CompanyMaturityApp'));

function DashboardFallback() {
  return <LoadingState />;
}

function AssessmentHome({ onStartSurvey, onViewAnalysis, onGoTo360, refreshKey }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [assessments, setAssessments] = useState([]);
  const [mySubmissions, setMySubmissions] = useState([]);
  const [myGroups, setMyGroups] = useState([]);
  const [groupMembers, setGroupMembers] = useState([]);
  const [goals, setGoals] = useState([]);
  const [groupInvites, setGroupInvites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    // 必要資料（評量、作答、班級）失敗要告訴使用者並可重試，不能顯示成「沒有可用的評量」；
    // 附加資料（目標、成員、班級邀請）失敗就當作沒有，不拖垮整頁。
    const optional = (p, fallback) => p.catch(() => fallback);
    Promise.all([
      api.assessments(), api.mySubmissions(), api.myGroups(),
      optional(api.groupMembers(), []), optional(api.myGoals(), []), optional(api.groupInvites(), []),
    ])
      .then(([aList, sList, gList, mList, goalList, inviteList]) => {
        setAssessments(aList);
        setMySubmissions(sList);
        setMyGroups(gList);
        setGroupMembers(mList);
        setGoals(goalList);
        setGroupInvites(inviteList);
        setLoadError('');
      })
      .catch((e) => setLoadError(e?.message || '載入失敗'))
      .finally(() => setLoading(false));
  }, [refreshKey, reloadTick]);

  const latestByAssessment = selfSubmissions(mySubmissions).reduce((m, s) => {
    const id = s.assessmentId ?? 'ai-competency';
    if (!m[id] || new Date(s.createdAt) > new Date(m[id].createdAt)) m[id] = s;
    return m;
  }, {});

  const groupByAssessmentId = myGroups.reduce((m, g) => {
    const id = g.assessmentId ?? 'ai-competency';
    if (!m[id]) m[id] = g;
    return m;
  }, {});
  const groupPhaseByAssessmentId = Object.fromEntries(
    Object.entries(groupByAssessmentId).map(([id, g]) => [id, g.phase]),
  );

  // 該評量、該班級「已作答過的階段」（課前／課後）。用來判斷卡片是否該完全鎖住——
  // 後端已改成同班同階段才擋重複（例如課前做過仍可再做課後），卡片這邊若只看
  // 「有沒有任何一次作答」就整個鎖死，使用者會連課後複測的入口都點不到。
  const submittedPhasesByAssessment = mySubmissions.reduce((m, s) => {
    if (!isSelf(s)) return m; // 只算自評，不算 360 他評
    const id = s.assessmentId ?? 'ai-competency';
    const group = groupByAssessmentId[id];
    if (!group || s.groupId !== group.id) return m; // 不屬於目前這個班的舊資料不計
    (m[id] ??= new Set()).add(s.phase ?? 'pre');
    return m;
  }, {});

  if (loading) return <LoadingState skeleton />;

  if (loadError) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 text-center">
        <div role="alert" className="rounded-2xl bg-white px-6 py-12 shadow-lg shadow-slate-200/60">
          <p className="text-lg font-bold text-slate-700">暫時無法載入你的評量</p>
          <p className="mt-2 text-sm text-slate-500">{loadError}。你的作答資料沒有遺失，請檢查網路後重試。</p>
          <button type="button" className="btn-primary mt-5" onClick={() => { setLoading(true); setReloadTick((t) => t + 1); }}>重新載入</button>
        </div>
      </main>
    );
  }

  const nextStep = computeNextStep({ assessments, mySubmissions, myGroups, groupMembers, goals });
  // 班級狀態條優先顯示「下一步」正在講的那個班；沒有的話（例如下一步是 360°
  // 他評或看報告）退回顯示第一個進行中的班別，讓使用者至少知道自己現在的
  // 班級狀態，而不是完全不顯示。
  // 班級指定的題庫排在最前面（Sprint 11）：四套題庫以前長得一模一樣，只有一個小小的
  // 「進行中」標籤，學員要自己找「我這個班要做哪一份」。其餘維持原本順序。
  const orderedAssessments = [
    ...assessments.filter((a) => groupPhaseByAssessmentId[a.id] != null),
    ...assessments.filter((a) => groupPhaseByAssessmentId[a.id] == null && a.requestedBy),
    ...assessments.filter((a) => groupPhaseByAssessmentId[a.id] == null && !a.requestedBy),
  ];
  // T6：「我的旅程」也要讓還沒開始、評測已截止（報告整理中）的班看得到自己在第幾站；只有已開放閱覽（結案）的班不顯示。
  const statusGroup = myGroups.find((g) => g.id === nextStep?.groupId)
    ?? myGroups.find((g) => g.phase === 'in_progress')
    ?? myGroups.find((g) => g.phase !== 'published')
    ?? null;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:py-10">
      {/* 學員首頁不再放三步驟新手引導：新學員的「下一步」大卡（開始你的第一次評測）已經在講同一件事，
          兩張疊在一起把開始按鈕擠到第一屏外（走查）。教練後台仍保留引導。 */}
      <InstallPrompt />
      <VerifyEmailBanner />
      <FollowUpBanner />
      <GroupInvites invites={groupInvites} onChanged={() => { setLoading(true); setReloadTick((t) => t + 1); }} />
      <GoalReminders
        goals={goals}
        skipOverdue={nextStep?.kind === 'retest-reminder'}
        onGoalChanged={(g) => setGoals((prev) => prev.map((x) => (x.id === g.id ? g : x)))}
      />
      {/* 作答到一半離開：首頁就看得到，一鍵回到原本的題目（草稿只在這台裝置）。 */}
      <DraftResumeCard
        userId={user?.id}
        assessments={assessments}
        onResume={(d) => navigate(`/survey/${d.assessmentId}`, { state: { rateeId: d.raterType === 'self' ? user.id : d.rateeId, raterType: d.raterType } })}
      />
      {/* 還在練習期（先練習、再複測）：這週的小步比「為什麼還不複測」更重要，放在前面。 */}
      {nextStep?.kind === 'keep-going' ? (
        // 練習期：只留「這週你的小步」，複測時間收成卡片底下的一行；沒有待辦時才顯示原本的大卡。
        <ThisWeekCard
          goals={goals}
          onGoLearning={() => navigate('/learning')}
          footnote={nextStep.retestAt ? `大約 ${formatDay(nextStep.retestAt)} 之後再做課後複測，才看得出變化。` : null}
          emptyFallback={<NextStepCard nextStep={nextStep} onStartSurvey={onStartSurvey} onGoTo360={onGoTo360} onViewAnalysis={onViewAnalysis} onGoToLearning={() => navigate('/learning')} />}
        />
      ) : (
        <NextStepCard nextStep={nextStep} onStartSurvey={onStartSurvey} onGoTo360={onGoTo360} onViewAnalysis={onViewAnalysis} onGoToLearning={() => navigate('/learning')} />
      )}
      {/* 已經在班上的人不需要「有邀請碼？」這一行；沒有班級的人放在「下一步」之後（次要入口，不擋開始作答）。 */}
      {myGroups.length === 0 && <RedeemInviteBox onJoined={() => { setLoading(true); setReloadTick((t) => t + 1); }} />}
      {/* 班級狀態與目標摘要並排成一條資訊列（Sprint 8），不再各佔一整列。 */}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row [&>*]:flex-1 [&:empty]:hidden">
        <GroupStatusBar group={statusGroup} nextStep={nextStep} mySubmissions={mySubmissions} goals={goals} />
      </div>
      {nextStep?.kind !== 'keep-going' && <ThisWeekCard goals={goals} onGoLearning={() => navigate('/learning')} />}
      <header id="assessment-cards" className="mb-6 scroll-mt-20">
        <h2 className="text-2xl font-bold text-slate-900">選擇評量</h2>
        <p className="mt-1 text-sm text-slate-500">選擇一個題庫開始作答，或點擊「查看分析」瀏覽歷次結果。</p>
      </header>
      {assessments.length === 0 ? (
        <p className="rounded-2xl bg-white px-6 py-12 text-center text-slate-500 shadow-lg shadow-slate-200/60">
          目前沒有可用的評量，請洽詢你的教練或平台管理者開放評量。
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {orderedAssessments.map((a) => (
            <AssessmentCard
              key={a.id}
              assessment={a}
              latestSubmission={latestByAssessment[a.id] ?? null}
              groupPhase={groupPhaseByAssessmentId[a.id] ?? null}
              submittedPhases={submittedPhasesByAssessment[a.id] ?? null}
              onStart={onStartSurvey}
              onViewAnalysis={onViewAnalysis}
              onGoTo360={onGoTo360}
            />
          ))}
        </div>
      )}
      <CompanyMaturityCard onOpen={() => navigate('/company-maturity')} />
    </main>
  );
}

// 自評一律直接作答；「評測他人」的返回/提交完成目的地則是 360° 分頁。
function returnPathFor(raterType) {
  return raterType && raterType !== 'self' ? '/360' : '/home';
}

function AnalysisRoute({ user, refreshKey, onTakeSurvey, onResultLoad }) {
  const { assessmentId = null } = useParams();
  return (
    <UserDashboard
      key={`${refreshKey}-${assessmentId ?? ''}`}
      user={user}
      initialAssessmentId={assessmentId}
      onTakeSurvey={onTakeSurvey}
      onResultLoad={onResultLoad}
    />
  );
}

function MultiRaterRoute({ user, refreshKey, onRateOthers }) {
  const { assessmentId = null } = useParams();
  // 試用帳號：360° 看得到介紹但不能用（伺服器也會擋）。
  const trial = useIsTrial();
  // 試用帳號：360° 不能用，但不放一大塊鎖定卡——標題、一句說明、一行「加入班級後開放」。
  if (trial) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <header>
          <h2 className="text-2xl font-bold text-slate-900">360° 評測</h2>
          <p className="mt-1 text-sm text-slate-500">邀請主管、同儕、部屬為你評分，比較自評與他評的落差，找出盲點與被低估的優勢。</p>
        </header>
        <TrialLock feature="360" inline />
      </main>
    );
  }
  return (
    <MultiRaterHome
      key={`${refreshKey}-${assessmentId ?? ''}`}
      user={user}
      initialAssessmentId={assessmentId}
      onRateOthers={onRateOthers}
    />
  );
}

function SurveyRoute({ user, onSubmitted }) {
  const { assessmentId } = useParams();
  const location = useLocation();
  const rateeId = location.state?.rateeId ?? user.id;
  const raterType = location.state?.raterType ?? 'self';
  const rateeName = location.state?.rateeName;
  // 課後學習成效問卷有自己的作答畫面（題型不是單純的李克特量表）。
  if (getAssessment(assessmentId)?.FORM === 'course-post') {
    return <CoursePostSurvey key={assessmentId} user={user} onSubmitted={(result) => onSubmitted('self', result)} />;
  }
  return (
    <SurveyApp
      key={`${assessmentId}-${rateeId}-${raterType}`}
      user={user}
      assessmentId={assessmentId}
      rateeId={rateeId}
      raterType={raterType}
      rateeName={rateeName}
      onSubmitted={(result) => onSubmitted(raterType, result)}
    />
  );
}

function RaterSetupRoute({ onConfirm, onCancel }) {
  const { assessmentId } = useParams();
  const location = useLocation();
  const preset = location.state ?? null;
  return (
    <RaterSetup
      onConfirm={(rateeId, raterType, rateeName) => onConfirm(assessmentId, rateeId, raterType, rateeName)}
      onCancel={onCancel}
      initialRateeId={preset?.rateeId ?? null}
      initialRaterType={preset?.raterType ?? ''}
      strictAssessmentId={getAssessment(assessmentId)?.STRICT_RATER_PRIVACY ? assessmentId : null}
    />
  );
}

// 題庫內容覆寫要先載入並套用，再渲染任何畫面（Sprint 10）；見 content/ContentProvider.jsx。
export default function AppShell() {
  return (
    <ContentProvider>
      <AppShellInner />
    </ContentProvider>
  );
}

function AppShellInner() {
  const { user, isAdmin, isCoach, logout } = useAuth();
  const { version: contentVersion, previewing, stopPreview } = useContent();
  const navigate = useNavigate();
  const location = useLocation();
  const defaultAid = user?.preferences?.defaultAssessmentId || null;
  const [refreshKey, setRefreshKey] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const [chatContext, setChatContext] = useState(null);
  // 專屬班級（客戶專案）的學員只該看到本班的評量：導覽也一併簡化，沒有任何可做 360° 的評量時
  // 不顯示「360° 評測」分頁。取不到班級資料時維持完整導覽（附加資訊，失敗不影響使用）。
  const [navGroups, setNavGroups] = useState([]);
  useEffect(() => {
    let active = true;
    Promise.resolve(api.myGroups?.()).then((g) => active && setNavGroups(Array.isArray(g) ? g : [])).catch(() => {});
    return () => { active = false; };
  }, []);
  // 在哪個作答頁送出過（Sprint 8 驗收條件 8.6）：作答中隱藏 AI 小幫手浮動按鈕（它會
  // 蓋住選項，也打斷專注），送出、結果就地顯示後才讓它出現。記路徑而不是布林值，
  // 換到別的作答頁自然就回到「作答中」狀態，不必另外重設。
  const [submittedPath, setSubmittedPath] = useState(null);

  const helpRole = isAdmin ? 'admin' : (isCoach ? 'coach' : 'user');

  const handleResultLoad = useCallback((result) => setChatContext({ result }), []);

  // shortLabel 供手機底部導覽使用（寬度有限，取最短可辨識的字樣）。
  const engagementOn = useFeatures().engagement && isCoach;
  const hasTeam = useMyTeam(location.pathname.split('/')[1] ?? '');
  const exclusiveGroups = navGroups.filter((g) => g.exclusive);
  const hide360 = !isCoach && exclusiveGroups.length > 0
    && !exclusiveGroups.some((g) => getAssessment(g.assessmentId)?.SUPPORTS_360);
  const coachTab = { id: 'coach', label: '教練後台', shortLabel: '教練', path: '/coach', Icon: GraduationCap, children: COACH_PAGES.slice(1) };
  const tabs = [
    { id: 'home', label: '我的評量', shortLabel: '評量', path: '/home', Icon: ClipboardList, hint: '選擇評量並作答' },
    { id: 'analysis', label: '我的分析', shortLabel: '分析', path: '/analysis', Icon: ChartColumn, hint: '查看結果與歷次趨勢' },
    ...(hide360 ? [] : [{ id: '360', label: '360° 評測', shortLabel: '360°', path: '/360', Icon: UsersRound, hint: '請同班的人評分，並看自評與他評的落差' }]),
    { id: 'learning', label: '我的學習', shortLabel: '學習', path: '/learning', Icon: BookOpen, hint: '延伸閱讀、發展目標與學習清單' },
    ...(hasTeam ? [{ id: 'team', label: '我的團隊', shortLabel: '團隊', path: '/team', Icon: Users, hint: '您負責的成員與進度' }] : []),
    ...(isCoach && !isAdmin ? [coachTab] : []),
    ...(isAdmin ? [
      coachTab,
      { id: 'admin', label: '管理後台', shortLabel: '管理', path: '/admin', Icon: Shield, children: ADMIN_NAV_CHILDREN },
    ] : []),
    ...(engagementOn ? [{ id: 'engagement', label: '敬業度調查', shortLabel: '敬業度', path: '/engagement', Icon: Gauge }] : []),
    // 「個人設定」收進右上角使用者選單（Sprint 8）：分頁只放功能頁，桌機不再折成兩行、
    // 手機底部導覽最多 6 項。
  ];

  // 手機底部導覽：管理員有「教練後台」「管理後台」兩項，合併成一個「後台」入口（點開選一個），
  // 底部導覽才不會擠到 6 項。只有教練（非管理員）仍是單一「教練」項。
  const [backMenuAt, setBackMenuAt] = useState(null); // 展開時的路徑；換頁後自動視為關閉
  const backMenuOpen = backMenuAt === location.pathname;
  const setBackMenuOpen = (fn) => setBackMenuAt((cur) => ((typeof fn === 'function' ? fn(cur === location.pathname) : fn) ? location.pathname : null));
  const backTabs = tabs.filter((t) => ['coach', 'admin', 'engagement'].includes(t.id));
  const mobileTabs = isAdmin // 只看身分：不能等開關載入後才把「教練」換成「後台」，按鈕會在手指下變掉
    ? [...tabs.filter((t) => !backTabs.includes(t)), { id: 'backoffice' }]
    : tabs;

  const handleStartSurvey = (id) => {
    navigate(`/survey/${id}`, { state: { rateeId: user.id, raterType: 'self' } });
  };
  const handleRateOthers = (id, presetRateeId = null, presetRaterType = '', presetRateeName = '') => {
    // 在「360° 評測」頁面點某位成員的關係按鈕時，對象與關係已經一次選好，不必再
    // 跳到 RaterSetup 把兩個欄位預先填好又要求再按一次「開始評測」（S-05：兩個
    // 畫面、一個決定）。只有在兩者都還沒定案時才進 RaterSetup 讓使用者選。
    if (presetRateeId && presetRaterType) {
      navigate(`/survey/${id}`, { state: { rateeId: presetRateeId, raterType: presetRaterType, rateeName: presetRateeName } });
      return;
    }
    navigate(`/rater-setup/${id}`, presetRateeId ? { state: { rateeId: presetRateeId, raterType: presetRaterType } } : undefined);
  };
  const handleRaterConfirm = (assessmentId, rateeId, raterType, rateeName) => {
    navigate(`/survey/${assessmentId}`, { state: { rateeId, raterType, rateeName } });
  };
  const handleViewAnalysis = (id) => navigate(`/analysis/${id}`);
  const handleGoTo360 = (id) => navigate(`/360/${id}`);
  // 送出後不再立刻導頁——讓 SurveyApp 先把結果就地顯示出來，使用者按下
  // 「查看完整分析／返回 360° 評測」才離開，避免作答完連自己的分數都看不到。
  const handleSubmitted = (raterType, result) => {
    setRefreshKey((k) => k + 1);
    setSubmittedPath(location.pathname);
    // 自評送出後結果就地顯示在作答頁：把結果交給 AI 小幫手當上下文，使用者可以直接
    // 問「這個結果怎麼解讀」。他評（360°）是別人的結果，不帶。
    if (raterType === 'self' && result) setChatContext({ result });
  };

  const isSurveyOrRaterSetup = location.pathname.startsWith('/survey') || location.pathname.startsWith('/rater-setup');
  const isRaterSetup = location.pathname.startsWith('/rater-setup');
  const backTarget = isRaterSetup ? '/360' : returnPathFor(location.state?.raterType);
  // 換頁前先問目前畫面有沒有未儲存的變更（教練後台的表單）。
  const goTo = async (path) => { if (path === location.pathname || await confirmLeaveCurrent()) navigate(path); };
  const isTabActive = (path) => location.pathname === path || location.pathname.startsWith(`${path}/`);
  const showBottomNav = !isSurveyOrRaterSetup;

  // 報告預覽（手機）：報告本體固定 820px 寬，依視窗寬度等比縮小（index.css 的 --report-zoom）。
  useEffect(() => {
    const apply = () => document.documentElement.style.setProperty('--report-zoom', String(Math.min(1, window.innerWidth / 820)));
    apply();
    window.addEventListener('resize', apply);
    return () => window.removeEventListener('resize', apply);
  }, []);

  // 頁首是 sticky top-0 z-30。頁面裡其他要「貼在頁首下方」的元素（作答進度列、預覽橫幅）
  // 需要知道頁首實際高度——手機上觸控目標撐高後，高度不再是固定值，所以量出來寫成 CSS 變數。
  const headerRef = useRef(null);
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return undefined;
    const apply = () => document.documentElement.style.setProperty('--app-header-h', `${Math.round(el.getBoundingClientRect().height)}px`);
    apply();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 換頁時（Sprint 8 驗收條件 8.8、8.9）：分頁標題改成「頁面名稱｜榕光評測」，
  // 多開分頁或看瀏覽紀錄時才分得出來；捲回頁首（React Router 預設保留上一頁的捲動
  // 位置，常常一進新頁面就停在半中間）。網址帶 #錨點時例外，讓錨點自己定位。
  useEffect(() => {
    const name = PAGE_TITLES.find(([prefix]) => location.pathname.startsWith(prefix))?.[1];
    document.title = name ? `${name}｜榕光評測` : '榕光評測';
    if (!location.hash) window.scrollTo(0, 0);
  }, [location.pathname, location.hash]);

  // 導覽列的待辦數字（評量／360°／學習）：換分頁或回到視窗時重新計算。
  const navBadges = useNavBadges(location.pathname.split('/')[1] ?? '');

  // 專用入口（/company-check）進來、還是試用的帳號：只給企業 AI 成熟度評測，其他一律不顯示。
  if (user?.entry && user?.trial) {
    return <EntryShell userName={user.name} onLogout={logout}><CompanyMaturityApp /></EntryShell>;
  }

  return (
    // 底部導覽與 AI 小幫手浮動按鈕都是 fixed：保留足夠的底部內距，捲到最底時最後一段
    // 內容才不會被它們蓋住（Sprint 8 驗收條件 8.6）。
    <div className={`min-h-screen ${showBottomNav ? 'pb-[calc(8rem+env(safe-area-inset-bottom))] sm:pb-20' : ''} ${showBottomNav ? 'lg:pl-60' : ''}`}>
      {/* 桌機左側導覽（lg 以上）；作答／選擇受評者時不顯示，讓使用者專心填答。 */}
      {showBottomNav && <SideNav tabs={tabs} badges={navBadges} isTabActive={isTabActive} onNavigate={goTo} currentPath={sideNavPath(location)} logoSrc={`${import.meta.env.BASE_URL}favicon.svg`} />}
      <header ref={headerRef} className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-5xl items-center gap-4 px-4 py-1 sm:px-6 sm:py-2.5">
          {/* 點名稱回到「我的評量」。作答進度會自動儲存在瀏覽器，離開不會遺失。 */}
          <Link to="/home" aria-label="回到我的評量" title="回到我的評量" className={`tap ${showBottomNav ? 'lg:hidden' : ''} flex shrink-0 items-center gap-2 rounded text-base font-extrabold tracking-tight text-slate-800 hover:text-brass-600`}>
            <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-7 w-7" />
            {/* 作答／結果頁的頁首要留位置給「返回」，手機上只留標誌；其他頁顯示完整名稱。 */}
            <span className={isSurveyOrRaterSetup ? 'hidden sm:inline' : undefined}>榕光評測</span>
          </Link>

          {isSurveyOrRaterSetup ? (
            <button
              type="button"
              onClick={() => navigate(backTarget)}
              className="btn-ghost btn-sm whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              {backTarget === '/360' ? '返回 360° 評測' : '返回評量列表'}
            </button>
          ) : (
            /* 手機改用畫面底部的 tab bar（見下方 <nav>），這裡只在 sm 以上顯示。
               不換行：寬度真的不夠（sm～lg 之間的平板）時橫向捲動，而不是折成兩行。 */
            <nav aria-label="功能分頁" className="no-scrollbar hidden min-w-0 flex-1 gap-1 overflow-x-auto sm:flex lg:hidden">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-current={isTabActive(t.path) ? 'page' : undefined}
                  aria-label={t.label}
                  title={t.hint ?? t.label}
                  onClick={() => goTo(t.path)}
                  className={`relative min-h-[44px] shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ${
                    isTabActive(t.path)
                      ? 'bg-ink-700 text-paper-50'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-800'
                  }`}
                >
                  {/* 平板寬度（約 640–1023px）放不下完整名稱，會把「教練後台」截成「教練後」：改用短標籤，完整名稱留在 aria-label／title（B4-4） */}
                  {t.shortLabel ?? t.label}
                  {navBadges[t.id] > 0 && <span className="sr-only">，{navBadges[t.id]} 項待辦</span>}
                  <NavBadge count={navBadges[t.id]} className="-right-1 -top-1" />
                </button>
              ))}
            </nav>
          )}

          <div className="ml-auto shrink-0">
            <UserMenu
              user={user}
              roleLabel={isAdmin ? '管理員' : user.role === 'coach' ? '教練' : null}
              onProfile={() => navigate('/profile')}
              onHelp={() => setHelpOpen(true)}
              onAbout={() => navigate('/welcome')}
              manualHref={`${import.meta.env.BASE_URL}user-manual.pdf`}
              onLogout={logout}
            />
          </div>
        </div>
      </header>

      <OfflineBanner />

      {previewing && (
        <div role="status" className="sticky top-[var(--app-header-h,57px)] z-20 border-b border-amber-300 bg-amber-100 px-4 py-2 text-center text-sm text-amber-900 print:hidden">
          預覽草稿中——只有你看得到，重新整理頁面或
          <button type="button" onClick={stopPreview} className="mx-1 font-semibold underline underline-offset-2">結束預覽</button>
          即恢復已發佈的內容。
        </div>
      )}

      {/* 只包住路由內容，不含頁首與底部導覽——單一頁面出錯時，使用者仍能切換到
          其他分頁自救，而不是整個 App 變白畫面。resetKey 用路徑，換頁即自動復原。 */}
      <ErrorBoundary resetKey={location.pathname}>
      {/* 以第一層路徑當 key：切換功能頁時輕微淡入；同一頁內換參數（例如分析頁切換
          題庫）不重掛元件，保留狀態。 */}
      {/* 題庫內容覆寫套用／預覽／還原後，讓已畫出來的頁面重新渲染（設定是就地修改的物件，
          React 不會自己知道）。管理後台例外：「題庫內容」編輯器有未存檔的編輯，不能被重掛
          洗掉，它自己會重新抓資料。 */}
      <div key={`${location.pathname.split('/')[1] || 'root'}${location.pathname.startsWith('/admin') ? '' : `:${contentVersion}`}`} className="animate-page-in">
      <Routes>
        <Route path="/" element={<Navigate to={defaultAid ? `/survey/${defaultAid}` : '/home'} replace />} />

        <Route
          path="/home"
          element={
            <AssessmentHome
              key={refreshKey}
              refreshKey={refreshKey}
              onStartSurvey={handleStartSurvey}
              onViewAnalysis={handleViewAnalysis}
              onGoTo360={handleGoTo360}
            />
          }
        />

        <Route
          path="/analysis/:assessmentId?"
          element={
            <AnalysisRoute
              user={user}
              refreshKey={refreshKey}
              onTakeSurvey={handleStartSurvey}
              onResultLoad={handleResultLoad}
            />
          }
        />

        <Route
          path="/360/:assessmentId?"
          element={<MultiRaterRoute user={user} refreshKey={refreshKey} onRateOthers={handleRateOthers} />}
        />

        <Route
          path="/rater-setup/:assessmentId"
          element={<RaterSetupRoute onConfirm={handleRaterConfirm} onCancel={() => navigate('/360')} />}
        />

        <Route
          path="/survey/:assessmentId"
          element={<SurveyRoute user={user} onSubmitted={handleSubmitted} />}
        />

        {isCoach && (
          <Route
            path="/coach/*"
            element={(
              <Suspense fallback={<DashboardFallback />}>
                <CoachDashboard key={refreshKey} />
              </Suspense>
            )}
          />
        )}

        {isAdmin && (
          <Route
            path="/admin"
            element={(
              <Suspense fallback={<DashboardFallback />}>
                <AdminDashboard key={refreshKey} />
              </Suspense>
            )}
          />
        )}

        {/* 沒有權限的人直接打開網址：說明原因與目前帳號，不要默默導回首頁（B4-1） */}
        {!isCoach && <Route path="/coach/*" element={<NeedRoleNotice area="coach" />} />}
        {!isAdmin && <Route path="/admin" element={<NeedRoleNotice area="admin" />} />}

        <Route path="/company-maturity" element={<Suspense fallback={<DashboardFallback />}><CompanyMaturityApp /></Suspense>} />

        {isCoach && <Route path="/engagement" element={<Suspense fallback={<DashboardFallback />}><EngagementPage /></Suspense>} />}
        {isCoach && <Route path="/engagement/:id" element={<Suspense fallback={<DashboardFallback />}><EngagementDetail /></Suspense>} />}

        <Route path="/team" element={<Suspense fallback={<DashboardFallback />}><TeamPage /></Suspense>} />
        <Route path="/team/:learnerId" element={<Suspense fallback={<DashboardFallback />}><TeamMemberPage /></Suspense>} />

        <Route path="/my-plan" element={<Suspense fallback={<DashboardFallback />}><MyPlanPage /></Suspense>} />

        <Route path="/learning" element={<MyLearningPage />} />

        <Route path="/profile" element={<ProfilePage />} />

        <Route path="*" element={<Navigate to="/home" replace />} />
      </Routes>
      </div>
      </ErrorBoundary>

      {/* 手機底部導覽：桌機（sm 以上）隱藏，改用頁首的分頁列。作答／選擇受評者
          時隱藏，讓使用者專注填答，也與頁首「返回」的行為一致。 */}
      {showBottomNav && (
        <nav
          aria-label="主要導覽"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden print:hidden"
        >
          <div className="flex items-stretch justify-around">
            {mobileTabs.map((t) => {
              if (t.id === 'backoffice') {
                const active = backTabs.some((b) => isTabActive(b.path));
                return (
                  <div key="backoffice" className="relative flex flex-1">
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={backMenuOpen}
                      aria-current={active ? 'page' : undefined}
                      aria-label="後台"
                      onClick={() => setBackMenuOpen((v) => !v)}
                      className={`flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 py-2 text-xs font-semibold transition-colors ${
                        active ? 'text-ink-700' : 'text-slate-400 hover:text-slate-600'
                      }`}
                    >
                      <Shield className={`h-5 w-5 ${active ? 'stroke-[2.5]' : ''}`} />
                      後台
                    </button>
                    {backMenuOpen && (
                      <div role="menu" aria-label="後台" className="absolute bottom-full right-0 mb-2 w-40 overflow-hidden rounded-xl bg-white shadow-lg ring-1 ring-slate-200">
                        {backTabs.map((item) => (
                          <button
                            key={item.path}
                            type="button"
                            role="menuitem"
                            onClick={() => { setBackMenuOpen(false); goTo(item.path); }}
                            className={`flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-semibold ${isTabActive(item.path) ? 'text-ink-700' : 'text-slate-600'}`}
                          >
                            <item.Icon className="h-4 w-4" /> {item.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              }
              const active = isTabActive(t.path);
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  aria-label={navLabel(t.label, navBadges[t.id])}
                  title={t.hint}
                  onClick={() => goTo(t.path)}
                  className={`flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 py-2 text-xs font-semibold transition-colors ${
                    active ? 'text-ink-700' : 'text-slate-400 hover:text-slate-600'
                  }`}
                >
                  <span className={`relative flex items-center justify-center rounded-full px-4 py-1 transition-colors ${active ? 'bg-ink-700/10' : ''}`}>
                    <t.Icon className={`h-5 w-5 ${active ? 'stroke-[2.5]' : ''}`} />
                    {/* 待辦數字：有事要處理時，圖示右上角顯示紅色數字。 */}
                    <NavBadge count={navBadges[t.id]} className="right-1 -top-1" />
                  </span>
                  {t.shortLabel}
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {helpOpen && <HelpModal role={helpRole} onClose={() => setHelpOpen(false)} />}

      {user?.preferences?.aiAssistant !== false && (!isSurveyOrRaterSetup || submittedPath === location.pathname) && (
        <ChatBot context={chatContext} liftForBottomNav={showBottomNav} />
      )}
    </div>
  );
}
