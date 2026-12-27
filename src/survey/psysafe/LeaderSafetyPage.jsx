import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client';
import LoadingState from '../components/LoadingState';
import QuestionCard from '../components/QuestionCard';
import LeaderResult from './LeaderResult';

const STATUS = { scheduled: '還沒開始', open: '填答中', closed: '已截止' };
const Frame = ({ children }) => <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">{children}</main>;

/** 我負責的盤點（/team-safety）。 */
export function LeaderSafetyList() {
  const [rows, setRows] = useState(null); const [error, setError] = useState('');
  useEffect(() => { let alive = true; api.psysafeMine().then((r) => alive && setRows(r)).catch((e) => alive && setError(e.message)); return () => { alive = false; }; }, []);
  if (error) return <Frame><p role="alert" className="text-sm text-red-600">{error}</p></Frame>;
  if (!rows) return <LoadingState />;
  return (
    <Frame>
      <h2 className="text-2xl font-bold text-slate-900">團隊心理安全感盤點（主管版）</h2>
      {rows.length === 0 ? <p className="card mt-4 text-sm leading-relaxed text-slate-700">目前沒有你負責的盤點。如果你收到通知信，請確認現在登入的 Email 和收信的 Email 相同，而且已經完成 Email 驗證。</p>
        : <ul className="mt-4 grid gap-3">{rows.map((s) => <li key={s.id}><Link className="card block" to={`/team-safety/${s.id}`}><span className="block text-sm text-slate-600">{s.orgName}．{s.title}</span><span className="block font-semibold text-slate-900">{s.team}</span><span className="mt-1 block text-sm text-slate-600">{STATUS[s.status]}．截止日 {s.endDate}．{s.submitted ? '你已填寫' : '你還沒填寫'}</span></Link></li>)}</ul>}
    </Frame>);
}

function LeaderForm({ data, onSaved, onCancel }) {
  const [answers, setAnswers] = useState(data.answers ?? {}); const [showMissing, setShowMissing] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const refs = useRef({});
  const missing = data.items.filter((q) => !answers[q.id]);
  const submit = async () => {
    if (missing.length) { setShowMissing(true); const el = refs.current[missing[0].id]; el?.scrollIntoView({ block: 'center' }); el?.querySelector('input')?.focus({ preventScroll: true }); return; }
    setBusy(true); setError('');
    try { onSaved(await api.psysafeAnswer(data.id, answers)); window.scrollTo(0, 0); } catch (e) { setError(e.message); setBusy(false); }
  };
  return (
    <section aria-label="主管版填答">
      <p className="mt-4 text-sm text-slate-600" aria-live="polite">已答 {data.items.length - missing.length}／{data.items.length} 題</p>
      <p className="sticky z-10 mt-2 rounded-lg bg-paper-100 p-3 text-base font-bold text-slate-900" style={{ top: 'var(--app-header-h)' }}>{data.prefix}</p>
      <div className="mt-4 space-y-4">{data.items.map((q, i) => <QuestionCard key={q.id} number={i + 1} question={q} value={answers[q.id]} invalid={showMissing && !answers[q.id]} inputRef={(el) => { refs.current[q.id] = el; }} onChange={(id, v) => setAnswers((a) => ({ ...a, [id]: Number(v) }))} />)}</div>
      {showMissing && missing.length > 0 && <p role="alert" className="mt-4 text-sm text-red-600">還有 {missing.length} 題沒有作答。</p>}
      {error && <p role="alert" className="mt-4 text-sm text-red-600">{error}</p>}
      <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row"><button type="button" className="btn-secondary w-full sm:w-auto" disabled={busy} onClick={onCancel}>取消</button><button type="button" className="btn-primary w-full sm:w-auto" disabled={busy} onClick={submit}>{busy ? '送出中…' : '送出'}</button></div>
    </section>);
}

/** 一場盤點的主管版：填答期間作答，截止後看自己團隊的彙總。 */
export default function LeaderSafetyPage() {
  const { id } = useParams();
  const [data, setData] = useState(null); const [error, setError] = useState(''); const [editing, setEditing] = useState(false);
  useEffect(() => { let alive = true; api.psysafeGet(id).then((d) => alive && setData(d)).catch((e) => alive && setError(e.message)); return () => { alive = false; }; }, [id]);
  const back = <Link to="/team-safety" className="tap inline-flex items-center text-sm font-semibold text-slate-700 underline underline-offset-2">回到清單</Link>;
  if (error) return <Frame>{back}<p role="alert" className="mt-3 text-sm text-red-600">{error}</p></Frame>;
  if (!data) return <LoadingState />;
  return (
    <Frame>
      {back}
      <header className="mb-4 mt-2"><p className="text-sm text-slate-600">{data.orgName}．{data.title}</p><h2 className="text-2xl font-bold text-slate-900">團隊心理安全感盤點（主管版）</h2><p className="mt-1 text-sm text-slate-600">{data.team}．{STATUS[data.status]}．{data.startDate} 至 {data.endDate}</p></header>
      {data.status === 'closed' ? <LeaderResult data={data} /> : editing ? <LeaderForm data={data} onCancel={() => setEditing(false)} onSaved={(d) => { setData(d); setEditing(false); }} /> : (
        <section className="card" aria-label="說明">
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-700">
            <li>題目和團隊成員的一樣，共 {data.items.length} 題。請回答你認為成員會不會同意，不是你自己同不同意。</li>
            <li>這一份是記名的，管理員和負責這場調查的教練看得到你的作答。截止前可以修改。</li>
            <li>成員的填答是匿名的。截止前不會顯示任何團隊資訊，包括有幾個人填了。</li>
            <li>截止後，團隊有 5 人以上回覆，你才看得到團隊各構面的平均。人數不足就不顯示。</li>
          </ul>
          {data.submitted && <p role="status" className="mt-4 text-sm font-semibold text-slate-800">你已經送出，截止後可以回來看結果。</p>}
          {data.status === 'open' ? <button type="button" className="btn-primary mt-5 w-full sm:w-auto" onClick={() => { setEditing(true); window.scrollTo(0, 0); }}>{data.submitted ? '修改作答' : '開始填答'}</button> : <p className="mt-4 text-sm text-slate-700">從 {data.startDate} 開始填答。</p>}
        </section>)}
    </Frame>);
}
