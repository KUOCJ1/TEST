import { useEffect, useRef, useState } from 'react';
import QuestionCard from '../components/QuestionCard';
import LoadingState from '../components/LoadingState';
import { answerCall } from './answerClient';
import { answerTextOf } from './surveyKinds';
import { ExperienceQuestions } from './ExperienceQuestions';
import { hasOwnExperience, missingExperience } from './wpvText';

/** 求助資訊：說明頁、每一頁頁尾、送出頁都放，對所有人都一樣，不依作答觸發。 */
const Notice = ({ text }) => (text ? <p className="mt-6 rounded-lg bg-paper-100 p-3 text-sm leading-relaxed text-slate-800">{text}</p> : null);
/** 敬業度一頁答完；健檢依構面分頁，最後一頁是經歷題與文字題。 */
const pagesOf = (form) => (form.experience ? [...new Set(form.items.map((q) => q.id.split('-')[0]))].map((axis) => form.items.filter((q) => q.id.startsWith(`${axis}-`))).concat([[]]) : [form.items]);

const NOTES = [
  '不用登入。系統不記錄哪一份答案是誰填的。',
  '結果只看合計，少於 5 人的單位或層級不會顯示。',
  '因為沒有記錄是誰填的，送出後就不能修改，也無法單獨查詢、下載或刪除你的答案。',
  '每個連結只能送出一次。中途關掉頁面，已選的答案不會保留。',
  '要不要填由你自己決定。整份調查的答案在截止滿 1 年後刪除。',
];

