import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { api } from '../api/client';
import LoadingState from '../components/LoadingState';
import { toDateInputValue } from '../utils/format';
import { useFeatures } from '../hooks/useFeatures';
import { GROUP_BY, STATUS } from './engagementText';
import { SURVEY_KINDS, enabledKinds, groupLabelOf, kindOf } from './surveyKinds';
import { OpenToggle } from './WpvOptions';
import WpvSettings from './WpvSettings';

const inDays = (n) => toDateInputValue(new Date(Date.now() + n * 86400000));

function CreateForm({ type, surveys, coaches, onCancel }) {
  const navigate = useNavigate();
  const [f, setF] = useState({ previousId: '', orgName: '', title: '', startDate: inDays(0), endDate: inDays(14), coachId: '', groupBy: 'unit', surveyType: type, ...(type === 'wpv' ? { companyContact: '', openEnabled: false } : {}) });
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const previous = surveys.filter((s) => s.status === 'closed');
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { const s = await api.engagementCreate(f); navigate(`/engagement/${s.id}`); } catch (err) { setError(err.message); setBusy(false); }
  };
  const label = 'block text-sm font-medium text-slate-700';
  return (
    <form onSubmit={submit} className="card mb-6 grid gap-4 sm:grid-cols-2" aria-label="建立調查">
      {previous.length > 0 && <label className={`${label} sm:col-span-2`}>這是哪一場的複測？<select className="input mt-1" value={f.previousId} onChange={(e) => { const p = previous.find((s) => s.id === e.target.value); setF((x) => ({ ...x, previousId: e.target.value, orgName: p?.orgName ?? x.orgName, coachId: p?.coachId ?? x.coachId, groupBy: p?.groupBy ?? x.groupBy, ...(type === 'wpv' && p ? { companyContact: p.companyContact, openEnabled: p.openEnabled } : {}) })); }}><option value="">不是複測</option>{previous.map((s) => <option key={s.id} value={s.id}>{s.orgName}．{s.title}</option>)}</select><span className="mt-1 block text-xs text-slate-500">複測會沿用上一場的題目與分法，截止後自動比較。</span></label>}
      <label className={label}>組織名稱<input className="input mt-1" required maxLength={60} value={f.orgName} onChange={set('orgName')} /></label>
      <label className={label}>場次名稱<input className="input mt-1" required maxLength={60} placeholder="例如：2027 上半年" value={f.title} onChange={set('title')} /></label>
      <label className={label}>開始日<input type="date" className="input mt-1" required value={f.startDate} onChange={set('startDate')} /></label>
      <label className={label}>截止日<input type="date" className="input mt-1" required value={f.endDate} onChange={set('endDate')} /></label>
      {kindOf(type).teamOnly ? <p className="text-sm text-slate-600 sm:col-span-2">結果固定分團隊看。少於 5 人的團隊不顯示，只計入全公司。</p> : <fieldset className="sm:col-span-2" disabled={Boolean(f.previousId)}><legend className={label}>結果怎麼分</legend>
        <div className="mt-1 flex flex-wrap gap-x-6">{Object.entries(GROUP_BY).map(([k, name]) => <label key={k} className="inline-flex min-h-[44px] items-center gap-2 text-sm text-slate-800"><input type="radio" name="groupBy" value={k} checked={f.groupBy === k} onChange={set('groupBy')} />{name}</label>)}</div>
        <p className="text-xs text-slate-500">只能選一種，發出後不能改。兩種都看，就可能用相減推出單一個人的答案。</p></fieldset>}
      {coaches && <label className={label}>指派教練（選填）<select className="input mt-1" value={f.coachId} onChange={set('coachId')}><option value="">不指派，由管理員處理</option>{coaches.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
      {type === 'wpv' && <><label className={`${label} sm:col-span-2`}>公司申訴窗口（必填，填答頁會顯示給每一位同仁）<textarea className="input mt-1" rows={2} required maxLength={200} placeholder="例如：人力資源部 申訴專線與信箱" value={f.companyContact} onChange={set('companyContact')} /></label>
        <div className="sm:col-span-2"><OpenToggle checked={f.openEnabled} onChange={(v) => setF((x) => ({ ...x, openEnabled: v }))} /></div></>}
      {error && <p role="alert" className="text-sm text-red-600 sm:col-span-2">{error}</p>}
      <div className="flex gap-3 sm:col-span-2"><button type="submit" className="btn-primary" disabled={busy}>{busy ? '建立中…' : '建立'}</button><button type="button" className="btn-ghost" onClick={onCancel}>取消</button></div>
    </form>);
}

function BankCard({ type, bank, isAdmin, onApproved }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const approve = async () => { setBusy(true); setError(''); try { onApproved(await api.engagementApproveBank(bank.version, type)); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  return (
    <section aria-label="題庫" className="card mt-6">
      <h3 className="text-lg font-bold text-slate-900">題庫（{bank.approved ? '已核可' : '草稿'}）</h3>
      <p className="mt-1 text-sm text-slate-600">榕耀原創，版本 {bank.version}。{bank.approved ? '可以發給受訪者。' : '管理員核可前，任何場次都不能發出邀請。'}</p>
      <details className="mt-3"><summary className="cursor-pointer py-2 text-sm font-semibold text-slate-800">看全部 {bank.items.length + (bank.experience?.length ?? 0)} 題與 {bank.open.length} 題文字題</summary>
        {bank.axes.map((a) => <div key={a.id} className="mt-3"><h4 className="text-sm font-bold text-slate-800">{a.name}：{a.description}</h4><ol className="mt-1 list-decimal space-y-1 pl-6 text-sm text-slate-700">{bank.items.filter((q) => q.axis === a.id).map((q) => <li key={q.id}>{q.text}</li>)}</ol></div>)}
        {bank.experience && <><h4 className="mt-3 text-sm font-bold text-slate-800">經歷與目睹（只看全公司，不計入構面）</h4><ol className="mt-1 list-decimal space-y-1 pl-6 text-sm text-slate-700">{[...bank.experience, bank.source].map((q) => <li key={q.id}>{q.text}</li>)}</ol></>}
        <h4 className="mt-3 text-sm font-bold text-slate-800">文字題（選填）</h4><ol className="mt-1 list-decimal space-y-1 pl-6 text-sm text-slate-700">{bank.open.map((q) => <li key={q.id}>{q.text}</li>)}</ol>
        {isAdmin && !bank.approved && <button type="button" className="btn-primary mt-4" disabled={busy} onClick={approve}>我已看過全部題目，核可這個版本</button>}
      </details>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
    </section>);
}

/** 匿名組織調查：依種類分頁（只列有開放的種類）。只開敬業度時和以前一樣沒有分頁。 */
export default function EngagementPage() {
  const features = useFeatures(); const [params, setParams] = useSearchParams();
  const kinds = enabledKinds(features);
  const asked = params.get('type'); const type = SURVEY_KINDS[asked] ? asked : kinds[0];
  if (!type) return <LoadingState />;
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      {kinds.length > 1 && <div role="tablist" aria-label="調查種類" className="mb-5 flex flex-wrap gap-2">{kinds.map((k) => <button key={k} type="button" role="tab" aria-selected={k === type} className={k === type ? 'btn-primary btn-sm min-h-[44px]' : 'btn-secondary btn-sm min-h-[44px]'} onClick={() => setParams({ type: k }, { replace: true })}>{SURVEY_KINDS[k].label}</button>)}</div>}
      <SurveyList key={type} type={type} />
    </main>);
}

/** 一種調查的場次清單與題庫（管理員、被指派的教練）。 */
function SurveyList({ type }) {
  const [data, setData] = useState(null); const [error, setError] = useState(''); const [creating, setCreating] = useState(false);
  useEffect(() => { let alive = true; api.engagementList(type).then((d) => alive && setData(d)).catch((e) => alive && setError(e.message)); return () => { alive = false; }; }, [type]);
  if (error) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (!data) return <LoadingState />;
  return (
    <>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-2xl font-bold text-slate-900">{kindOf(type).label}</h2><p className="mt-1 text-sm text-slate-600">{kindOf(type).intro}</p></div>
        {!creating && <button type="button" className="btn-primary" onClick={() => setCreating(true)}>建立調查</button>}
      </header>
      {data.isAdmin && data.surveys.some((s) => s.status === 'pending') && <p role="status" className="mb-5 rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-900">有 {data.surveys.filter((s) => s.status === 'pending').length} 場的名單等您核准：{data.surveys.filter((s) => s.status === 'pending').map((s) => `${s.orgName}「${s.title}」`).join('、')}</p>}
      {creating && <CreateForm type={type} surveys={data.surveys} coaches={data.coaches} onCancel={() => setCreating(false)} />}
      {data.surveys.length === 0 ? <div className="card text-sm text-slate-600">{data.bank.approved ? '還沒有調查，請按「建立調查」。' : `還沒有調查。可以先建立場次與名單，${data.isAdmin ? '您' : '管理員'}核可題庫後才能發出。`}</div> : (
        <ul className="grid gap-3 sm:grid-cols-2" aria-label="調查場次">{data.surveys.map((s) => (
          <li key={s.id}><Link to={`/engagement/${s.id}`} className="card flex h-full items-center justify-between gap-3"><span className="min-w-0"><span className="block text-sm text-slate-600">{s.orgName}</span><span className="block font-semibold text-slate-900">{s.title}</span><span className="mt-1 block text-sm text-slate-600">{STATUS[s.status]}．{groupLabelOf({ ...s, surveyType: type })}．{s.startDate} 至 {s.endDate}</span>{s.coachName && <span className="block text-sm text-slate-600">教練：{s.coachName}</span>}{s.previousTitle && <span className="block text-sm text-slate-600">複測，對照「{s.previousTitle}」</span>}</span><ChevronRight className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" /></Link></li>))}</ul>)}
      <BankCard type={type} bank={data.bank} isAdmin={data.isAdmin} onApproved={(bank) => setData((d) => ({ ...d, bank }))} />
      {type !== 'engagement' && data.isAdmin && <WpvSettings type={type} />}
    </>);
}
