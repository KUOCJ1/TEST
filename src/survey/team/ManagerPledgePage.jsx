import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import LoadingState from '../components/LoadingState';

const PLEDGE_ITEMS = [
  '我看到的評測摘要與發展計畫，只用來協助這位成員發展，不作為考核、調薪、升遷或解僱的依據。',
  '我不會截圖、轉寄或告訴其他人，包括其他主管與成員的同事。',
  '摘要要由成員本人同意才會顯示，他可以隨時收回；我不會要求或施壓他分享。',
  '我不會嘗試推測是誰給了哪一個 360° 評分。',
];

/** 主管點邀請連結、登入之後：先看保密聲明，同意後關係才生效。 */
export default function ManagerPledgePage({ code, onDone }) {
  const { user, logout } = useAuth();
  const [info, setInfo] = useState(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    api.managerInviteInfo(code).then((d) => alive && setInfo(d)).catch((e) => alive && setInfo({ error: e.message || '邀請無法使用' }));
    return () => { alive = false; };
  }, [code]);
  if (!info) return <LoadingState fullScreen />;
  const wrongAccount = !info.error && info.email !== user.email;
  const accept = async () => {
    setBusy(true); setError('');
    try { await api.acceptManagerInvite(code); onDone('/team'); } catch (e) { setError(e.message || '接受失敗，請再試一次'); setBusy(false); }
  };
  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <section className="card">
        <h1 className="font-serif text-xl font-bold text-ink-700">{info.error ? '這個邀請無法使用' : '主管保密聲明'}</h1>
        {info.error ? <p role="alert" className="mt-3 text-sm text-slate-600">{info.error}</p> : wrongAccount ? (
          <p role="alert" className="mt-3 text-sm text-slate-600">這個邀請是寄給 {info.email}，和您目前登入的帳號（{user.email}）不同。請登出後，改用邀請上的 Email 登入。</p>
        ) : (
          <>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">您受邀以主管身分追蹤「{info.groupName}」裡您負責的成員。開始之前，請閱讀並同意以下四點：</p>
            <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-700">{PLEDGE_ITEMS.map((t) => <li key={t}>{t}</li>)}</ol>
            <label className="mt-5 flex min-h-[44px] items-center gap-3 text-sm font-medium text-slate-700">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="h-5 w-5 shrink-0 accent-ink-700" />我已閱讀並同意，內容僅用於員工發展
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
