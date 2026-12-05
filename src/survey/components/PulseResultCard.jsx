import { RATER_LABELS } from '../constants/raterTypes';
import { CHANGE_LABELS, formatDelta, pulseQuestions } from '../utils/pulse';
import { formatDateShort } from '../utils/format';

// 追蹤 360° 的一份結果（學員本人與教練看的是同一份彙總）。
export default function PulseResultCard({ pulse }) {
  const { result, baseline } = pulse;
  const questions = pulseQuestions(pulse.assessmentId, pulse.dimensionId);
  const textOf = (id) => questions.find((q) => q.id === id)?.text ?? id;
  return (
    <section aria-label={`追蹤 360：${pulse.dimensionName}`} className="rounded-xl border border-slate-200 bg-white px-4 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="font-semibold text-slate-800">追蹤 360°：{pulse.dimensionName}</h4>
        <span className="text-xs text-slate-500">{formatDateShort(pulse.createdAt)} 發起・回覆 {pulse.respondedCount}／{pulse.raterCount} 位</span>
      </div>
      {pulse.status === 'open' && (
        <p className="mt-2 text-sm text-slate-600">進行中，{formatDateShort(pulse.closesAt)} 截止。為了保護評分者，結果要等全部回覆或截止後才會顯示。</p>
      )}
      {pulse.status === 'done' && !result && (
        <p className="mt-2 text-sm text-slate-600">回覆不足 3 位，為了保護評分者的匿名，這次不顯示分數。</p>
      )}
      {result && (
        <div className="mt-3 space-y-3 text-sm">
          <div className="flex flex-wrap gap-3">
            <div className="rounded-lg bg-paper-50 px-3 py-2 ring-1 ring-paper-300">
              <p className="text-xs text-slate-500">這次他評平均</p>
              <p className="text-xl font-bold text-ink-700">{result.average.toFixed(2)}</p>
            </div>
            {baseline && (
              <div className="rounded-lg bg-paper-50 px-3 py-2 ring-1 ring-paper-300">
                <p className="text-xs text-slate-500">上一輪他評平均</p>
                <p className="text-xl font-bold text-slate-600">{baseline.average.toFixed(2)}</p>
              </div>
            )}
            {result.delta != null && (
              <div className="rounded-lg bg-paper-50 px-3 py-2 ring-1 ring-paper-300">
                <p className="text-xs text-slate-500">變化</p>
                <p className={`text-xl font-bold ${result.delta >= 0.2 ? 'text-emerald-700' : 'text-slate-600'}`}>{result.delta >= 0.2 ? '↑ ' : result.delta <= -0.2 ? '↓ ' : ''}{formatDelta(result.delta)}</p>
              </div>
            )}
          </div>
          {result.byType.length > 0 && (
            <p className="text-slate-600">{result.byType.map((t) => `${RATER_LABELS[t.type]} ${t.average.toFixed(2)}（${t.count} 位）`).join('、')}</p>
          )}
          <div>
            <p className="text-xs font-semibold text-slate-500">和一個月前相比，評分者覺得</p>
            <ul className="mt-1 flex flex-wrap gap-2">
              {Object.entries(CHANGE_LABELS).map(([k, label]) => (
                <li key={k} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-700">{label} {result.change[k] ?? 0} 位</li>
              ))}
            </ul>
          </div>
          <details>
            <summary className="cursor-pointer text-xs font-semibold text-brass-600">各題平均</summary>
            <ul className="mt-2 space-y-1">
              {result.items.map((it) => (
                <li key={it.id} className="flex justify-between gap-3 text-slate-600"><span>{textOf(it.id)}</span><span className="shrink-0 font-semibold">{it.average.toFixed(1)}</span></li>
              ))}
            </ul>
          </details>
        </div>
      )}
    </section>
  );
}
