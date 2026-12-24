import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import LoadingState from '../components/LoadingState';
import { useConfirm } from '../components/useConfirm';
import { useToast } from '../components/useToast';
import { useUnsavedGuard } from '../hooks/useUnsavedGuard';
import PlanEditor from './PlanEditor';
import PlanNotes from './PlanNotes';
import PlanPrintable from './PlanPrintable';
import PlanView, { PlanVersions } from './PlanView';
import { blankItem, PLAN_STATUS } from './planText';

/** 學員的個人發展計畫。有主管才能擬；主管解除或班級封存後，已有的計畫仍可唯讀查看。 */
export default function MyPlanPage() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const showToast = useToast();
  const guard = useUnsavedGuard(confirm);
  const [data, setData] = useState(null);
  const [groupId, setGroupId] = useState(null);
  const [editing, setEditing] = useState(false);
  const [printing, setPrinting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { let alive = true; api.myPlans().then((d) => alive && setData(d)).catch((e) => alive && setError(e.message || '讀取失敗')); return () => { alive = false; }; }, []);
  const onDirty = useCallback((v) => guard.setDirty('plan', v), [guard]);
  if (!data) return error ? <main className="mx-auto max-w-3xl px-4 py-8"><p role="alert" className="text-sm text-slate-600">{error}</p></main> : <LoadingState />;

  const eligible = data.eligible.find((e) => e.groupId === groupId) ?? data.eligible[0] ?? null;
  const plan = eligible ? data.plans.find((p) => p.groupId === eligible.groupId && p.status !== 'done') ?? null : null;
  const others = data.plans.filter((p) => p !== plan && p.content && (p.readOnly || p.groupId !== eligible?.groupId) && !data.eligible.some((e) => e.groupId === p.groupId && p.status !== 'done'));
  const act = async (fn, message) => {
    setBusy(true); setError('');
    try { setData(await fn()); if (message) showToast?.(message); } catch (e) { setError(e.message || '操作失敗'); } finally { setBusy(false); }
  };
  const id = eligible?.groupId;
  const openEditor = editing || (plan && !plan.content);
  const start = plan?.draft ?? plan?.content ?? { ...data.defaults, items: [blankItem()] };
  const discard = async () => {
    if (plan?.draft && !(await confirm({ title: '捨棄草稿', message: plan.content ? '會回到上次送出的內容。' : '這份草稿會刪除。', confirmLabel: '捨棄', danger: true }))) return;
    if (plan?.draft) await act(() => api.discardPlanDraft(id), '已捨棄草稿');
    setEditing(false);
  };
  const allDone = plan?.content?.items.every((i) => i.doneAt);

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <header className="mb-5">
        <h2 className="text-2xl font-bold text-slate-900">個人發展計畫</h2>
        <p className="mt-1 text-sm text-slate-500">和主管約好接下來要發展什麼、怎麼做、需要什麼支持。這份計畫只用於發展，不是考核。</p>
      </header>
      {data.eligible.length > 1 && (
        <label className="mb-4 block text-sm font-medium text-slate-600">班級
          <select className="input mt-1 w-full sm:max-w-sm" value={id} onChange={async (e) => { const next = e.target.value; if (await guard.confirmLeave()) { setEditing(false); setGroupId(next); } }}>{data.eligible.map((x) => <option key={x.groupId} value={x.groupId}>{x.groupName}（主管：{x.managerName}）</option>)}</select>
        </label>
      )}
      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}
      {!eligible && !others.length && <div className="card text-sm text-slate-600">教練替你指派主管之後，就可以在這裡擬發展計畫。想自己先開始，可以到「我的學習」訂發展目標。</div>}
      {eligible && (
        <div className="space-y-5">
          {!plan && !editing && <section className="card"><p className="text-sm text-slate-600">你的主管是 {eligible.managerName}。計畫期間預設 6 個月，最多 3 項。</p><button type="button" className="btn-primary mt-3" onClick={() => setEditing(true)}>開始擬計畫</button></section>}
          {plan?.content && (
            <section className="card" aria-label="目前的計畫">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-slate-700">目前的計畫：{PLAN_STATUS[plan.status]}</h3>
                <span className="flex flex-wrap gap-2"><button type="button" className="btn-secondary btn-sm" onClick={() => setPrinting(plan)}>列印</button>{!openEditor && <button type="button" className="btn-secondary btn-sm" onClick={() => setEditing(true)}>{plan.draft ? '繼續改草稿' : '修改計畫'}</button>}</span>
              </div>
              {plan.returnNote && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">主管的意見：{plan.returnNote}</p>}
              <div className="mt-3"><PlanView content={plan.content} busy={busy} onToggle={plan.confirmedAt ? (p) => act(() => api.setPlanProgress(id, p)) : null} /></div>
              {plan.status === 'confirmed' && allDone && <button type="button" className="btn-primary mt-4" disabled={busy} onClick={() => act(() => api.completePlan(id), '計畫完成了')}>整份計畫完成</button>}
              <PlanVersions versions={plan.versions} />
            </section>
          )}
          {openEditor && <PlanEditor key={`${id}-${plan?.rev ?? 0}`} initial={start} assessmentId={eligible.assessmentId} confirmed={Boolean(plan?.confirmedAt)} onDirty={onDirty} onDiscard={discard}
            onSave={async (form) => { setData(await api.savePlanDraft(id, form)); }} onSubmit={async () => { const d = await api.submitPlan(id); setData(d); setEditing(false); showToast?.(d.plans.find((p) => p.groupId === id && p.status !== 'done')?.status === 'confirmed' ? '已更新，不需要重新確認' : '已送出，等主管確認'); }} />}
          {plan?.content && <PlanNotes notes={plan.notes} hint="你和主管都看得到、都能寫。" onAdd={async (t) => setData(await api.addPlanNote(id, t))} />}
        </div>
      )}
      {others.length > 0 && (
        <section className="mt-6" aria-label="過去的計畫"><h3 className="mb-2 text-base font-bold text-slate-700">過去的計畫</h3>
          {others.map((p) => (
            <details key={p.id} className="card mb-3"><summary className="cursor-pointer text-sm font-semibold text-slate-700">{p.groupName ?? '已結束的班級'}（{PLAN_STATUS[p.status]}）</summary>
              <div className="mt-3"><PlanView content={p.content} /><button type="button" className="btn-secondary btn-sm my-3" onClick={() => setPrinting(p)}>列印</button><PlanNotes notes={p.notes} hint="只能查看。" /></div></details>
          ))}</section>
      )}
      {printing && <PlanPrintable plan={printing} name={user.name} groupName={printing.groupName ?? ''} managerName={eligible?.groupId === printing.groupId ? eligible.managerName : ''} onClose={() => setPrinting(null)} />}
    </main>
  );
}
