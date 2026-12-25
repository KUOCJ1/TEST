import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';

const FIELDS = {
  wpv: [['redBelow', '低於幾分是紅燈', 0.1, 1], ['greenFrom', '幾分以上是綠燈', 0.1, 1], ['priorityRate', '「需優先處理」：X1–X4 每月以上的比例（%）', 1, 100], ['watchRate', '「需要留意」：有過任一種經歷的比例（%）', 1, 100]],
  psysafe: [['midFrom', '幾分以上是「部分建立」', 0.1, 1], ['highFrom', '幾分以上是「穩固」', 0.1, 1], ['gapFlag', '主管和團隊差幾分標「看法落差」', 0.1, 1]],
};

/** 健檢、心理安全感盤點的切點設定（只有管理員）。改了會套用到所有場次的報告。 */
export default function WpvSettings({ type = 'wpv' }) {
  const fields = FIELDS[type];
  const [saved, setSaved] = useState(null); const [f, setF] = useState({}); const [note, setNote] = useState(''); const [error, setError] = useState('');
  const load = useCallback((s) => { setSaved(s); setF({ ...Object.fromEntries(fields.map(([k, , , x]) => [k, String(Math.round(s[k] * x * 100) / 100)])), provisional: s.provisional }); }, [fields]);
  useEffect(() => { let alive = true; api.engagementSettings(type).then((s) => alive && load(s)).catch((e) => alive && setError(e.message)); return () => { alive = false; }; }, [type, load]);
  const save = async (e) => {
    e.preventDefault(); setNote(''); setError('');
    try { load(await api.engagementSaveSettings({ provisional: f.provisional, ...Object.fromEntries(fields.map(([k, , , x]) => [k, Number(f[k]) / x])) }, type)); setNote('已儲存，所有場次的報告都會用新的切點。'); } catch (err) { setError(err.message); }
  };
  return (
    <section aria-label="切點設定" className="card mt-6">
      <h3 className="text-lg font-bold text-slate-900">切點設定{saved?.provisional && '（暫定）'}</h3>
      <p className="mt-1 text-sm text-slate-600">目前是參考值，累積足夠場次後再校準。</p>
      {saved && <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={save}>
        {fields.map(([k, name, step]) => <label key={k} className="block text-sm font-medium text-slate-700">{name}<input type="number" inputMode="decimal" step={step} required className="input mt-1" value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))} /></label>)}
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-slate-800 sm:col-span-2"><input type="checkbox" checked={f.provisional} onChange={(e) => setF((x) => ({ ...x, provisional: e.target.checked }))} />在報告標「暫定」</label>
        <div className="sm:col-span-2"><button type="submit" className="btn-secondary">儲存切點</button></div>
      </form>}
      {note && <p role="status" className="mt-2 text-sm font-semibold text-slate-800">{note}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
    </section>);
}
