import { useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './useAuth';
import { api } from '../api/client';
import GoogleSignInButton from './GoogleSignInButton';
import PasswordField from './PasswordField';
import { COMPANY_SIZE_OPTIONS } from './profileFields';
import JoinClassBanner from '../components/JoinClassBanner';
import InviteBanner from '../components/InviteBanner';
import { ToastContext } from '../components/useToast';
import { extractInviteCode } from '../utils/inviteCode';
import { formatDate } from '../utils/format';

function readUrlParams() {
  const p = new URLSearchParams(window.location.search);
  return {
    fromAI: p.get('register') === '1' || p.get('from') === 'ai',
    name: p.get('name') ?? '',
    email: p.get('email') ?? '',
  };
}

/**
 * 登入／註冊入口（Sprint 53）。網址就是狀態：/login、/register、/join（輸入邀請碼）、/join/:代碼、/forgot-password、/start。
 * `onNavigate` 由 App 傳入（用瀏覽器歷史紀錄切換，返回鍵正確）；沒有傳時（單元測試單獨渲染）改用元件內的狀態。
 * 有邀請碼／報到碼時網址不再變動（代碼要留在網址上），分頁切換用元件內的狀態。
 */
export default function LoginPage({ route = null, onNavigate = null, onBack, joinCode, joinInfo, inviteCode, inviteInfo, onInviteResult, trialStart = false, compareInfo = null, managerCode = null, managerInfo = null }) {
  const { login, register, loginWithGoogle } = useAuth();
  const showToast = useContext(ToastContext);
  const [{ fromAI, name: prefillName, email: prefillEmail }] = useState(readUrlParams);
  // 邀請連結（Sprint 19）：邀請有效時 Email 與姓名由邀請帶入（Email 鎖定，伺服器也會強制）；
  // 邀請失效時照一般登入／註冊處理，只多一則說明。inviteInfo 為 null 表示還在查詢。
  const inviteOk = Boolean(inviteCode && inviteInfo && !inviteInfo.error);
  // 主管邀請：Email 由邀請帶入並鎖定；登入後由 App 顯示保密聲明，這裡不加入班級。
  const managerOk = Boolean(managerCode && managerInfo && !managerInfo.error);
  const lockedEmail = inviteOk ? inviteInfo.email : managerOk ? managerInfo.email : null;
  const hasCode = Boolean(joinCode || inviteCode || managerCode);
  const routed = Boolean(onNavigate) && !hasCode && ['login', 'register', 'join', 'forgot'].includes(route);

  // 登入／註冊：有網址就看網址，否則看元件內狀態。
  const [modeOverride, setModeOverride] = useState(null);
  const defaultMode = managerOk ? (managerInfo.accountExists ? 'login' : 'register') : inviteOk ? (inviteInfo.accountExists ? 'login' : 'register') : (fromAI || joinCode || trialStart || compareInfo || route === 'register' || route === 'join' ? 'register' : 'login');
  const mode = (routed && route !== 'forgot' ? (route === 'login' ? 'login' : 'register') : null) ?? modeOverride ?? defaultMode;
  const goMode = (next) => {
    setError(''); setGoogleSignup(null);
    if (routed) onNavigate(next === 'login' ? '/login' : '/register', { replace: true });
    else setModeOverride(next);
  };
  // 註冊的兩條路：我自己註冊／我有邀請碼（邀請碼不再藏在最底下）。
  const [entryOverride, setEntryOverride] = useState(null);
  const entry = (routed ? (route === 'join' ? 'invite' : 'self') : null) ?? entryOverride ?? 'self';
  const goEntry = (next) => {
    setError('');
    if (routed) onNavigate(next === 'invite' ? '/join' : '/register', { replace: true });
    else setEntryOverride(next);
  };
  // 忘記密碼：有網址就看網址，否則看元件內狀態。
  const [forgotLocal, setForgotLocal] = useState(false);
  const forgot = route === 'forgot' || forgotLocal;
  const openForgot = () => { setError(''); if (routed) onNavigate('/forgot-password'); else setForgotLocal(true); };
  const closeForgot = () => { setError(''); if (routed && route === 'forgot') onNavigate('/login', { replace: true }); setForgotLocal(false); };

  const [form, setForm] = useState({ name: prefillName || undefined, email: prefillEmail, password: '' });
  const nameValue = form.name ?? (inviteOk ? inviteInfo.name : managerOk ? managerInfo.name : '') ?? '';
  const emailValue = lockedEmail ?? form.email;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [agreed, setAgreed] = useState(false);
  // 兩步驟驗證（教練、管理員自己開啟後）：密碼對了伺服器回 TOTP_REQUIRED，這時才顯示驗證碼欄位。
  const [needTotp, setNeedTotp] = useState(false);
  const [totp, setTotp] = useState('');

  // Google 登入（Sprint 52）：伺服器有設定 Client ID 才顯示；有 Google 時 Email 表單收在「改用 Email」後面。
  const [googleClientId, setGoogleClientId] = useState(null);
  const [emailOpen, setEmailOpen] = useState(false);
  const [googleCredential, setGoogleCredential] = useState(null); // 教練／管理員要輸入驗證碼時暫存
  const [linkNeeded, setLinkNeeded] = useState(false); // Google 的 Email 已用密碼註冊、信箱沒驗證：引導先登入再連結
  useEffect(() => {
    let alive = true;
    Promise.resolve().then(() => api.authProviders?.())
      .then((d) => { if (alive) setGoogleClientId(d?.googleClientId ?? null); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  const showEmailForm = !googleClientId || emailOpen;
  // 點「改用 Email」（或被引導到 Email 登入）後：捲到表單並聚焦第一個還沒填的欄位，手機上不必自己往下找。
  const emailFormRef = useRef(null);
  const [focusTick, setFocusTick] = useState(0);
  useEffect(() => {
    if (!focusTick) return;
    const f = emailFormRef.current;
    if (!f) return;
    f.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    const inputs = [...f.querySelectorAll('input:not([readonly]):not([type=checkbox])')];
    (inputs.find((i) => !i.value) ?? inputs[0])?.focus({ preventScroll: true });
  }, [focusTick]);

  // 新的 Google 使用者：建立帳號前先在這裡同意政策並填會員資料（Sprint 52-B）。
  const [googleSignup, setGoogleSignup] = useState(null); // { credential, email, name }
  const googleSignIn = async (credential, extra = {}) => {
    setError(''); setLinkNeeded(false);
    setBusy(true);
    try {
      const result = await loginWithGoogle({
        credential, ...extra, ...(managerOk ? { managerInvite: managerCode } : {}), ...(joinCode ? { joinCode } : {}), ...(inviteOk ? { inviteCode } : {}),
      });
      if (result?.signupRequired) { setGoogleSignup({ credential, email: result.email, name: result.name }); return; }
      if (result?.linkedExisting) showToast?.('已把 Google 連結到你原本的帳號，之後可以直接用 Google 登入。', 'success');
      if (inviteOk) onInviteResult?.({ joinedGroup: result?.joinedGroup ?? null, inviteError: result?.inviteError ?? null });
    } catch (err) {
      if (err.code === 'TOTP_REQUIRED') { setGoogleCredential(credential); setError(''); }
      else if (err.code === 'LINK_REQUIRES_VERIFIED_EMAIL') {
        // 這個 Email 已經用密碼註冊：直接帶到 Email 登入，並說明怎麼連結（先登入，或忘記密碼先重設）。
        setGoogleSignup(null); setLinkNeeded(true); setEmailOpen(true); setFocusTick((t) => t + 1);
        if (err.email) setForm((f) => ({ ...f, email: err.email }));
        goMode('login');
        setError(err.message);
      } else setError(err.message || 'Google 登入失敗，請再試一次');
    } finally {
      setBusy(false);
    }
  };

  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  // 登入/註冊成功後要導去哪一頁，統一交給 App.jsx 的 effect 處理（它會等網址真的
  // 換到目標評量頁之後才掛載 AppShell），這裡不自己 navigate——否則會跟 AppShell
  // 自己的預設路由（對尚未换成目標路徑的網址做重導）互相搶跑，導致頁面被搶先導去
  // /home。
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    // 註冊一定要同意隱私權政策與服務條款（伺服器端也會擋；這裡先講清楚原因）。
    if (mode === 'register' && !agreed) {
      setError('請先勾選「我已閱讀並同意隱私權政策與服務條款」');
      return;
    }
    setBusy(true);
    try {
      const base = { name: nameValue, email: emailValue, password: form.password };
      let result;
      if (mode === 'register') result = await register({ ...base, acceptPolicy: true, ...(managerOk ? { managerInvite: managerCode } : {}), ...(joinCode ? { joinCode } : {}), ...(inviteOk ? { inviteCode } : {}) });
      else result = await login({ email: base.email, password: base.password, ...(needTotp && totp.trim() ? { totpCode: totp.trim() } : {}), ...(joinCode ? { joinCode } : {}), ...(inviteOk ? { inviteCode } : {}) });
      // 把邀請的結果交給 App 導頁（或顯示邀請有問題的原因）；登入／註冊成功後這個畫面會被換掉。
      if (inviteOk) onInviteResult?.({ joinedGroup: result?.joinedGroup ?? null, inviteError: result?.inviteError ?? null });
    } catch (err) {
      if (err.code === 'TOTP_REQUIRED') { setNeedTotp(true); setError(''); }
      else setError(err.message || '發生錯誤，請稍後再試');
    } finally {
      setBusy(false);
    }
  };

  // 卡片底部只顯示「一句」對應目前情境的說明（Google／Email 登入／Email 註冊／邀請碼），不同時出現互相矛盾的句子。
  const hint = (() => {
    if (forgot) return null;
    if (mode === 'register' && entry === 'invite' && !hasCode) return '邀請碼在教練寄給你的邀請信或報到連結裡，不確定的話請向教練確認。';
    if (inviteCode && inviteOk) {
      return inviteInfo.accountExists
        ? '這個 Email 已經有帳號，請登入，登入後會自動加入班級。'
        : `邀請有效至 ${formatDate(inviteInfo.expiresAt)}。設定密碼並同意條款後，會自動加入班級。`;
    }
    if (!showEmailForm) return '第一次用 Google 登入，會先請你補充公司與職稱並同意條款，不用另外設定密碼。';
    if (mode === 'register') return null; // 密碼規則與同意說明就在表單裡
    return 'forgot';
  })();

  const BASE = import.meta.env.BASE_URL;
  const showChooser = mode === 'register' && !hasCode && !forgot;
  const inviteEntry = showChooser && entry === 'invite';

  return (
    <main className="min-h-screen lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <BrandPanel />
      <div className="flex items-center justify-center px-4 py-10 sm:px-8 lg:px-12 lg:py-14">
      <div className="w-full max-w-md lg:max-w-[480px]">
        {onBack && (
          <button
            onClick={onBack}
            className="mb-4 flex min-h-[44px] items-center gap-1 text-sm text-ink-50 hover:text-ink-700 transition-colors"
          >
            ← 返回首頁
          </button>
        )}
        <header className="mb-7 text-center lg:hidden">
          <img
            src={`${BASE}favicon.svg`}
            alt=""
            className="mx-auto mb-4 h-14 w-14"
          />
          <h1 className="font-serif text-2xl font-bold tracking-tight text-ink-700 sm:text-3xl">
            榕光評測
          </h1>
          <p className="mt-2 font-serif text-base tracking-[0.08em] text-brass-500">看清落點，走好下一步。</p>
          <p className="mt-1 text-sm text-ink-100">登入後即可作答並查看你的專屬能力分析</p>
        </header>

        {managerCode ? (
          <div role={managerInfo?.error ? 'alert' : 'status'} className="mb-5 rounded-md bg-ink-700 px-5 py-4 text-paper-50">
            <div className="mb-1 font-serif text-sm font-semibold">{!managerInfo ? '正在確認您的邀請' : managerInfo.error ? '主管邀請無法使用' : '邀請您以主管身分加入'}</div>
            <div className="text-xs leading-relaxed text-paper-50/80">{!managerInfo ? '請稍候。' : managerInfo.error ?? `${managerInfo.groupName}。${managerInfo.accountExists ? '登入' : '註冊'}後會先請您閱讀主管保密聲明，再看到您負責的成員。`}</div>
          </div>
        ) : inviteCode ? (
          <InviteBanner info={inviteInfo} />
        ) : joinCode ? (
          <JoinClassBanner info={joinInfo} />
        ) : compareInfo ? (
          <div className="mb-5 rounded-md bg-ink-700 px-5 py-4 text-paper-50">
            <div className="mb-1 font-serif text-sm font-semibold">
              {compareInfo.error ? '對照連結無法使用' : compareInfo.ownerName ? `${compareInfo.ownerName} 邀請你比較 DISC 風格` : '同事邀請你比較 DISC 風格'}
            </div>
            <div className="text-xs leading-relaxed text-paper-50/75">
              {compareInfo.error
                ? `${compareInfo.error}你仍然可以註冊，免費使用 AI 職能與 DISC 評測。`
                : '註冊（已有帳號就登入）後先做 DISC 行為風格評測（約 8–11 分鐘），就能看到你們兩人的風格和合作建議。只分享 DISC 風格，隨時可以取消。'}
            </div>
          </div>
        ) : trialStart ? (
          <div className="mb-5 rounded-md bg-ink-700 px-5 py-4 text-paper-50">
            <div className="mb-1 font-serif text-sm font-semibold">免費試用</div>
            <div className="text-xs leading-relaxed text-paper-50/75">
              註冊就能開始：AI 職能評測、DISC 行為風格評測，做完立即看報告，之後隨時回來看自己的紀錄。
            </div>
          </div>
        ) : (
          fromAI && (
            <div className="mb-5 rounded-md bg-ink-700 px-5 py-4 text-paper-50">
              <div className="font-serif text-sm font-semibold mb-1">歡迎來自 AI 轉型評估</div>
              <div className="text-xs text-paper-50/75 leading-relaxed">
                建立免費帳號，立即開始 AI 職能評測，取得個人化能力分析報告。
              </div>
            </div>
          )
        )}

        <div className="rounded-md bg-paper-50 px-6 py-7 shadow-card ring-1 ring-paper-300">
          {forgot ? (
            <ForgotPasswordForm initialEmail={emailValue} onBack={closeForgot} />
          ) : (<>
          <div role="tablist" aria-label="登入或註冊" className="mb-6 grid grid-cols-2 gap-1 rounded-sm bg-paper-200 p-1 text-sm font-semibold">
            {[
              ['login', '登入'],
              ['register', '註冊'],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={mode === key}
                onClick={() => goMode(key)}
                className={`min-h-[44px] rounded-sm py-2 transition-colors ${
                  mode === key ? 'bg-paper-50 text-ink-700 shadow-sm' : 'text-ink-100 hover:text-ink-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {showChooser && (
            <div role="radiogroup" aria-label="註冊方式" className="mb-5 grid grid-cols-2 gap-2">
              {[['self', '我自己註冊'], ['invite', '我有邀請碼']].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={entry === key}
                  onClick={() => goEntry(key)}
                  className={`min-h-[44px] rounded-sm border px-3 py-2 text-sm font-semibold transition-colors ${
                    entry === key ? 'border-ink-700 bg-ink-700 text-paper-50' : 'border-[color:var(--border-strong)] bg-paper-50 text-ink-700 hover:bg-paper-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {inviteEntry ? (
            <InviteCodeForm />
          ) : (<>
          {googleClientId && (
            <div className="mb-5 space-y-3">
              {googleSignup ? (
                <GoogleSignupForm
                  signup={googleSignup}
                  busy={busy}
                  error={error}
                  onCancel={() => { setGoogleSignup(null); setError(''); }}
                  onSubmit={(extra) => googleSignIn(googleSignup.credential, { acceptPolicy: true, ...extra })}
                />
              ) : (<>
              <GoogleSignInButton clientId={googleClientId} onCredential={(c) => googleSignIn(c)} />
              {googleCredential && (
                <form onSubmit={(e) => { e.preventDefault(); if (totp.trim()) googleSignIn(googleCredential, { totpCode: totp.trim() }); }} className="space-y-3">
                  <Field label="驗證碼" hint="打開驗證 App，輸入 6 位數驗證碼；手機不在身邊可以輸入備用碼">
                    <input value={totp} onChange={(e) => setTotp(e.target.value)} inputMode="numeric" autoComplete="one-time-code" autoFocus className="input" placeholder="6 位數驗證碼或備用碼" />
                  </Field>
                  <button type="submit" disabled={busy} className="btn-primary w-full py-2.5">驗證並登入</button>
                </form>
              )}
              {!showEmailForm && error && (
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-600">{error}</p>
              )}
              <div className="flex items-center gap-3 text-xs text-ink-100" aria-hidden="true"><span className="h-px flex-1 bg-paper-300" />或<span className="h-px flex-1 bg-paper-300" /></div>
              {!emailOpen && (
                <p className="text-center text-sm">
                  <button type="button" onClick={() => { setEmailOpen(true); setError(''); setFocusTick((t) => t + 1); }} className="min-h-[44px] font-semibold text-ink-700 underline underline-offset-2">沒有 Google 帳號？改用 Email 登入或註冊</button>
                </p>
              )}
              </>)}
            </div>
          )}
          {!googleSignup && showEmailForm && (<>
          <form ref={emailFormRef} onSubmit={submit} className="scroll-mt-4 space-y-4">
            {mode === 'register' && (
              <Field label="姓名">
                <input
                  type="text"
                  value={nameValue}
                  onChange={update('name')}
                  autoComplete="name"
                  className="input"
                  placeholder="你的姓名"
                />
              </Field>
            )}
            <Field label="Email">
              <input
                type="email"
                value={emailValue}
                onChange={update('email')}
                autoComplete="email"
                readOnly={Boolean(lockedEmail)}
                aria-readonly={Boolean(lockedEmail) || undefined}
                className={`input ${lockedEmail ? 'cursor-not-allowed bg-paper-200 text-ink-100' : ''}`}
                placeholder="you@example.com"
              />
              {lockedEmail && <span className="mt-1 block text-xs text-slate-400">這是教練邀請你的 Email，無法修改。</span>}
            </Field>
            <PasswordField
              value={form.password}
              onChange={update('password')}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              showRules={mode === 'register'}
              email={emailValue}
            />

            {mode === 'login' && needTotp && (
              <Field label="驗證碼" hint="打開驗證 App，輸入 6 位數驗證碼；手機不在身邊可以輸入備用碼">
                <input
                  value={totp}
                  onChange={(e) => setTotp(e.target.value)}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  className="input"
                  placeholder="6 位數驗證碼或備用碼"
                />
              </Field>
            )}

            {mode === 'register' && (
              <label className="flex items-start gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 accent-ink-700"
                />
                <span>
                  我已閱讀並同意
                  <a href={`${BASE}privacy`} target="_blank" rel="noopener noreferrer" className="tap mx-0.5 font-semibold text-ink-700 underline underline-offset-2">隱私權政策</a>
                  與
                  <a href={`${BASE}terms`} target="_blank" rel="noopener noreferrer" className="tap mx-0.5 font-semibold text-ink-700 underline underline-offset-2">服務條款</a>
                </span>
              </label>
            )}

            {error && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-600">
                <p>{error}</p>
                {linkNeeded && (
                  <button type="button" onClick={openForgot} className="mt-2 min-h-[44px] font-semibold underline underline-offset-2">忘記密碼？寄重設連結到這個 Email</button>
                )}
              </div>
            )}

            <button type="submit" aria-busy={busy} disabled={busy} className="btn-primary w-full py-3 text-base">
              {busy ? '處理中…' : mode === 'register' ? (inviteOk ? '完成註冊並加入班級' : '建立帳號並開始') : (inviteOk ? '登入並加入班級' : '登入帳號')}
            </button>
          </form>
          </>)}
          </>)}

          {hint && (
            <p data-testid="mode-hint" className="mt-5 rounded-sm bg-paper-200 px-3 py-2.5 text-center text-xs leading-relaxed text-ink-100">
              {hint === 'forgot'
                ? <>忘記密碼？<button type="button" onClick={openForgot} className="mx-1 min-h-[44px] font-semibold text-ink-700 underline underline-offset-2">寄重設連結到我的 Email</button></>
                : hint}
            </p>
          )}
          </>)}
          <p className="mt-4 text-center text-xs leading-relaxed text-ink-100">
            繼續即代表你已閱讀並同意
            <a href={`${BASE}privacy`} target="_blank" rel="noopener noreferrer" className="mx-0.5 font-semibold text-ink-700 underline underline-offset-2">隱私權政策</a>
            與
            <a href={`${BASE}terms`} target="_blank" rel="noopener noreferrer" className="mx-0.5 font-semibold text-ink-700 underline underline-offset-2">服務條款</a>
            。
          </p>
        </div>
      </div>
      </div>
    </main>
  );
}

/**
 * 電腦版登入頁左側的品牌訊息與三個價值（lg 以上才顯示；手機與平板只有登入卡，上方有簡短的品牌標題）。
 */
function BrandPanel() {
  const BASE = import.meta.env.BASE_URL;
  const values = [
    ['看清落點', '科學化的職能與領導力評測，作答完立即看到報告與落點。'],
    ['追蹤成長', '每一次的結果自動比對，把改變累積成看得見的軌跡。'],
    ['教練陪伴', '班級教練給回饋，一起把發展目標變成下一步行動。'],
  ];
  return (
    <aside aria-label="榕光評測簡介" className="brand-block hidden flex-col justify-between p-12 text-white lg:flex xl:p-16">
      <div className="flex items-center gap-3">
        <img src={`${BASE}logo-mark-reverse.svg`} alt="" className="h-10 w-10" />
        <span className="font-serif text-xl font-semibold tracking-tight">榕光評測</span>
      </div>
      <div className="max-w-lg">
        <p className="font-serif text-4xl font-bold leading-[1.25] tracking-tight [text-wrap:balance] xl:text-5xl">看清落點，<br />走好下一步。</p>
        <ul className="mt-10 space-y-6">
          {values.map(([title, desc]) => (
            <li key={title} className="flex gap-4">
              <span aria-hidden="true" className="mt-2 h-2 w-2 shrink-0 rounded-full bg-brass-200" />
              <div>
                <p className="text-lg font-semibold">{title}</p>
                <p className="mt-1 text-[15px] leading-relaxed text-white/80">{desc}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-sm text-white/60">職能評量與發展平台</p>
    </aside>
  );
}

/** 忘記密碼：輸入 Email，寄重設連結（1 小時有效）。沒有設定寄信時顯示聯絡信箱。 */
function ForgotPasswordForm({ initialEmail = '', onBack }) {
  const [email, setEmail] = useState(initialEmail);
  const [state, setState] = useState({ status: 'idle', message: '' });
  const submit = async (e) => {
    e.preventDefault();
    if (!email.trim()) return;
    setState({ status: 'busy', message: '' });
    try {
      await api.forgotPassword(email.trim());
      setState({ status: 'sent', message: '' });
    } catch (err) {
      setState({ status: 'error', message: err.message || '寄送失敗，請稍後再試，或寫信到 info@rong-rise.com。' });
    }
  };
  return (
    <form onSubmit={submit} aria-label="忘記密碼" className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-ink-700">忘記密碼</h2>
        <p className="mt-1 text-sm text-ink-100">輸入註冊時的 Email，我們會寄一封重設密碼的連結給你（1 小時內有效）。</p>
      </div>
      {state.status === 'sent' ? (
        <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          如果這個 Email 有註冊，重設連結已經寄出，請檢查收件匣與垃圾信件匣。沒收到可以 1 分鐘後再寄一次，或寫信到 info@rong-rise.com。
        </p>
      ) : (<>
        <Field label="Email">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className="input" placeholder="you@example.com" />
        </Field>
        {state.status === 'error' && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-600">{state.message}</p>}
        <button type="submit" aria-busy={state.status === 'busy'} disabled={state.status === 'busy' || !email.trim()} className="btn-primary w-full py-3 text-base disabled:opacity-50">
          {state.status === 'busy' ? '寄送中…' : '寄送重設連結'}
        </button>
      </>)}
      <button type="button" onClick={onBack} className="btn-ghost min-h-[44px] w-full py-2 text-sm">回到登入</button>
    </form>
  );
}

/** 有邀請碼的人：輸入邀請碼（或貼上邀請連結）後前往 /join/:代碼，走和點連結一樣的流程。 */
function InviteCodeForm() {
  const [value, setValue] = useState('');
  const go = (e) => {
    e.preventDefault();
    const code = extractInviteCode(value);
    if (code) window.location.assign(`${import.meta.env.BASE_URL}join/${encodeURIComponent(code)}`);
  };
  return (
    <form onSubmit={go} aria-label="輸入邀請碼" className="space-y-3">
      <Field label="邀請碼" hint="教練寄給你的邀請信裡有，也可以直接貼上邀請連結">
        <input id="login-invite-code" aria-label="邀請碼" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" autoCapitalize="characters" className="input" placeholder="例如 ABCD234567" />
      </Field>
      <button type="submit" disabled={!extractInviteCode(value)} className="btn-primary w-full py-3 text-base disabled:opacity-50">前往加入班級</button>
    </form>
  );
}

/**
 * 第一次用 Google 登入：帳號還沒建立。這一頁同意政策（必勾，和 Email 註冊一樣留同意紀錄）並填會員資料，
 * 按下才建立帳號；Email 由 Google 帶入、不能改。
 */
function GoogleSignupForm({ signup, busy, error, onCancel, onSubmit }) {
  const [form, setForm] = useState({ name: signup.name ?? '', company: '', title: '', department: '', phone: '', industry: '', companySize: '' });
  const [agreed, setAgreed] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const ready = form.name.trim() && form.company.trim() && form.title.trim() && agreed;
  const input = (k, label, required, props = {}) => (
    <Field label={`${label}${required ? ' *' : '（選填）'}`}>
      <input value={form[k]} onChange={set(k)} className="input" {...props} />
    </Field>
  );
  return (
    <form
      aria-label="用 Google 帳號建立帳號"
      onSubmit={(e) => { e.preventDefault(); if (!ready) return; const { name, ...profile } = form; onSubmit({ name, profile }); }}
      className="space-y-4"
    >
      <div>
        <h2 className="text-lg font-bold text-ink-700">用 Google 帳號建立帳號</h2>
        <p className="mt-1 text-sm text-ink-100">我們只取得你 Google 帳號的姓名與 Email。填好下面的資料並同意條款，就完成註冊。</p>
      </div>
      <Field label="Email（Google 帳號）">
        <input value={signup.email} readOnly aria-readonly className="input cursor-not-allowed bg-paper-200 text-ink-100" />
      </Field>
      {input('name', '姓名', true, { autoComplete: 'name' })}
      {input('company', '公司／組織', true, { autoComplete: 'organization' })}
      {input('title', '職稱', true, { autoComplete: 'organization-title' })}
      <details className="rounded-sm bg-paper-200 px-3 py-2 text-sm">
        <summary className="cursor-pointer font-medium text-ink-700">其他資料（選填）</summary>
        <div className="mt-3 space-y-3">
          {input('department', '部門', false)}
          {input('phone', '手機', false, { autoComplete: 'tel', inputMode: 'tel' })}
          {input('industry', '產業', false)}
          <Field label="公司人數（選填）">
            <select value={form.companySize} onChange={set('companySize')} className="input">
              <option value="">請選擇</option>
              {COMPANY_SIZE_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </Field>
        </div>
      </details>
      <label className="flex items-start gap-2 text-sm text-slate-600">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-ink-700" />
        <span>
          我已閱讀並同意
          <a href={`${import.meta.env.BASE_URL}privacy`} target="_blank" rel="noopener noreferrer" className="tap mx-0.5 font-semibold text-ink-700 underline underline-offset-2">隱私權政策</a>
          與
          <a href={`${import.meta.env.BASE_URL}terms`} target="_blank" rel="noopener noreferrer" className="tap mx-0.5 font-semibold text-ink-700 underline underline-offset-2">服務條款</a>
        </span>
      </label>
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-600">{error}</p>}
      <button type="submit" aria-busy={busy} disabled={!ready || busy} className="btn-primary w-full py-3 text-base disabled:opacity-50">{busy ? '處理中…' : '同意並建立帳號'}</button>
      <button type="button" onClick={onCancel} disabled={busy} className="btn-ghost w-full py-2 text-sm">取消，換別的方式登入</button>
    </form>
  );
}

function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-400">{hint}</span>}
    </label>
  );
}
