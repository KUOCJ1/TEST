import { useState } from 'react';
import PlanPrintable from './PlanPrintable';
import PlanView, { PlanVersions } from './PlanView';
import { PLAN_STATUS_MANAGER } from './planText';

/** 主管端的發展計畫：能確認、退回，或在單一目標下面寫評語；不能改成員的文字。 */
export default function ManagerPlanSection({ plan, member, onDecide, onComment = null }) {
  const [note, setNote] = useState('');
  const [returning, setReturning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [printing, setPrinting] = useState(false);
  if (!plan) return <section aria-label="發展計畫" className="card text-sm text-slate-600">{member.name} 還沒有送出發展計畫。</section>;
  const decide = async (decision) => {
    setBusy(true); setError('');
    try { await onDecide({ decision, rev: plan.rev, note: note.trim() }); setReturning(false); setNote(''); } catch (e) { setError(e.message || '操作失敗，請再試一次'); } finally { setBusy(false); }
  };
  return (
    <section aria-label="發展計畫" className="card">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-base font-bold text-slate-700">發展計畫：{PLAN_STATUS_MANAGER[plan.status]}</h3><button type="button" className="btn-secondary btn-sm" onClick={() => setPrinting(true)}>列印</button></div>
      {plan.returnNote && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">您退回時的意見：{plan.returnNote}</p>}
      <div className="mt-3"><PlanView content={plan.content} notes={plan.notes} manager onComment={plan.status === 'done' ? null : onComment} /></div>
      {plan.status === 'submitted' && (
        <div className="mt-4 border-t border-slate-100 pt-4">
          {returning ? (
            <>
              <label className="block text-sm font-medium text-slate-700">您的意見（成員會看到）<textarea rows={3} maxLength={500} className="input mt-1 w-full" value={note} onChange={(e) => setNote(e.target.value)} /></label>
              <div className="mt-3 flex flex-wrap gap-3"><button type="button" className="btn-primary" disabled={busy || !note.trim()} onClick={() => decide('returned')}>退回給成員修改</button><button type="button" className="btn-secondary" onClick={() => setReturning(false)}>取消</button></div>
            </>
          ) : <div className="flex flex-wrap gap-3"><button type="button" className="btn-primary" disabled={busy} aria-busy={busy} onClick={() => decide('confirmed')}>確認計畫</button><button type="button" className="btn-secondary" disabled={busy} onClick={() => setReturning(true)}>退回並附上意見</button></div>}
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      <PlanVersions versions={plan.versions} />
      {printing && <PlanPrintable plan={plan} name={member.name} groupName={member.group.name} managerName="" onClose={() => setPrinting(false)} />}
    </section>
  );
}
