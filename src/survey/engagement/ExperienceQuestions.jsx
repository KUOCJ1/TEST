import { hasOwnExperience, missingExperience } from './wpvText';

const legend = 'float-left mb-3 w-full p-0 text-base font-medium leading-relaxed text-slate-900';
const box = (invalid) => `question-card scroll-mt-28 rounded-xl border px-4 py-4 shadow-card ${invalid ? 'border-red-300 bg-red-50' : 'border-ink-700/10 bg-paper-50'}`;
const Missing = () => <span className="ml-2 text-sm font-medium text-red-600">（尚未作答）</span>;
const chip = (on) => `flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${on ? 'border-ink-700 bg-ink-700 font-semibold text-white' : 'border-[color:var(--border-strong)] bg-white text-slate-700'}`;

/** 經歷與目睹（頻率，可選不想回答）與來源（多選）。結果只在全公司層級以區間呈現。 */
export function ExperienceQuestions({ form, answers, onPick, showMissing, setRef }) {
  const { source } = form;
  const picked = answers[source.id] ?? [];
  const missing = new Set(showMissing ? missingExperience(form, answers).map((q) => q.id) : []);
  const toggle = (id) => onPick(source.id, picked.includes(id) ? picked.filter((x) => x !== id) : id === 'skip' ? ['skip'] : [...picked.filter((x) => x !== 'skip'), id]);
  const first = form.items.length + 1;
  return (
    <>
      <p className="rounded-lg bg-paper-100 p-3 text-sm leading-relaxed text-slate-800">接下來問的是過去 6 個月的情況。這幾題只算全公司的合計，不分單位，而且用區間表示；每一題都可以選「{form.skipLabel}」。</p>
      {form.experience.map((q, i) => (
        <fieldset key={q.id} ref={(el) => setRef(q.id, el)} className={box(missing.has(q.id))}>
          <legend className={legend}><span className="mr-1.5 font-bold text-ink-700">{first + i}.</span>{q.text}{missing.has(q.id) && <Missing />}</legend>
          <div role="radiogroup" aria-label={q.text} className="clear-both grid grid-cols-2 gap-2 sm:grid-cols-3">
            {[...form.frequency.map((label, v) => [v, label]), ['skip', form.skipLabel]].map(([v, label]) => (
              <label key={v} className={chip(answers[q.id] === v)}><input type="radio" name={q.id} checked={answers[q.id] === v} onChange={() => onPick(q.id, v)} />{label}</label>))}
          </div>
        </fieldset>))}
      {hasOwnExperience(answers) && (
        <fieldset ref={(el) => setRef(source.id, el)} className={box(missing.has(source.id))}>
          <legend className={legend}>{source.text}（可複選）{missing.has(source.id) && <Missing />}</legend>
          <div className="clear-both grid grid-cols-2 gap-2 sm:grid-cols-3">
            {source.options.map((o) => <label key={o.id} className={chip(picked.includes(o.id))}><input type="checkbox" checked={picked.includes(o.id)} onChange={() => toggle(o.id)} />{o.label}</label>)}
          </div>
        </fieldset>)}
    </>);
}
