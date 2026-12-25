import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import GoogleSignInButton from '../auth/GoogleSignInButton';

// 專用入口 /company-check：給陌生的中小企業主管，直接做「企業 AI 成熟度評測」（約 9 分鐘）。
// 想讓人少一步就少一步：勾同意 → Google 一鍵，或只填 Email 收一封連結；不用設密碼、不用先填公司與職稱
// （公司與職稱放到送出前才補）。這個入口建立的帳號只開放這一份評測（伺服器強制，見 lib/trial.js）。
const ENTRY = 'company-check';
const GUIDE = [
  ['約 9 分鐘', '手機就能填，作答會自動儲存，中途離開可以接著填。'],
  ['免費拿到報告', '您公司目前的 AI 成熟度落點、最需要先補的兩個面向，以及建議的第一步。'],
  ['想聊再聊', '看完報告，想預約 30 分鐘的免費線上諮詢再勾選就好，不勾選一樣拿得到報告。'],
];

export default function CompanyCheckPage() {
  const { loginWithGoogle, loginWithEntryLink } = useAuth();
  const base = import.meta.env.BASE_URL;
  const [googleClientId, setGoogleClientId] = useState(null);
  const [agreed, setAgreed] = useState(false);
  const agreedRef = useRef(false);
  const [email, setEmail] = useState('');
  const [phase, setPhase] = useState(() => (new URLSearchParams(window.location.search).get('link') ? 'verifying' : 'form')); // form | verifying | sent | expired
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [needAgree, setNeedAgree] = useState(false);

  useEffect(() => { agreedRef.current = agreed; }, [agreed]);
  useEffect(() => {
    let alive = true;
    Promise.resolve().then(() => api.authProviders?.()).then((d) => alive && setGoogleClientId(d?.googleClientId ?? null)).catch(() => {});
    return () => { alive = false; };
  }, []);

  // 點了信裡的連結（?link=…）：驗證後帳號就建好了、已登入，App 會自動帶到評測。
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('link');
    if (!token) return undefined;
    let alive = true;
    loginWithEntryLink(token)
      .catch((e) => { if (alive) { setError(e.message || '這個連結已經失效，請重新寄一封。'); setPhase('expired'); } });
    return () => { alive = false; };
  }, [loginWithEntryLink]);

  const googleSignIn = async (credential) => {
    setError(''); setNeedAgree(false); setBusy(true);
    try {
      const res = await loginWithGoogle({ credential, entry: ENTRY, ...(agreedRef.current ? { acceptPolicy: true } : {}) });
      // 第一次用 Google、還沒勾同意：伺服器不建帳號，請先勾選再按一次。
      if (res?.signupRequired) setNeedAgree(true);
    } catch (e) {
      setError(e.message || 'Google 登入失敗，請再試一次，或改用 Email。');
    } finally { setBusy(false); }
  };

  const sendLink = async (e) => {
    e.preventDefault();
    setError('');
    if (!agreed) { setNeedAgree(true); return; }
    setBusy(true);
    try {
      await api.requestEntryLink({ email: email.trim(), entry: ENTRY, acceptPolicy: true });
      setPhase('sent');
    } catch (err) {
      setError(err.message || '寄送失敗，請稍後再試');
    } finally { setBusy(false); }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center gap-8 px-4 py-10 sm:px-6 lg:flex-row lg:items-center lg:gap-14">
      <section className="lg:w-1/2">
        <img src={`${base}favicon.svg`} alt="" className="mb-4 h-12 w-12" />
        <p className="text-sm font-semibold text-brass-600">榕光評測｜免費・預約諮詢前的深度版</p>
        <h1 className="mt-1 text-balance font-serif text-3xl font-bold tracking-tight text-ink-700 sm:text-4xl">企業 AI 成熟度評測</h1>
        <p className="mt-3 text-base leading-relaxed text-slate-700">看看貴公司現在的 AI 做到哪一步、下一步先補什麼。給老闆與高階主管，一位代表填整間公司就好。預約 30 分鐘免費線上諮詢前，請先完成這份，顧問會先看過再和您談。</p>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">還沒做過快篩？可以先做<a href={`${base}ai-check`} className="mx-0.5 inline-block py-1 font-semibold text-ink-700 underline underline-offset-2">5 分鐘快篩</a>，免註冊。</p>
        <ul className="mt-6 space-y-3">
          {GUIDE.map(([t, d]) => (
            <li key={t} className="rounded-xl bg-paper-50 px-4 py-3 ring-1 ring-ink-700/10">
              <p className="text-sm font-bold text-slate-900">{t}</p>
              <p className="mt-0.5 text-sm leading-relaxed text-slate-600">{d}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="lg:w-1/2" aria-label="開始評測">
        <div className="rounded-md bg-paper-50 p-6 shadow-card ring-1 ring-paper-300 sm:p-8">
          {phase === 'verifying' && <p role="status" className="text-center text-base text-slate-700">正在確認連結，馬上帶您進入評測…</p>}

          {phase === 'sent' && (
            <div role="status" className="space-y-3 text-center">
              <h2 className="font-serif text-xl font-bold text-ink-700">登入連結已寄出</h2>
              <p className="text-sm leading-relaxed text-slate-700">請到 <strong>{email.trim()}</strong> 收信，點信裡的連結就能開始（30 分鐘內有效）。沒收到的話，請看一下垃圾信件匣。</p>
              <button type="button" className="min-h-[44px] text-sm font-semibold text-ink-700 underline" onClick={() => { setPhase('form'); setError(''); }}>換一個 Email 或重新寄送</button>
            </div>
          )}

          {(phase === 'form' || phase === 'expired') && (
            <div className="space-y-5">
              <h2 className="font-serif text-xl font-bold text-ink-700">開始評測</h2>
              {phase === 'expired' && <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{error || '這個連結已經失效，請重新寄一封。'}</p>}
              <label className="flex items-start gap-2 text-sm text-slate-600">
                <input type="checkbox" checked={agreed} onChange={(e) => { setAgreed(e.target.checked); if (e.target.checked) setNeedAgree(false); }} className="mt-1 h-4 w-4 shrink-0 accent-ink-700" />
                <span>
                  我已閱讀並同意
                  <a href={`${base}privacy`} target="_blank" rel="noopener noreferrer" className="mx-0.5 font-semibold text-ink-700 underline underline-offset-2">隱私權政策</a>
                  與
                  <a href={`${base}terms`} target="_blank" rel="noopener noreferrer" className="mx-0.5 font-semibold text-ink-700 underline underline-offset-2">服務條款</a>
                </span>
              </label>
              {needAgree && <p role="alert" className="text-sm text-red-700">請先勾選上面的同意，再繼續。</p>}

              {googleClientId && (
                <div className="space-y-2">
                  <GoogleSignInButton clientId={googleClientId} onCredential={googleSignIn} />
                  <p className="text-center text-xs text-slate-500">用 Google 帳號一鍵開始，不用設密碼</p>
                </div>
              )}
              {googleClientId && <div className="flex items-center gap-3 text-xs text-slate-400"><span className="h-px flex-1 bg-slate-200" />或<span className="h-px flex-1 bg-slate-200" /></div>}

              <form onSubmit={sendLink} className="space-y-3">
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-slate-600">用 Email 開始（寄一封連結給您，不用設密碼）</span>
                  <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" autoComplete="email" inputMode="email" className="input" />
                </label>
                <button type="submit" disabled={busy || !email.trim()} className="btn-primary min-h-[48px] w-full rounded-full px-5 py-2.5 text-base font-semibold disabled:opacity-50">
                  {busy ? '處理中…' : '寄登入連結給我'}
                </button>
              </form>
              {error && phase === 'form' && <p role="alert" className="text-sm text-red-700">{error}</p>}
              <p className="text-xs leading-relaxed text-slate-500">這個入口只開放這一份評測。您的作答只有榕耀顧問看得到，不會傳給 AI 小幫手或任何第三方。</p>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
