import { useState, useId, useEffect } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { useToast } from './useToast';
import { STAGE_TYPES, STAGE_TYPE_LABEL, MAX_STAGES, effectiveStages, hasCustomStages, stageState } from '../utils/stages.js';

// Sprint T1：班級階段的編輯器（設計說明 docs/CLASS_TIMELINE.md）。
// 階段有順序、各自的日期與類型；選填的階段（如 30／60 天追蹤）沒做不算落後。
// 存檔時整份送出（PUT /coach/groups/:id 的 stages）；伺服器會把開始日、截止日同步成「最早開始日、最後一個評測階段的截止日」。

const STATE_LABEL = { past: '已過', current: '進行中', upcoming: '未到' };
const STATE_CLASS = { past: 'bg-slate-100 text-slate-500', current: 'bg-green-50 text-green-700', upcoming: 'bg-amber-50 text-amber-700' };
const blankStage = () => ({ id: `new-${Math.random().toString(36).slice(2, 8)}`, name: '', type: 'pre', startDate: '', endDate: '', optional: false, isNew: true });
const plain = (rows) => rows.map(({ id, name, type, startDate, endDate, optional, isNew }) => ({ ...(isNew ? {} : { id }), name, type, startDate, endDate, optional }));
const sameRows = (a, b) => JSON.stringify(plain(a)) === JSON.stringify(plain(b));

