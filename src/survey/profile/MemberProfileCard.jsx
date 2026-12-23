import { useState } from 'react';
import { useAuth } from '../auth/useAuth';
import { COMPANY_SIZE_OPTIONS, PROFILE_LABELS } from '../auth/profileFields';

// 個人設定的「會員資料」（Sprint 52）：公司、職稱必填，其他選填；只有本人與管理者看得到。
export default function MemberProfileCard() {
  const { user, updateProfile } = useAuth();
  const p = user?.profile ?? {};
  const [form, setForm] = useState({
    company: p.company ?? '', title: p.title ?? '', department: p.department ?? '', phone: p.phone ?? '', industry: p.industry ?? '', companySize: p.companySize ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ type: '', text: '' });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async (e) => {
    e.preventDefault();
    if (!form.company.trim() || !form.title.trim()) { setMsg({ type: 'err', text: '公司／組織與職稱是必填' }); return; }
    setBusy(true); setMsg({ type: '', text: '' });
    try {
      await updateProfile({ profile: form });
      setMsg({ type: 'ok', text: '已儲存' });
    } catch (err) {
      setMsg({ type: 'err', text: err.message || '儲存失敗' });
    } finally {
      setBusy(false);
    }
  };
  const input = (k, required, props = {}) => (
    <label key={k} className="block">
      <span className="block text-sm font-medium text-slate-600">{PROFILE_LABELS[k]}{required ? ' *' : ''}</span>
      <input value={form[k]} onChange={set(k)} className="input mt-1.5" {...props} />
    </label>
  );
  return (
    <section aria-labelledby="member-profile-title" className="rounded-2xl bg-white px-5 py-5 shadow-sm ring-1 ring-paper-300">
      <h3 id="member-profile-title" className="text-base font-bold text-slate-800">會員資料</h3>
      <p className="mt-0.5 text-sm text-slate-500">只有你本人與平台管理者看得到。標 * 的是必填。</p>
      <form onSubmit={save} className="mt-3 grid gap-3 sm:grid-cols-2">
        {input('company', true, { autoComplete: 'organization' })}
        {input('title', true, { autoComplete: 'organization-title' })}
        {input('department', false)}
        {input('phone', false, { autoComplete: 'tel', inputMode: 'tel' })}
        {input('industry', false)}
        <label className="block">
          <span className="block text-sm font-medium text-slate-600">{PROFILE_LABELS.companySize}</span>
          <select value={form.companySize} onChange={set('companySize')} className="input mt-1.5">
            <option value="">請選擇</option>
            {COMPANY_SIZE_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
        <div className="flex items-center gap-3 sm:col-span-2">
          <button type="submit" aria-busy={busy} disabled={busy} className="btn-primary">{busy ? '儲存中…' : '儲存會員資料'}</button>
          {msg.text && <p className={`text-sm ${msg.type === 'err' ? 'text-red-600' : 'text-brass-600'}`}>{msg.text}</p>}
        </div>
      </form>
    </section>
  );
}
