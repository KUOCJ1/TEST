import { useEffect, useRef, useState } from 'react';
import QuestionCard from '../components/QuestionCard';
import LoadingState from '../components/LoadingState';
import { answerCall } from './answerClient';

const NOTES = [
  '不用登入。你的答案不會和姓名、Email、IP 或填答時間存在一起，系統也查不出是誰填的。',
  '結果只看合計，少於 5 人的單位或層級不會顯示。',
  '因為查不到是誰填的，送出後就不能修改，也無法單獨查詢、下載或刪除你的答案。',
  '每個連結只能送出一次。中途關掉頁面，已選的答案不會保留。',
  '要不要填由你自己決定。整份調查的答案在截止滿 1 年後刪除。',
];

/** 敬業度調查的匿名填答頁（/engage#代碼）。不讀登入狀態、不在瀏覽器留下答案。 */
export default function EngageAnswerPage() {
  const [code] = useState(() => window.location.hash.slice(1));
  const [form, setForm] = useState(null);
  const [error, setError] = useState(code ? '' : '這個連結不完整，請從邀請信重新開啟。');
  const [step, setStep] = useState('intro');
  const [answers, setAnswers] = useState({});
  const [comments, setComments] = useState({});
  const [showMissing, setShowMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState('');
  const refs = useRef({});
  useEffect(() => { document.title = '匿名工作意見調查'; }, []);
  useEffect(() => {
    if (!code) return undefined;
    let alive = true;
    answerCall('/answer/open', { code }).then((f) => alive && setForm(f)).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [code]);

  const box = (children) => <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">{children}</main>;
  if (error) return box(<div role="alert" className="card"><h1 className="text-xl font-bold text-slate-900">無法開啟調查</h1><p className="mt-2 text-sm text-slate-700">{error}</p></div>);
  if (step === 'done') return box(<div role="status" className="card"><h1 className="text-xl font-bold text-slate-900">已經送出，謝謝你</h1><p className="mt-2 text-sm text-slate-700">你的答案已併入合計，沒有留下可以對回你的資料。現在可以關閉這個頁面。</p></div>);
  if (!form) return <LoadingState fullScreen />;
  if (step === 'intro') {
    return box(
      <div className="card">
        <p className="text-sm font-semibold text-slate-600">{form.orgName}</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">匿名工作意見調查</h1>
        <p className="mt-2 text-sm text-slate-700">共 {form.items.length} 題，加 {form.open.length} 題選填的文字題，大約 5 分鐘。截止日 {form.endDate}。</p>
        <h2 className="mt-5 text-base font-bold text-slate-800">填答前請先知道</h2>
        <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-700">{NOTES.map((n) => <li key={n}>{n}</li>)}</ul>
        <button type="button" className="btn-primary mt-6 w-full sm:w-auto" onClick={() => { setStep('form'); window.scrollTo(0, 0); }}>我了解，開始填答</button>
      </div>);
  }
  const missing = form.items.filter((q) => !answers[q.id]);
  const goTo = (id) => { refs.current[id]?.scrollIntoView({ block: 'center' }); refs.current[id]?.querySelector('input')?.focus({ preventScroll: true }); };
  const submit = async () => {
    if (missing.length) { setShowMissing(true); goTo(missing[0].id); return; }
    setBusy(true); setSendError('');
    try {
      await answerCall('/answer', { code, answers, comments });
      window.history.replaceState(null, '', '/engage');
      setAnswers({}); setComments({}); setStep('done'); window.scrollTo(0, 0);
    } catch (e) { if (['LINK_USED', 'SURVEY_CLOSED', 'LINK_INVALID'].includes(e.code)) setError(e.message); else setSendError(e.message); } finally { setBusy(false); }
  };
  return box(
    <>
      <h1 className="text-xl font-bold text-slate-900">匿名工作意見調查</h1>
      <p className="mt-1 text-sm text-slate-600" aria-live="polite">依你最近三個月的感受作答。已答 {form.items.length - missing.length}／{form.items.length} 題</p>
      <div className="mt-5 space-y-4">
        {form.items.map((q, i) => <QuestionCard key={q.id} number={i + 1} question={q} value={answers[q.id]} invalid={showMissing && !answers[q.id]} inputRef={(el) => { refs.current[q.id] = el; }} onChange={(id, v) => setAnswers((a) => ({ ...a, [id]: Number(v) }))} />)}
      </div>
      <section aria-label="文字題" className="card mt-6 space-y-4">
        <p className="text-sm text-slate-600">以下選填。請不要寫自己或別人的姓名。原文只有平台管理員與負責這份調查的教練看得到，你的主管看不到；而且要滿 5 則才會顯示。</p>
        {form.open.map((q) => <label key={q.id} className="block text-sm font-medium text-slate-800">{q.text}<textarea className="input mt-1" rows={3} maxLength={form.commentMax} value={comments[q.id] ?? ''} onChange={(e) => setComments((c) => ({ ...c, [q.id]: e.target.value }))} /></label>)}
      </section>
      {showMissing && missing.length > 0 && <p role="alert" className="mt-4 text-sm text-red-600">還有 {missing.length} 題沒有作答。</p>}
      {sendError && <p role="alert" className="mt-4 text-sm text-red-600">{sendError}</p>}
      <button type="button" className="btn-primary mt-5 w-full sm:w-auto" disabled={busy} aria-busy={busy} onClick={submit}>{busy ? '送出中…' : '匿名送出'}</button>
    </>);
}
