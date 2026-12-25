import { useState } from 'react';
import { toDateInputValue } from '../utils/format';
import { ACTION_STATUS, GROUP_NAME, OUTCOME, OUTCOME_REASON, signed, targetName } from './engagementText';
import UnitActionPrintable from './UnitActionPrintable';

const today = () => toDateInputValue(new Date());
const label = 'block text-sm font-medium text-slate-700';
const NO_NAMES = '請不要寫姓名、職稱，或任何能認出是誰說的內容。';

function NoteForm({ word, units, initial, onSave, onCancel, busy }) {
  const [f, setF] = useState(initial ?? { unitId: units[0].id, date: today(), text: '' }); const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <form className="mt-3 grid gap-3 sm:grid-cols-2" aria-label="焦點團體摘要" onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <label className={label}>{word}<select className="input mt-1" value={f.unitId} onChange={set('unitId')}>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
      <label className={label}>日期<input type="date" required className="input mt-1" value={f.date} onChange={set('date')} /></label>
      <label className={`${label} sm:col-span-2`}>摘要<textarea required rows={5} maxLength={4000} className="input mt-1" placeholder="談了哪些主題、共同的看法、想先改的事" value={f.text} onChange={set('text')} /><span className="mt-1 block text-sm font-normal text-amber-700">{NO_NAMES}</span></label>
      <div className="flex gap-3 sm:col-span-2"><button type="submit" className="btn-primary" disabled={busy}>儲存摘要</button><button type="button" className="btn-ghost" onClick={onCancel}>取消</button></div>
    </form>);
}
function ActionForm({ word, units, bank, initial, onSave, onCancel, busy }) {
  const [f, setF] = useState(initial ?? { unitId: units[0].id, target: bank.axes[0].id, action: '', ownerRole: '', dueDate: '', status: 'todo' }); const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <form className="mt-3 grid gap-3 sm:grid-cols-2" aria-label="行動方案" onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <label className={label}>{word}<select className="input mt-1" value={f.unitId} onChange={set('unitId')}>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
      <label className={label}>對應的面向或題目<select className="input mt-1" value={f.target} onChange={set('target')}>{bank.axes.map((a) => <optgroup key={a.id} label={a.name}><option value={a.id}>{a.name}（整體）</option>{bank.items.filter((q) => q.axis === a.id).map((q) => <option key={q.id} value={q.id}>{q.text}</option>)}</optgroup>)}</select></label>
      <label className={`${label} sm:col-span-2`}>行動<textarea required rows={2} maxLength={500} className="input mt-1" value={f.action} onChange={set('action')} /></label>
      <label className={label}>負責角色<input required maxLength={40} className="input mt-1" placeholder="例如：營運主管（不寫姓名）" value={f.ownerRole} onChange={set('ownerRole')} /></label>
      <label className={label}>期限<input type="date" required className="input mt-1" value={f.dueDate} onChange={set('dueDate')} /></label>
      <label className={label}>狀態<select className="input mt-1" value={f.status} onChange={set('status')}>{Object.entries(ACTION_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <div className="flex gap-3 sm:col-span-2"><button type="submit" className="btn-primary" disabled={busy}>儲存行動</button><button type="button" className="btn-ghost" onClick={onCancel}>取消</button></div>
    </form>);
}

/** 焦點團體摘要、行動方案，以及複測後有沒有改善。 */
export default function ActionsPanel({ data, call, confirm }) {
  const { survey: s, units, bank, notes, actions } = data; const word = GROUP_NAME[s.groupBy];
  const [editing, setEditing] = useState(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [printUnit, setPrintUnit] = useState(units[0].id); const [printing, setPrinting] = useState(false);
  if (['draft', 'pending'].includes(s.status)) return <div className="card text-sm text-slate-700">發出邀請後，才能記錄焦點團體與行動方案。</div>;
  const unitName = (id) => units.find((u) => u.id === id)?.name ?? id;
  const save = (path) => async (f) => { setBusy(true); setError(''); try { await call(editing.row ? `/${path}/${editing.row.id}` : `/${path}`, editing.row ? 'PATCH' : 'POST', f); setEditing(null); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  const remove = async (path, row) => { if (!(await confirm({ title: '刪除這筆紀錄', message: '刪除後無法復原。', confirmLabel: '刪除', danger: true }))) return; setError(''); try { await call(`/${path}/${row.id}`, 'DELETE'); } catch (e) { setError(e.message); } };
  const buttons = (kind, path, row, name) => <span className="flex shrink-0 gap-1"><button type="button" className="btn-ghost btn-sm min-h-[44px]" aria-label={`編輯${name}`} onClick={() => setEditing({ kind, row })}>編輯</button><button type="button" className="btn-ghost btn-sm min-h-[44px]" aria-label={`刪除${name}`} onClick={() => remove(path, row)}>刪除</button></span>;
  const is = (kind, row) => editing?.kind === kind && editing.row?.id === row?.id;
  return (
    <div className="space-y-5">
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <section aria-label="焦點團體" className="card">
        <h3 className="text-lg font-bold text-slate-900">焦點團體摘要</h3><p className="mt-1 text-sm text-slate-600">{NO_NAMES}</p>
        <ul className="mt-2 divide-y divide-slate-200">{notes.map((n) => <li key={n.id} className="py-3">{is('note', n) ? <NoteForm word={word} units={units} initial={n} busy={busy} onSave={save('notes')} onCancel={() => setEditing(null)} /> : <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0 text-sm"><p className="font-semibold text-slate-900">{unitName(n.unitId)}．{n.date}</p><p className="mt-1 whitespace-pre-wrap break-words text-slate-700">{n.text}</p></div>{buttons('note', 'notes', n, `${unitName(n.unitId)}的摘要`)}</div>}</li>)}</ul>
        {is('note', null) ? <NoteForm word={word} units={units} busy={busy} onSave={save('notes')} onCancel={() => setEditing(null)} /> : <button type="button" className="btn-secondary mt-3" onClick={() => setEditing({ kind: 'note', row: null })}>新增摘要</button>}
      </section>
      <section aria-label="行動方案清單" className="card">
        <h3 className="text-lg font-bold text-slate-900">行動方案</h3><p className="mt-1 text-sm text-slate-600">建立複測場次並截止後，這裡會標出對應的分數有沒有改善。平均差 {data.improveDelta} 分以上才標「有改善」或「變差」；這個門檻是參考值，也不代表是這個行動造成的。</p>
        <ul className="mt-2 divide-y divide-slate-200">{actions.map((a) => <li key={a.id} className="py-3">{is('action', a) ? <ActionForm word={word} units={units} bank={bank} initial={a} busy={busy} onSave={save('actions')} onCancel={() => setEditing(null)} /> : <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0 text-sm text-slate-700"><p className="font-semibold text-slate-900">{a.action}</p><p>{unitName(a.unitId)}．{targetName(bank, a.target)}</p><p>{a.ownerRole}．{a.dueDate} 前．{ACTION_STATUS[a.status]}</p><p className="font-semibold text-slate-800">{a.outcome.result ? `複測：${OUTCOME[a.outcome.result]}（${signed(a.outcome.delta)}）` : `複測：${OUTCOME_REASON[a.outcome.reason] ?? OUTCOME_REASON.HIDDEN}`}</p></div>{buttons('action', 'actions', a, a.action)}</div>}</li>)}</ul>
        {is('action', null) ? <ActionForm word={word} units={units} bank={bank} busy={busy} onSave={save('actions')} onCancel={() => setEditing(null)} /> : <button type="button" className="btn-secondary mt-3" onClick={() => setEditing({ kind: 'action', row: null })}>新增行動</button>}
      </section>
      <section aria-label="列印" className="card">
        <h3 className="text-lg font-bold text-slate-900">{word}行動報告</h3>
        <div className="mt-3 flex flex-wrap items-end gap-3"><label className={label}>{word}<select className="input mt-1" value={printUnit} onChange={(e) => setPrintUnit(e.target.value)}>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label><button type="button" className="btn-primary" disabled={s.status !== 'closed' || s.resultsPurged} onClick={() => setPrinting(true)}>開啟一頁報告</button></div>
        {s.status !== 'closed' && <p className="mt-2 text-sm text-slate-600">截止後才能列印。</p>}
      </section>
      {printing && <UnitActionPrintable data={data} unitId={printUnit} unitName={unitName(printUnit)} onClose={() => setPrinting(false)} />}
    </div>);
}