/** 匿名組織調查的填答頁（/engage#代碼）。不讀登入狀態、不在瀏覽器留下答案。 */
export default function EngageAnswerPage() {
  const [code] = useState(() => window.location.hash.slice(1));
  const [form, setForm] = useState(null);
  const [error, setError] = useState(code ? '' : '這個連結不完整，請從邀請信重新開啟。');
  const [step, setStep] = useState('intro');
  const [answers, setAnswers] = useState({});
  const [comments, setComments] = useState({});
  const [page, setPage] = useState(0);
  const [showMissing, setShowMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState('');
  const refs = useRef({});
  const wording = answerTextOf(form?.surveyType);
  useEffect(() => { document.title = wording.title; }, [wording.title]);
  useEffect(() => {
    if (!code) return undefined;
    let alive = true;
    answerCall('/answer/open', { code }).then((f) => alive && setForm(f)).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [code]);

  const box = (children) => <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">{children}</main>;
  if (error) return box(<div role="alert" className="card"><h1 className="text-xl font-bold text-slate-900">無法開啟調查</h1><p className="mt-2 text-sm text-slate-700">{error}</p></div>);
  if (step === 'done') return box(<div role="status" className="card"><h1 className="text-xl font-bold text-slate-900">已經送出，謝謝你</h1><p className="mt-2 text-sm text-slate-700">你的答案已併入合計，系統沒有記錄是誰填的。現在可以關閉這個頁面。</p>
    {form.tips && <><h2 className="mt-5 text-base font-bold text-slate-800">{wording.tipsTitle ?? '你可以怎麼保護自己'}</h2><ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700">{form.tips.map((t) => <li key={t}>{t}</li>)}</ul></>}<Notice text={form.notice} /></div>);
  if (!form) return <LoadingState fullScreen />;
  if (step === 'intro') {
    return box(
      <div className="card">
        <p className="text-sm font-semibold text-slate-600">{form.orgName}</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">{wording.title}</h1>
        <p className="mt-2 text-sm text-slate-700">共 {form.items.length + (form.experience?.length ?? 0)} 題{form.open.length > 0 && `，加 ${form.open.length} 題選填的文字題`}，大約 {form.minutes ?? 5} 分鐘。截止日 {form.endDate}。</p>
        <h2 className="mt-5 text-base font-bold text-slate-800">填答前請先知道</h2>
        <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-700">{[...NOTES, ...(form.leaderNote ? [form.leaderNote] : [])].map((n) => <li key={n}>{n}</li>)}</ul>
        <Notice text={form.notice} />
        <button type="button" className="btn-primary mt-6 w-full sm:w-auto" onClick={() => { setStep('form'); window.scrollTo(0, 0); }}>我了解，開始填答</button>
      </div>);
  }
  const pages = pagesOf(form); const last = page === pages.length - 1; const shown = pages[page];
  const missing = [...shown.filter((q) => !answers[q.id]), ...(last ? missingExperience(form, answers) : [])];
  const total = form.items.length + (form.experience?.length ?? 0); const done = [...form.items, ...(form.experience ?? [])].filter((q) => answers[q.id] !== undefined).length;
  const pick = (id, v) => setAnswers((a) => ({ ...a, [id]: v }));
  const goTo = (id) => { refs.current[id]?.scrollIntoView({ block: 'center' }); refs.current[id]?.querySelector('input')?.focus({ preventScroll: true }); };
  const turn = (to) => { setPage(to); setShowMissing(false); window.scrollTo(0, 0); };
  const next = () => { if (missing.length) { setShowMissing(true); goTo(missing[0].id); } else turn(page + 1); };
  const submit = async () => {
    if (missing.length) { setShowMissing(true); goTo(missing[0].id); return; }
    setBusy(true); setSendError('');
    try {
      const { X7, ...rest } = answers; // 來源題只有自己有經歷時才送（改回「從未」就不送）
      await answerCall('/answer', { code, answers: X7 && hasOwnExperience(answers) ? answers : rest, comments });
      window.history.replaceState(null, '', '/engage');
      setAnswers({}); setComments({}); setStep('done'); window.scrollTo(0, 0);
    } catch (e) { if (['LINK_USED', 'SURVEY_CLOSED', 'LINK_INVALID'].includes(e.code)) setError(e.message); else setSendError(e.message); } finally { setBusy(false); }
  };
  return box(
    <>
      <h1 className="text-xl font-bold text-slate-900">{wording.title}</h1>
      <p className="mt-1 text-sm text-slate-600" aria-live="polite">{wording.how}已答 {done}／{total} 題{pages.length > 1 && `．第 ${page + 1}／${pages.length} 頁`}</p>
      <div className="mt-5 space-y-4">
        {shown.map((q) => <QuestionCard key={q.id} number={form.items.indexOf(q) + 1} question={q} naLabel={q.na ? form.naLabel : undefined} naValue="na" value={answers[q.id]} invalid={showMissing && !answers[q.id]} inputRef={(el) => { refs.current[q.id] = el; }} onChange={(id, v) => pick(id, v === 'na' ? v : Number(v))} />)}
        {last && form.experience && <ExperienceQuestions form={form} answers={answers} onPick={pick} showMissing={showMissing} setRef={(id, el) => { refs.current[id] = el; }} />}
      </div>
      {last && form.open.length > 0 && <section aria-label="文字題" className="card mt-6 space-y-4">
        <p className="text-sm text-slate-600">以下選填。請不要寫自己或別人的姓名。原文只有平台管理員與負責這份調查的教練看得到，你的主管看不到；而且要滿 5 則才會顯示。</p>
        {form.open.map((q) => <label key={q.id} className="block text-sm font-medium text-slate-800">{q.text}<textarea className="input mt-1" rows={3} maxLength={form.commentMax} value={comments[q.id] ?? ''} onChange={(e) => setComments((c) => ({ ...c, [q.id]: e.target.value }))} /></label>)}
      </section>}
      {showMissing && missing.length > 0 && <p role="alert" className="mt-4 text-sm text-red-600">還有 {missing.length} 題沒有作答。</p>}
      {sendError && <p role="alert" className="mt-4 text-sm text-red-600">{sendError}</p>}
      <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row">
        {page > 0 && <button type="button" className="btn-secondary w-full sm:w-auto" disabled={busy} onClick={() => turn(page - 1)}>上一頁</button>}
        {last ? <button type="button" className="btn-primary w-full sm:w-auto" disabled={busy} aria-busy={busy} onClick={submit}>{busy ? '送出中…' : '匿名送出'}</button>
          : <button type="button" className="btn-primary w-full sm:w-auto" onClick={next}>下一頁</button>}
      </div>
      <Notice text={form.notice} />
    </>);
}
