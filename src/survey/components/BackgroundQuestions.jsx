/** 不計分的題目：單選與有上限的多選（config.BACKGROUND）。 */
export default function BackgroundQuestions({ questions, answers, onChange, invalidIds, refs }) {
  return (
    <section className="mt-7" aria-label="基本資料與需求">
      <h2 className="border-b border-slate-200 pb-3 text-lg font-semibold text-slate-900">基本資料與需求<span className="ml-2 text-sm font-normal text-slate-500">不計分</span></h2>
      <div className="mt-3 space-y-3">{questions.map((q) => {
        const multi = q.type === 'multi'; const value = multi ? answers[q.id] ?? [] : answers[q.id]; const full = multi && value.length >= q.max; const invalid = invalidIds.includes(q.id);
        const pick = (o) => onChange(q.id, multi ? (value.includes(o) ? value.filter((x) => x !== o) : [...value, o]) : o);
        return (
          <div key={q.id} ref={(el) => { refs.current[q.id] = el; }} role={multi ? 'group' : 'radiogroup'} aria-labelledby={`bg-${q.id}`} className={`rounded-xl border p-4 ${invalid ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'}`}>
            <p id={`bg-${q.id}`} className="font-medium text-slate-900">{q.text}{multi && <span className="ml-1 text-sm font-normal text-slate-500">（最多 {q.max} 項）</span>}</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">{q.options.map((o) => { const on = multi ? value.includes(o) : value === o; return (
              <label key={o} className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${on ? 'border-ink-700 bg-ink-700/10 font-semibold' : 'border-slate-300'} ${full && !on ? 'cursor-not-allowed text-slate-500' : ''}`}><input type={multi ? 'checkbox' : 'radio'} name={q.id} checked={on} disabled={full && !on} onChange={() => pick(o)} />{o}</label>); })}</div>
          </div>);
      })}</div>
    </section>);
}
