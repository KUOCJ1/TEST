import { useState } from 'react';
import { useAuth } from './useAuth';
import { needsConsentGate } from '../legal/policy';
import { COMPANY_SIZE_OPTIONS } from './profileFields';

/**
 * 第一次登入（含 Google 登入）的「完成會員資料」頁（Sprint 52）：一頁填完、政策沒同意時同一頁一起同意，
 * 填完就回到原本要去的地方（網址不變）。伺服器在資料填完前只放行填資料、同意政策與帳號本身的操作。
 */
export default function ProfileGate() {
  const { user, completeOnboarding, logout } = useAuth();
  const p = user?.profile ?? {};
  const [form, setForm] = useState({
    name: user?.name ?? '', company: p.company ?? '', title: p.title ?? '',
    department: p.department ?? '', phone: p.phone ?? '', industry: p.industry ?? '', companySize: p.companySize ?? '',
  });
  const askConsent = needsConsentGate(user);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const base = import.meta.env.BASE_URL;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const ready = form.name.trim() && form.company.trim() && form.title.trim() && (!askConsent || agreed);

  const submit = async (e) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true); setError('');
    try {
      const { name, ...profile } = form;
      await completeOnboarding({ name, profile, ...(askConsent ? { acceptPolicy: true } : {}) });
    } catch (err) {
      setError(err.message || '儲存失敗，請稍後再試');
      setBusy(false);
    }
  };

  const field = (k, label, required, props = {}) => (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-slate-600">{label}{required ? <span className="text-red-700"> *</span> : <span className="text-xs font-normal text-slate-400">（選填）</span>}</span>
      <input value={form[k]} onChange={set(k)} className="input" {...props} />
    </label>
  );

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <form onSubmit={submit} aria-labelledby="profile-gate-title" className="w-full max-w-lg rounded-md bg-paper-50 p-6 shadow-card ring-1 ring-paper-300 sm:p-8">
        <img src={`${base}favicon.svg`} alt="" className="mb-4 h-12 w-12" />
        <h1 id="profile-gate-title" className="font-serif text-2xl font-bold tracking-tight text-ink-700">完成會員資料</h1>
        <p className="mt-2 text-sm text-ink-100">只要填這一次，填完就可以開始使用。標 * 的是必填。</p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {field('name', '姓名', true, { autoComplete: 'name' })}
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-600">Email</span>
            <input value={user?.email ?? ''} readOnly aria-readonly className="input cursor-not-allowed bg-paper-200 text-ink-100" />
          </label>
          {field('company', '公司／組織', true, { autoComplete: 'organization' })}
          {field('title', '職稱', true, { autoComplete: 'organization-title' })}
          {field('department', '部門', false)}
          {field('phone', '手機', false, { autoComplete: 'tel', inputMode: 'tel' })}
          {field('industry', '產業', false)}
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-600">公司人數<span className="text-xs font-normal text-slate-400">（選填）</span></span>
            <select value={form.companySize} onChange={set('companySize')} className="input">
              <option value="">請選擇</option>
              {COMPANY_SIZE_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </label>
        </div>
        {askConsent && (
          <label className="mt-5 flex items-start gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-ink-700" />
            <span>
              我已閱讀並同意
              <a href={`${base}privacy`} target="_blank" rel="noopener noreferrer" className="mx-0.5 font-semibold text-ink-700 underline underline-offset-2">隱私權政策</a>
              與
              <a href={`${base}terms`} target="_blank" rel="noopener noreferrer" className="mx-0.5 font-semibold text-ink-700 underline underline-offset-2">服務條款</a>
              <span className="text-red-700"> *</span>
            </span>
          </label>
        )}
        {error && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-600">{error}</p>}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button type="submit" aria-busy={busy} disabled={!ready || busy} className="btn-primary px-6 py-2.5 disabled:opacity-50">{busy ? '儲存中…' : '完成，開始使用'}</button>
          <button type="button" onClick={logout} disabled={busy} className="btn-ghost px-4 py-2.5">登出</button>
        </div>
        <p className="mt-4 text-xs text-ink-50">這些資料只有你本人與平台管理者看得到，之後可以在「個人設定」修改。</p>
      </form>
    </main>
  );
}
