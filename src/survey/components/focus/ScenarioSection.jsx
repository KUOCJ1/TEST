import { useState } from 'react';
import { api } from '../../api/client';
import { useLeaderScenarios } from '../../hooks/useLeaderScenarios.js';

const OUTCOME = { correct: '答對', conservative: '保守（不算對也不算錯）', wrong: '和正解不同' };
const summary = (d) => `答對 ${d.correct}／${d.total} 題${d.conservative ? `，保守 ${d.conservative} 題` : ''}${d.previousCorrect !== undefined ? `（上一次 ${d.previousCorrect} 題）` : ''}`;
const labelOf = (d, id) => d.choices.find((c) => c.id === id)?.label ?? '—';

/** 情境判讀：題目、正解與理由都由伺服器給；送出前只有題目與選項。 */
export function ScenarioSection({ submissionId, readOnly }) {
  const [d, setD] = useLeaderScenarios(submissionId); const [picked, setPicked] = useState({}); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  if (!d.enabled) return null;
  const submit = async () => { setBusy(true); setError(''); try { setD(await api.leaderScenarioSubmit(submissionId, picked)); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  return (
    <section aria-label="情境判讀" className="rounded-xl bg-white p-4 ring-1 ring-paper-300">
      <h3 className="text-base font-bold text-slate-800">情境判讀</h3>
      {d.answered ? <>
        <p className="mt-1 text-sm font-semibold text-slate-800">{summary(d)}</p>
        <ol className="mt-3 space-y-3">{d.items.map((x, i) => <li key={x.id} className="border-t border-slate-200 pt-3 text-sm leading-relaxed text-slate-700"><p className="text-slate-900">{i + 1}. {x.text}</p><p className="mt-1">您的判斷：{labelOf(d, x.choice)}．{OUTCOME[x.outcome]}</p><p className="font-semibold text-slate-900">正解：{labelOf(d, x.answer)}</p><p className="whitespace-pre-wrap">{x.reason}</p></li>)}</ol>
      </> : !d.items || readOnly ? <p className="mt-1 text-sm text-slate-600">這一段還沒作答。</p> : <>
        <p className="mt-1 text-sm text-slate-600">6 個情境，各選一個最接近的判斷。分數和上面的構面分開計，送出後可以看到正解與理由。</p>
        <ol className="mt-3 space-y-4">{d.items.map((x, i) => <li key={x.id}><p id={`sc-${x.id}`} className="text-sm leading-relaxed text-slate-900">{i + 1}. {x.text}</p>
          <div role="radiogroup" aria-labelledby={`sc-${x.id}`} className="mt-2 grid gap-2 sm:grid-cols-3">{d.choices.map((c) => <label key={c.id} className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${picked[x.id] === c.id ? 'border-ink-700 bg-ink-700/10 font-semibold' : 'border-slate-300'}`}><input type="radio" name={`sc-${submissionId}-${x.id}`} checked={picked[x.id] === c.id} onChange={() => setPicked((p) => ({ ...p, [x.id]: c.id }))} />{c.label}</label>)}</div></li>)}</ol>
        {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
        <button type="button" className="btn-primary mt-4" disabled={busy || d.items.some((x) => !picked[x.id])} onClick={submit}>送出情境判讀</button>
      </>}
    </section>);
}

export function ScenarioPrint({ submissionId }) {
  const [d] = useLeaderScenarios(submissionId);
  if (!d.enabled || !d.answered) return null;
  return (
    <div style={{ marginBottom: 16 }}><h3 style={{ fontSize: 14, fontWeight: 800, breakAfter: 'avoid' }}>情境判讀：{summary(d)}</h3>
      {d.items.map((x, i) => <div key={x.id} style={{ borderTop: '1px solid #d3dad4', padding: '7px 0', fontSize: 11, lineHeight: 1.7, breakInside: 'avoid' }}><div>{i + 1}. {x.text}</div><div>您的判斷：{labelOf(d, x.choice)}．{OUTCOME[x.outcome]}</div><div><strong>正解：{labelOf(d, x.answer)}</strong>。{x.reason}</div></div>)}</div>);
}