export default function GroupStagesEditor({ group, onUpdated, guard = null, startEditing = false }) {
  const idBase = useId();
  const showToast = useToast();
  const baseRows = () => {
    const rows = effectiveStages(group).map((s) => ({ ...s }));
    return rows.length ? rows : [blankStage()];
  };
  const [rows, setRows] = useState(baseRows);
  const [eventDate, setEventDate] = useState(group.eventDate ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const custom = hasCustomStages(group);
  const dirty = !sameRows(rows, custom ? group.stages.slice().sort((a, b) => a.order - b.order) : baseRows()) || (startEditing && !custom);
  useEffect(() => { guard?.setDirty('schedule-dates', dirty); return () => guard?.setDirty('schedule-dates', false); }, [dirty, guard]);

  const patch = (i, p) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const move = (i, d) => setRows((rs) => { const n = [...rs]; const j = i + d; if (j < 0 || j >= n.length) return rs; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const remove = (i) => setRows((rs) => rs.filter((_, k) => k !== i));
  const add = () => setRows((rs) => (rs.length >= MAX_STAGES ? rs : [...rs, blankStage()]));

  const run = async (fn, okMsg) => {
    setSaving(true); setError('');
    try { const updated = await fn(); onUpdated(updated); showToast(okMsg); return updated; } catch (e) { setError(e.message || '儲存失敗'); return null; } finally { setSaving(false); }
  };
  const save = async () => {
    const bad = rows.findIndex((r) => !r.name.trim() || !r.startDate || !r.endDate);
    if (bad >= 0) { setError(`第 ${bad + 1} 個階段的名稱、開始日、截止日都要填`); return; }
    const updated = await run(() => api.updateGroup(group.id, { stages: plain(rows) }), '已儲存階段');
    if (updated?.stages) setRows(updated.stages.slice().sort((a, b) => a.order - b.order).map((s) => ({ ...s })));
  };
  const applyTemplate = async () => {
    if (!eventDate) { setError('請先填上課日'); return; }
    const updated = await run(() => api.applyStagesTemplate(group.id, eventDate), '已依範本帶出各階段日期');
    if (updated?.stages) setRows(updated.stages.slice().sort((a, b) => a.order - b.order).map((s) => ({ ...s })));
  };
  const backToDates = async () => { await run(() => api.updateGroup(group.id, { stages: [] }), '已改回只用開始日與截止日'); };

  const now = new Date();
  return (
    <div className="space-y-3">
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>}
      <p className="text-xs text-slate-500">
        每個階段有自己的開始日與截止日；「選填」的階段（例如 30／60 天追蹤）沒做不算落後。班級的開始日與截止日會自動跟著階段走（最早開始日、最後一個評測階段的截止日）。
      </p>
      <ol className="space-y-2" aria-label="班級階段">
        {rows.map((r, i) => {
          const complete = r.startDate && r.endDate && r.endDate >= r.startDate;
          const state = complete ? stageState(r, now) : null;
          return (
            <li key={r.id} className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1.4fr_1fr_1fr_1fr]">
                <div className="col-span-2 sm:col-span-1">
                  <label htmlFor={`${idBase}-n${i}`} className="mb-1 block text-xs font-medium text-slate-500">第 {i + 1} 站 名稱</label>
                  <input id={`${idBase}-n${i}`} className="input" value={r.name} maxLength={30} onChange={(e) => patch(i, { name: e.target.value })} />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label htmlFor={`${idBase}-t${i}`} className="mb-1 block text-xs font-medium text-slate-500">類型</label>
                  <select id={`${idBase}-t${i}`} className="input" value={r.type} onChange={(e) => patch(i, { type: e.target.value })}>
                    {STAGE_TYPES.map((t) => <option key={t} value={t}>{STAGE_TYPE_LABEL[t]}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor={`${idBase}-s${i}`} className="mb-1 block text-xs font-medium text-slate-500">開始日</label>
                  <input id={`${idBase}-s${i}`} type="date" className="input" value={r.startDate} onChange={(e) => patch(i, { startDate: e.target.value })} />
                </div>
                <div>
                  <label htmlFor={`${idBase}-e${i}`} className="mb-1 block text-xs font-medium text-slate-500">截止日</label>
                  <input id={`${idBase}-e${i}`} type="date" className="input" value={r.endDate} min={r.startDate || undefined} onChange={(e) => patch(i, { endDate: e.target.value })} />
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-xs text-slate-600">
                    <input type="checkbox" className="accent-ink-700" checked={r.optional} onChange={(e) => patch(i, { optional: e.target.checked })} /> 選填（沒做不算落後）
                  </label>
                  {state && <span className={`chip text-xs font-semibold ${STATE_CLASS[state]}`}>{STATE_LABEL[state]}</span>}
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" className="btn-secondary btn-sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`第 ${i + 1} 站往前移`}><ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /></button>
                  <button type="button" className="btn-secondary btn-sm" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={`第 ${i + 1} 站往後移`}><ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /></button>
                  <button type="button" className="btn-secondary btn-sm text-red-700" onClick={() => remove(i)} aria-label={`刪除第 ${i + 1} 站`}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></button>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-secondary btn-sm" onClick={add} disabled={rows.length >= MAX_STAGES}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> 新增階段</button>
        <button type="button" className="btn-primary btn-sm" onClick={save} aria-busy={saving} disabled={saving || !dirty}>{saving ? '處理中…' : '儲存階段'}</button>
        {dirty && <span className="text-xs font-semibold text-amber-700">有尚未儲存的變更</span>}
      </div>
      {group.templateId && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg bg-white p-3 ring-1 ring-slate-200">
          <div>
            <label htmlFor={`${idBase}-ev`} className="mb-1 block text-xs font-medium text-slate-500">上課日</label>
            <input id={`${idBase}-ev`} type="date" className="input" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
          </div>
          <button type="button" className="btn-secondary btn-sm" onClick={applyTemplate} disabled={saving}>依範本重新帶入各階段</button>
          <p className="basis-full text-xs text-slate-500">會用範本的預設天數重新算出全部階段日期，取代上面現有的階段（已經逐項改過的日期也會被取代）。</p>
        </div>
      )}
      {custom && (
        <button type="button" className="text-xs font-semibold text-slate-500 underline hover:text-slate-700" onClick={backToDates} disabled={saving}>改回只用開始日與截止日</button>
      )}
    </div>
  );
}
