import ClientPledgePage from './survey/clientPm/ClientPledgePage.jsx';
import ManagerPledgePage from './survey/team/ManagerPledgePage.jsx';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { AuthProvider } from './survey/auth/AuthContext';
import { useAuth } from './survey/auth/useAuth';
import { api } from './survey/api/client';
import LoginPage from './survey/auth/LoginPage';
import ResetPasswordPage from './survey/auth/ResetPasswordPage';
import LandingPage from './survey/LandingPage';
import { ToastProvider } from './survey/components/Toast';
import { useToast } from './survey/components/useToast';
import { ConfirmProvider } from './survey/components/ConfirmDialog';
import LoadingState from './survey/components/LoadingState';
import ConsentGate from './survey/legal/ConsentGate';
import ProfileGate from './survey/auth/ProfileGate';
import DeletionPendingGate from './survey/account/DeletionPendingGate';
import { needsConsentGate } from './survey/legal/policy';
import { savePendingCompare } from './survey/compare/pendingCompare';
import { parseAuthPath, codesFromPath } from './survey/utils/authPath';
import { isSelf } from './survey/utils/ownSubmissions.js';

// 行銷頁不是首次進站的關鍵路徑（大多數訪客只會看到 LandingPage／登入頁），
// 獨立拆成各自的 chunk，避免 ShowcasePage 引入的圖表元件（雷達圖／熱力圖）
// 灌進每個人都要下載的主要 bundle。
const CompanyCheckPage = lazy(() => import('./survey/marketing/CompanyCheckPage'));
const AboutPage = lazy(() => import('./survey/marketing/AboutPage'));
const HowItWorksPage = lazy(() => import('./survey/marketing/HowItWorksPage'));
const ShowcasePage = lazy(() => import('./survey/marketing/ShowcasePage'));
const FaqPage = lazy(() => import('./survey/marketing/FaqPage'));
const LegalPage = lazy(() => import('./survey/marketing/LegalPage'));
const FrameworkPage = lazy(() => import('./survey/marketing/FrameworkPage'));
const AiMaturityPage = lazy(() => import('./survey/marketing/AiMaturityPage'));
const GuidePage = lazy(() => import('./survey/marketing/GuidePage'));

// AppShell（整個已登入後的系統：作答、雷達圖、教練／管理後台）過去是靜態 import，
// 跟 LandingPage／LoginPage 綁在一起，導致每個訪客（含還沒登入、只是看首頁的人）
// 都得下載雷達圖、題庫資料、OnboardingBanner 等登入後才用得到的程式碼。改成
// lazy() 之後這些只在真的登入成功、掛載 AppShell 時才下載。
const AppShell = lazy(() => import('./survey/AppShell'));
const EngageAnswerPage = lazy(() => import('./survey/engagement/EngageAnswerPage'));

// '/welcome'：登入後也能回到首頁（行銷首頁）；'/' 對已登入的人是 AppShell（會導到我的評量或預設評量）。
const MARKETING_PATHS = ['/ai-check', '/about', '/how-it-works', '/showcase', '/faq', '/privacy', '/terms', '/framework', '/welcome'];
// 各評測的說明頁（/guide/:評量 id）是動態路徑，另外以前綴判斷。
const isMarketingPath = (p) => MARKETING_PATHS.includes(p) || p.startsWith('/guide/');

function MarketingFallback() {
  return <LoadingState fullScreen />;
}

function readResetToken() {
  const params = new URLSearchParams(window.location.search);
  return params.get('reset');
}

// 報到碼：?join=碼（QR 報到連結），或 /join/碼（8 碼）。
function readJoinCode(pathname) {
  const params = new URLSearchParams(window.location.search);
  return params.get('join') ?? codesFromPath(pathname).joinCode;
}

// 邀請連結（Sprint 19）：?invite=邀請碼。每位學員一組專屬連結，綁定 Email、14 天有效、只能用一次。
// 也接受 /join/碼（10 碼）的寫法（Sprint 53）。
function readInviteCode(pathname) {
  const params = new URLSearchParams(window.location.search);
  return params.get('invite') ?? codesFromPath(pathname).inviteCode;
}

// 主管邀請連結：?manager=碼（docs/MANAGER_ROLE.md）。登入後先看保密聲明，不會加入班級。
function readManagerCode() {
  const params = new URLSearchParams(window.location.search);
  return params.get('manager') ?? params.get('client');
}
// 客戶窗口邀請連結 ?client=碼（docs/CLIENT_PM_ROLE.md）：流程和主管邀請相同，只有查詢、聲明頁與註冊欄位不同。
const isClientInvite = () => { const p = new URLSearchParams(window.location.search); return !p.has('manager') && p.has('client'); };

