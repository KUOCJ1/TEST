import { formatDay } from '../utils/format';
import GoalComments, { RemovedGoalComments } from './GoalComments';

/** 計畫內容（學員與主管共用）。onToggle 有值時行動可以勾選；baseline 只有主管端、且學員有分享時才會有。notes 有值時，評語顯示在各目標下面。 */
export default function PlanView({ content, onToggle = null, busy = false, notes = null, manager = false, onComment = null }) {
  return (
    <div>
      <p className="text-sm text-slate-500">期間：{formatDay(content.startDate)}－{formatDay(content.endDate)}</p>
      <ol className="mt-3 space-y-4">
        {content.items.map((it, i) => (
          <li key={it.id} className="rounded-lg bg-white p-4 ring-1 ring-slate-200">
            <p className="font-semibold text-slate-800">{i + 1}. {it.goal}{it.doneAt && <span className="ml-2 text-sm font-normal text-emerald-700">已完成</span>}</p>
            <dl className="mt-2 space-y-1 text-sm text-slate-600">
              {it.dimensionName && <div><dt className="inline font-medium text-slate-700">構面：</dt><dd className="inline">{it.dimensionName}{typeof it.baseline === 'number' ? `（分享的自評 ${it.baseline}%）` : ''}</dd></div>}
              <div><dt className="inline font-medium text-slate-700">成功指標：</dt><dd className="inline">{it.metric}</dd></div>
              {it.support && <div><dt className="inline font-medium text-slate-700">需要的支持：</dt><dd className="inline">{it.support}</dd></div>}
              <div><dt className="inline font-medium text-slate-700">完成日：</dt><dd className="inline">{formatDay(it.dueDate)}</dd></div>
            </dl>
            <p className="mt-3 text-sm font-medium text-slate-700">行動</p>
            <ul className="mt-1 text-sm text-slate-700">
              {it.actions.map((a) => (
                <li key={a.id}>{onToggle ? (
                  <label className="flex min-h-[44px] items-center gap-3"><input type="checkbox" className="h-5 w-5 shrink-0 accent-ink-700" checked={Boolean(a.doneAt)} disabled={busy} onChange={() => onToggle({ itemId: it.id, actionId: a.id, done: !a.doneAt })} />{a.text}</label>
                ) : <span className="block py-0.5">{a.doneAt ? '（已做到）' : '（進行中）'}{a.text}</span>}</li>
              ))}
            </ul>
            {onToggle && <button type="button" className="btn-secondary btn-sm mt-2" disabled={busy} onClick={() => onToggle({ itemId: it.id, done: !it.doneAt })} aria-label={`第 ${i + 1} 項${it.doneAt ? '改回進行中' : '標記完成'}`}>{it.doneAt ? '改回進行中' : '這一項完成了'}</button>}
            {notes && <GoalComments item={it} index={i} notes={notes} manager={manager} onAdd={onComment} />}
          </li>
        ))}
      </ol>
      {notes && <RemovedGoalComments content={content} notes={notes} />}
    </div>
  );
}

export function PlanVersions({ versions }) {
  if (!versions?.length) return null;
  return (
    <details className="mt-4 text-sm text-slate-600">
      <summary className="cursor-pointer font-semibold">先前確認過的版本（{versions.length}）</summary>
      {[...versions].reverse().map((v, i) => (
        <div key={v.confirmedAt ?? i} className="mt-2 rounded-lg bg-slate-50 p-3">
          <p className="text-xs text-slate-500">{formatDay(v.confirmedAt)} 確認</p>
          <ul className="mt-1 list-disc pl-5">{v.items.map((it) => <li key={it.id}>{it.goal}；指標：{it.metric}；完成日 {formatDay(it.dueDate)}</li>)}</ul>
        </div>
      ))}
    </details>
  );
}
