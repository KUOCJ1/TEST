import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { getAssessment } from '../data/assessments/index.js';
import { blankItem, itemFromGoal } from './planText';

const normalize = (c) => ({ startDate: c.startDate, endDate: c.endDate, items: c.items.map((i) => ({ ...i, dimensionId: i.dimensionId ?? '', dimensionName: i.dimensionName ?? '', dueDate: i.dueDate ?? '', actions: i.actions.length ? i.actions : [{ text: '' }] })) });

/** 草稿編輯。只有本人看得到；按「送出」才會給主管。 */
export default function PlanEditor({ initial, extra = null, assessmentId, confirmed, onSave, onSubmit, onDiscard, onDirty }) {
  const [form, setFormState] = useState(() => normalize(extra ? { ...initial, items: [...initial.items.filter((i) => i.goal || i.metric || i.dimensionId || i.actions.some((a) => a.text)), extra] } : initial));
  const [saved, setSaved] = useState(() => JSON.stringify(normalize(initial)));
  const [goals, setGoals] = useState([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const setForm = (next) => { setError(''); setFormState(next); }; // 改了內容就收掉舊的錯誤訊息
  const dirty = JSON.stringify(form) !== saved;
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  useEffect(() => { let alive = true; Promise.resolve(api.myGoals()).then((g) => alive && setGoals((g ?? []).filter((x) => !x.achievedAt))).catch(() => {}); return () => { alive = false; }; }, []);
  const dims = getAssessment(assessmentId)?.DIMENSIONS ?? [];
  const setItem = (i, patch) => setForm((f) => ({ ...f, items: f.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
  const setAction = (i, k, text) => setItem(i, { actions: form.items[i].actions.map((a, j) => (j === k ? { ...a, text } : a)) });
  const full = form.items.length >= 3;
  const run = async (kind) => {
    setBusy(kind); setError('');
    try { await onSave(form); setSaved(JSON.stringify(form)); if (kind === 'submit') await onSubmit(); }
    catch (e) { setError(e.message || '儲存失敗，請再試一次'); } finally { setBusy(''); }
  };
  return (
    <section aria-label="編輯發展計畫" className="card">
      <h3 className="text-base font-bold text-slate-700">{confirmed ? '修改計畫' : '擬定計畫'}</h3>
      <p className="mt-0.5 text-sm text-slate-500">草稿只有你看得到，按「送出」之後主管才看得到，本班教練也可以查看（不含追蹤紀錄）。{confirmed ? '改目標、成功指標、完成日或增減項目，要請主管重新確認；只改行動或需要的支持不用。' : '最多 3 項，先選最重要的。'}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium text-slate-700">開始日<input type="date" className="input mt-1 w-full" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></label>
        <label className="text-sm font-medium text-slate-700">結束日<input type="date" className="input mt-1 w-full" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></label>
      </div>
      <ol className="mt-4 space-y-4">
        {form.items.map((it, i) => (
          <li key={it.id ?? `new-${i}`} className="rounded-lg bg-white p-4 ring-1 ring-slate-200">
            <div className="flex items-center justify-between gap-2"><p className="font-semibold text-slate-700">第 {i + 1} 項</p>
              <button type="button" className="btn-icon" aria-label={`移除第 ${i + 1} 項`} onClick={() => setForm((f) => ({ ...f, items: f.items.filter((_, j) => j !== i) }))}><Trash2 className="h-4 w-4" /></button></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700 sm:col-span-2">目標<textarea rows={2} maxLength={300} className="input mt-1 w-full" placeholder="六個月後，你想做到什麼？" value={it.goal} onChange={(e) => setItem(i, { goal: e.target.value })} /></label>
              <label className="text-sm font-medium text-slate-700">對應構面（選填）
                <select className="input mt-1 w-full" value={it.dimensionId} onChange={(e) => setItem(i, { dimensionId: e.target.value, dimensionName: dims.find((d) => d.id === e.target.value)?.name ?? '' })}>
                  <option value="">不指定</option>
                  {it.dimensionId && !dims.some((d) => d.id === it.dimensionId) && <option value={it.dimensionId}>{it.dimensionName}</option>}
                  {dims.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select></label>
              <label className="text-sm font-medium text-slate-700">完成日<input type="date" className="input mt-1 w-full" min={form.startDate} max={form.endDate} value={it.dueDate} onChange={(e) => setItem(i, { dueDate: e.target.value })} /></label>
              <label className="text-sm font-medium text-slate-700">成功指標<input className="input mt-1 w-full" maxLength={200} placeholder="怎麼知道做到了？" value={it.metric} onChange={(e) => setItem(i, { metric: e.target.value })} /></label>
              <label className="text-sm font-medium text-slate-700">需要的支持（選填）<input className="input mt-1 w-full" maxLength={300} placeholder="希望主管或公司幫什麼忙？" value={it.support} onChange={(e) => setItem(i, { support: e.target.value })} /></label>
            </div>
            <p className="mt-3 text-sm font-medium text-slate-700">行動（最多 5 個）</p>
            <ul className="mt-1 space-y-2">
              {it.actions.map((a, k) => (
                <li key={a.id ?? `a-${k}`} className="flex gap-2"><input className="input min-w-0 flex-1" maxLength={200} aria-label={`第 ${i + 1} 項的行動 ${k + 1}`} value={a.text} onChange={(e) => setAction(i, k, e.target.value)} />
                  {it.actions.length > 1 && <button type="button" className="btn-icon shrink-0" aria-label={`移除第 ${i + 1} 項的行動 ${k + 1}`} onClick={() => setItem(i, { actions: it.actions.filter((_, j) => j !== k) })}><Trash2 className="h-4 w-4" /></button>}</li>
              ))}
            </ul>
            {it.actions.length < 5 && <button type="button" className="btn-ghost btn-sm mt-2" onClick={() => setItem(i, { actions: [...it.actions, { text: '' }] })}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> 新增行動</button>}
          </li>
        ))}
      </ol>
      {!full && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" className="btn-secondary btn-sm" onClick={() => setForm((f) => ({ ...f, items: [...f.items, blankItem()] }))}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> 新增一項</button>
          {goals.length > 0 && (
            <select aria-label="從我的發展目標帶入" className="input w-full sm:w-auto sm:max-w-xs" value="" onChange={(e) => { const g = goals.find((x) => x.id === e.target.value); if (g) setForm((f) => ({ ...f, items: [...f.items.filter((x) => x.goal || x.metric || x.actions.some((a) => a.text)), itemFromGoal(g)] })); }}>
              <option value="">從我的發展目標帶入…</option>
              {goals.map((g) => <option key={g.id} value={g.id}>{g.text}</option>)}
            </select>
          )}
        </div>
      )}
      {goals.length > 0 && !full && <p className="mt-1 text-xs text-slate-500">只會帶入目標文字與行動，追蹤筆記不會帶過去。送出後主管看得到帶入的內容。</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" disabled={Boolean(busy) || !form.items.length} aria-busy={busy === 'submit'} onClick={() => run('submit')}>{busy === 'submit' ? '送出中…' : '送出'}</button>
        <button type="button" className="btn-secondary" disabled={Boolean(busy) || !dirty} aria-busy={busy === 'save'} onClick={() => run('save')}>{busy === 'save' ? '儲存中…' : '儲存草稿'}</button>
        <button type="button" className="btn-ghost" disabled={Boolean(busy)} onClick={onDiscard}>不改了</button>
        {dirty && <span className="text-xs font-semibold text-amber-700">有尚未儲存的變更</span>}
      </div>
    </section>
  );
}