// Email 驗證信的連結：?verify=token（推廣期，見 server/src/lib/emailVerification.js）。
function readVerifyToken() {
  const params = new URLSearchParams(window.location.search);
  return params.get('verify');
}

// DISC 同事風格對照連結：?compare=碼（見 server/src/lib/styleCompare.js）。
function readCompareCode() {
  const params = new URLSearchParams(window.location.search);
  return params.get('compare');
}

// 追蹤 360° 評分邀請信的連結：?pulse=id（見 server/src/lib/pulse360.js）。
function readPulseId() {
  const params = new URLSearchParams(window.location.search);
  return params.get('pulse');
}

// 推廣用的專用連結：/start 直接打開註冊畫面（試用帳號）。

const MARKETING_TITLES = {
  '/about': '平台理念', '/how-it-works': '功能總覽', '/showcase': '範例報告', '/faq': '常見問題',
  '/ai-check': '免費 AI 成熟度量表', '/privacy': '隱私權政策', '/terms': '服務條款', '/framework': '領導力羅盤八向評測', '/welcome': '首頁',
};

function AppRoutes() {
  const { user, ready, refreshUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [resetToken, setResetToken] = useState(readResetToken);
  // 登入入口有自己的網址（/login、/register、/forgot-password、/join/:代碼、/start），用瀏覽器歷史紀錄，返回鍵行為正確。
  const authRoute = parseAuthPath(location.pathname);
  const [joinCode] = useState(() => readJoinCode(location.pathname));
  // null＝讀取中或無代碼；'invalid'＝代碼失效；否則為 { groupName, assessmentId, ... }
  const [joinInfo, setJoinInfo] = useState(null);
  const [joinResolved, setJoinResolved] = useState(false);
  const [managerCode, setManagerCode] = useState(readManagerCode);
  const [openedByManagerLink] = useState(() => Boolean(readManagerCode())); // 接受邀請後 managerCode 會清掉，這個不會
  const [clientInvite] = useState(isClientInvite);
  const [managerInfo, setManagerInfo] = useState(null);
  useEffect(() => {
    if (user || !managerCode) return undefined;
    let active = true;
    (clientInvite ? api.clientInviteInfo : api.managerInviteInfo)(managerCode).then((d) => active && setManagerInfo(d)).catch((e) => active && setManagerInfo({ error: e.message || '邀請無法使用' }));
    return () => { active = false; };
  }, [user, managerCode, clientInvite]);
  const joining = Boolean(user && joinCode && !joinResolved);

  // 邀請連結：未登入時先查「誰邀請你加入哪個班」（null＝讀取中；{ error, code }＝失效；否則為邀請資訊）。
  const [inviteCode] = useState(() => readInviteCode(location.pathname));
  const [inviteInfo, setInviteInfo] = useState(null);
  const [inviteResult, setInviteResult] = useState(null); // LoginPage 用邀請碼註冊／登入後回報
  const [inviteResolved, setInviteResolved] = useState(false);
  const openedLoggedIn = useRef(null);
  const showToast = useToast();
  const inviting = Boolean(user && inviteCode && !inviteResolved);

  // 同事風格對照連結：先記下代碼（做完 DISC 後由結果頁的對照區塊自動接受），未登入時查邀請人姓名給註冊頁的橫幅；
  // 登入後依有沒有做過 DISC 導到作答或分析頁。與報到碼一樣，導頁完成前不掛 AppShell，避免被預設路由搶先導走。
  const [compareCode] = useState(() => {
    const code = readCompareCode();
    if (code) savePendingCompare(code);
    return code;
  });
  const [compareInfo, setCompareInfo] = useState(null);
  const [compareResolved, setCompareResolved] = useState(false);
  const comparing = Boolean(user && compareCode && !compareResolved);
  useEffect(() => {
    if (user || !compareCode) return undefined;
    let active = true;
    api.publicCompareInfo(compareCode)
      .then((info) => active && setCompareInfo(info))
      .catch((e) => active && setCompareInfo({ error: e.message || '對照連結無法使用' }));
    return () => { active = false; };
  }, [user, compareCode]);
  useEffect(() => {
    if (!user || !compareCode || compareResolved) return undefined;
    let active = true;
    api.mySubmissions()
      .then((subs) => {
        if (!active) return;
        const hasDisc = subs.some((s) => s.assessmentId === 'disc' && isSelf(s));
        navigate(hasDisc ? '/analysis/disc' : '/survey/disc', { replace: true });
      })
      .catch(() => {})
      .finally(() => { if (active) setCompareResolved(true); });
    return () => { active = false; };
  }, [user, compareCode, compareResolved, navigate]);

  // 登出（或登入過期）之後回到登入頁，而不是行銷首頁：剛登出的人多半是要換帳號再登入。
  const wasLoggedIn = useRef(false);
  const onMarketing = isMarketingPath(location.pathname);
  useEffect(() => {
    if (user) { wasLoggedIn.current = true; return; }
    if (wasLoggedIn.current && ready) {
      wasLoggedIn.current = false;
      if (!onMarketing) navigate('/login', { replace: true });
    }
  }, [user, ready, onMarketing, navigate]);

  // 追蹤評分連結：登入後導到 360° 頁並打開那一份（未登入時先顯示登入畫面）。
  const [pulseId] = useState(readPulseId);
  const pulseHandled = useRef(false);
  useEffect(() => {
    if (!user || !pulseId || pulseHandled.current) return;
    pulseHandled.current = true;
    navigate('/360', { replace: true, state: { pulseId } });
  }, [user, pulseId, navigate]);

  // 驗證信連結：不論有沒有登入都先驗證，結果用提示說明；已登入時順便更新帳號狀態（可能已自動入班、轉為一般學員）。
  const [verifyToken] = useState(readVerifyToken);
  const verifyStarted = useRef(false);
  useEffect(() => {
    if (!verifyToken || !ready || verifyStarted.current) return;
    verifyStarted.current = true;
    const params = new URLSearchParams(window.location.search);
    params.delete('verify');
    const rest = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`);
    api.verifyEmail(verifyToken)
      .then((r) => {
        const joined = r?.joinedGroups ?? [];
        showToast(joined.length ? `Email 已驗證，已幫你加入「${joined.map((g) => g.name).join('」「')}」。` : 'Email 已驗證，謝謝！', 'success');
        if (user) refreshUser().catch(() => {});
      })
      .catch((e) => showToast(e?.message || '驗證連結無效或已過期', 'error'));
  }, [verifyToken, ready, user, refreshUser, showToast]);

  // 重設完成（或按「返回登入」）：清掉網址上的 ?reset=，直接到登入頁。
  const clearReset = () => {
    setResetToken(null);
    navigate('/login', { replace: true });
  };

  // 使用者只要「已登入」且網址帶著報到代碼，就自動加入該班並導向作答頁——不論這個
  // 登入狀態是剛才用 LoginPage 表單註冊/登入拿到的，還是原本就已登入、現在才掃到
  // （另一個）班級的 QR，統一走這一條路徑處理，不在 LoginPage 裡另外自己 navigate。
  // 註冊/登入時 API 本身已經帶 joinCode 把人加進班了，這裡的 api.joinGroup() 在那種
  // 情況下只是再確認一次（冪等、不會重複加入），主要目的是拿到 assessmentId 來導頁。
  // 關鍵是：一定要等這裡 navigate() 真的换到目標網址之後（joinResolved 才會變
  // true），才讓下面把 <AppShell/> 掛載出來——不然 AppShell 自己的預設路由（對還沒
  // 换成目標路徑的網址做重導）會搶在前面把使用者導去 /home。
  useEffect(() => {
    if (!user || !joinCode) return undefined;
    let active = true;
    api
      .joinGroup(joinCode)
      .then((joinedGroup) => {
        if (!active) return;
        navigate(`/survey/${joinedGroup.assessmentId}`, { replace: true });
      })
      .catch((e) => {
        // 代碼無效或已撤銷：忽略，使用者仍可正常使用系統；但「限定網域／名額已滿」要告訴使用者原因。
        if (e?.code === 'JOIN_EMAIL_NOT_ALLOWED' || e?.code === 'CLASS_FULL') showToast(e.message, 'error');
      })
      .finally(() => { if (active) setJoinResolved(true); });
    return () => {
      active = false;
    };
  }, [user, joinCode, navigate, showToast]);

  // 未登入時先查一次班級資訊，用於 LoginPage 上方的橫幅。
  useEffect(() => {
    if (user || !joinCode) return undefined;
    let active = true;
    api
      .publicJoinInfo(joinCode)
      .then((info) => active && setJoinInfo(info))
      .catch(() => active && setJoinInfo('invalid'));
    return () => {
      active = false;
    };
  }, [user, joinCode]);

  // 邀請連結的處理（Sprint 19）：
  //  - 開連結時「已經登入」：直接用邀請碼兌換（Email 要和邀請相符，不符會說明原因）。
  //  - 開連結時未登入：LoginPage 用邀請碼註冊／登入，結果由 handleInviteResult 帶回來，這裡負責導頁。
  //  - 邀請已失效（LoginPage 沒有帶碼）：登入後沒有東西要處理，直接放行。
  useEffect(() => {
    if (ready && openedLoggedIn.current === null) openedLoggedIn.current = Boolean(user);
  }, [ready, user]);

  useEffect(() => {
    if (user || !inviteCode) return undefined;
    let active = true;
    api
      .publicInviteInfo(inviteCode)
      .then((info) => active && setInviteInfo(info))
      .catch((e) => active && setInviteInfo({ error: e.message || '邀請無法使用', code: e.code }));
    return () => { active = false; };
  }, [user, inviteCode]);

  useEffect(() => {
    if (!user || !inviteCode || inviteResolved) return undefined;
    let active = true;
    const done = () => {
      if (!active) return;
      window.history.replaceState({}, '', window.location.pathname);
      setInviteResolved(true);
    };
    const go = (joinedGroup) => navigate(`/survey/${joinedGroup.assessmentId}`, { replace: true });
    if (openedLoggedIn.current === true) {
      api.redeemInvite(inviteCode)
        .then((g) => { if (active) go(g); })
        .catch((e) => showToast(e.message || '加入班級失敗', 'error'))
        .finally(done);
    } else if (inviteResult) {
      if (inviteResult.joinedGroup) go(inviteResult.joinedGroup);
      else if (inviteResult.inviteError) showToast(inviteResult.inviteError.error, 'error');
      done();
    } else if (inviteInfo?.error) {
      done();
    }
    return () => { active = false; };
  }, [user, inviteCode, inviteResolved, inviteResult, inviteInfo, navigate, showToast]);

  // 分頁標題（Sprint 8 驗收條件 8.8）：只管行銷頁與未登入畫面；登入後由 AppShell
  // 依功能頁設定——effect 是子元件先跑，這裡若也寫就會把 AppShell 的蓋掉。
  const isMarketing = isMarketingPath(location.pathname);
  useEffect(() => {
    if (user && !isMarketing) return;
    const authTitle = { login: '登入', register: '註冊', forgot: '忘記密碼', join: '加入班級', start: '免費試用' }[authRoute?.kind];
    const name = MARKETING_TITLES[location.pathname] ?? (location.pathname.startsWith('/guide/') ? '評測說明' : null) ?? (!user && (authTitle || joinCode || inviteCode) ? (authTitle ?? '加入班級') : null);
    document.title = name ? `${name}｜榕光評測` : '榕光評測｜職能評量與發展平台';
  }, [user, isMarketing, location.pathname, authRoute?.kind, joinCode, inviteCode]);

  // 行銷／說明頁（理念、功能總覽、範例報告、常見問題）不論登入與否都能直接用
  // 網址開啟——登入後導覽列的 CTA 會自動改成「前往我的評量」，不強制導回
  // AppShell，讓已登入的使用者也能把連結分享給還沒有帳號的同事。
  if (isMarketingPath(location.pathname)) {
    // 行銷頁的按鈕：預設去 /login；「立即開始」等要註冊的按鈕傳 'register'（onClick 直接綁會傳 event，視為登入）。
    const enterLogin = (mode) => navigate(mode === 'register' ? '/register' : '/login');
    return (
      <Suspense fallback={<MarketingFallback />}>
        <Routes>
          <Route path="/about" element={<AboutPage loggedIn={!!user} onEnter={enterLogin} />} />
          <Route path="/how-it-works" element={<HowItWorksPage loggedIn={!!user} onEnter={enterLogin} />} />
          <Route path="/showcase" element={<ShowcasePage loggedIn={!!user} onEnter={enterLogin} />} />
          <Route path="/faq" element={<FaqPage loggedIn={!!user} onEnter={enterLogin} />} />
          <Route path="/privacy" element={<LegalPage kind="privacy" loggedIn={!!user} onEnter={enterLogin} />} />
          <Route path="/terms" element={<LegalPage kind="terms" loggedIn={!!user} onEnter={enterLogin} />} />
          <Route path="/welcome" element={<LandingPage loggedIn={!!user} onEnter={enterLogin} />} />
          <Route path="/framework" element={<FrameworkPage loggedIn={!!user} onEnter={enterLogin} />} />
          <Route path="/ai-check" element={<AiMaturityPage />} />
          <Route path="/guide/:assessmentId" element={<GuidePage loggedIn={!!user} onEnter={enterLogin} />} />
        </Routes>
      </Suspense>
    );
  }

  // 敬業度調查的匿名填答頁：不看登入狀態。代碼在 # 後面，不會送到伺服器日誌。
  if (location.pathname === '/engage') return <Suspense fallback={<MarketingFallback />}><EngageAnswerPage /></Suspense>;

  // 忘記密碼重設連結優先（未登入狀態下處理）。
  if (resetToken && !user) {
    return <ResetPasswordPage token={resetToken} onDone={clearReset} />;
  }

  if (!ready || joining || inviting || comparing) {
    return <LoadingState fullScreen />;
  }
  // 還沒同意目前版本政策的既有用戶：先看到同意畫面（政策還是草稿時不擋，見 legal/policy.js）。
  if (user?.deletionScheduledFor) return <DeletionPendingGate />;
  // 第一次登入（或舊帳號）還沒填會員資料：一頁填完，政策同意也在同一頁（Sprint 52）。
  if (user?.needsProfile) return <ProfileGate />;
  if (user && needsConsentGate(user)) return <ConsentGate />;
  const PledgePage = clientInvite ? ClientPledgePage : ManagerPledgePage;
  if (user && managerCode) return <PledgePage code={managerCode} onDone={(to) => { setManagerCode(null); navigate(to, { replace: true }); }} />;
  // 專用入口 /company-check：陌生用戶直接做企業 AI 成熟度評測。未登入看入口頁（Google／Email 連結）；登入後直接進評測。
  if (location.pathname === '/company-check') {
    if (user) return <Navigate to="/company-maturity" replace />;
    return <Suspense fallback={<LoadingState fullScreen />}><CompanyCheckPage /></Suspense>;
  }
  // 已登入的人開到登入入口網址（例如從舊書籤、返回鍵）：回到系統首頁。報到碼／邀請碼已在上面處理完才會走到這裡。
  // 帶代碼的連結（報到、邀請、主管、風格對照、追蹤 360°）登入後各有自己的目的地，這裡不能搶先導走。
  const hasOwnDestination = Boolean(joinCode || inviteCode || compareCode || pulseId || openedByManagerLink);
  // 一般登入：外框等到了目的頁才出現。以前先在 / 顯示選單再轉去 /home，使用者若剛好在那一瞬間點選單，
  // 會被隨後的自動導頁蓋掉。
  if (user && !hasOwnDestination && (authRoute || location.pathname === '/')) {
    const defaultAid = user.preferences?.defaultAssessmentId;
    return <Navigate to={defaultAid ? `/survey/${defaultAid}` : '/home'} replace />;
  }
  if (user && authRoute) return <Navigate to="/" replace />;
  if (user) {
    return (
      <Suspense fallback={<LoadingState fullScreen />}>
        <AppShell />
      </Suspense>
    );
  }
  const trialStart = authRoute?.kind === 'start' && !joinCode && !inviteCode;
  if (authRoute || joinCode || inviteCode || managerCode || compareCode || pulseId) {
    return (
      <LoginPage
        route={authRoute?.kind ?? null}
        onNavigate={(path, opts) => navigate(path, opts)}
        trialStart={trialStart}
        compareInfo={compareCode ? (compareInfo ?? {}) : null}
        onBack={joinCode || inviteCode || managerCode ? undefined : () => navigate('/')}
        joinCode={joinCode}
        joinInfo={joinInfo}
        inviteCode={inviteCode}
        inviteInfo={inviteInfo}
        managerCode={managerCode}
        clientInvite={clientInvite}
        managerInfo={managerInfo}
        onInviteResult={setInviteResult}
      />
    );
  }
  return <LandingPage onEnter={(mode) => navigate(mode === 'register' ? '/register' : '/login')} />;
}

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <ConfirmProvider>
          <AppRoutes />
        </ConfirmProvider>
      </ToastProvider>
    </AuthProvider>
  );
}
