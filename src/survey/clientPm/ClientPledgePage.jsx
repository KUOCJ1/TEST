import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import LoadingState from '../components/LoadingState';

/** 窗口點邀請連結、登入之後：先看保密聲明，同意後才生效。 */
export default function ClientPledgePage({ code, onDone }) {
  const { user, logout } = useAuth();
  const [info, setInfo] = useState(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    api.clientInviteInfo(code).then((d) => alive && setInfo(d)).catch((e) => alive && setInfo({ error: e.message || '邀請無法使用' }));
    return () => { alive = false; };
  }, [code]);
  if (!info) return <LoadingState fullScreen />;
  const wrongAccount = !info.error && info.email !== user.email;
  const accept = async () => {
    setBusy(true); setError('');
    try { await api.acceptClientInvite(code); onDone('/client-progress'); } catch (e) { setError(e.message || '接受失敗，請再試一次'); setBusy(false); }
  };
  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <section className="card">
        <h1 className="text-xl font-bold text-ink-700">{info.error ? '這個邀請無法使用' : '窗口保密聲明'}</h1>
        {info.error ? <p role="alert" className="mt-3 text-sm text-slate-600">{info.error}</p> : wrongAccount ? (
          <p role="alert" className="mt-3 text-sm text-slate-600">這個邀請是寄給 {info.email}，和您目前登入的帳號（{user.email}）不同。請登出後，改用邀請上的 Email 登入。</p>
        ) : (
          <>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">您受邀擔任「{info.projectName}」的客戶窗口。您看得到開放班級的學員姓名、Email、是否加入與是否完成，也可以請平台寄信提醒未完成的人；看不到任何人的分數、作答與完成時間。</p>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">學員會知道您看得到他們是否完成。</p>
            <label className="mt-5 flex min-h-[44px] items-start gap-3 text-sm font-medium leading-relaxed text-slate-700">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-ink-700" />保密聲明：完成狀態僅用於課程推動，不作考績或人事決定。我也不會把名單轉給其他人。
            </label>
            {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
          </>
        )}
        <div className="mt-5 flex flex-wrap gap-3">
          {!info.error && !wrongAccount && <button type="button" className="btn-primary" disabled={!agreed || busy} aria-busy={busy} onClick={accept}>{busy ? '處理中…' : '同意並開始'}</button>}
          {wrongAccount && <button type="button" className="btn-primary" onClick={logout}>登出，換帳號登入</button>}
          <button type="button" className="btn-secondary" onClick={() => onDone('/home')}>先不要，回到首頁</button>
        </div>
      </section>
    </main>
  );
}
