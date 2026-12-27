import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useConfirm } from '../components/useConfirm';

/** 主管自評的情境判讀設定（只有管理員）：輸入答案與理由、開放或鎖住。答案只存在資料庫，不在程式碼。 */
export default function WpvLeaderSettings() {
  const confirm = useConfirm(); const [data, setData] = useState(null); const [key, setKey] = useState({}); const [note, setNote] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const load = (d) => { setData(d); setKey(d.key); };
  useEffect(() => { let alive = true; api.leaderSettings().then((d) => alive && load(d)).catch((e) => alive && setError(e.message)); return () => { alive = false; }; }, []);
  const save = async (body, msg) => { setBusy(true); setNote(''); setError(''); try { load(await api.leaderSaveSettings(body)); setNote(msg); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  const set = (id, patch) => setKey((k) => ({ ...k, [id]: { answer: '', reason: '', ...k[id], ...patch } }));
  const full = data?.items.every((x) => data.key[x.id]?.answer && data.key[x.id]?.reason?.trim()); const dirty = JSON.stringify(key) !== JSON.stringify(data?.key);
  const toggle = async () => {
    if (!data.scenarioConfirmed && !(await confirm('開放後，做過主管自評的人就會看到 6 題情境，送出後看到正解與理由。確定答案都核對過了嗎？'))) return;
    await save({ scenarioConfirmed: !data.scenarioConfirmed }, data.scenarioConfirmed ? '已鎖住，畫面、報告與匯出都不再出現情境判讀。' : '已開放。');
  };
  return (
    <section aria-label="情境判讀設定" className="panel-secondary rounded-xl p-4">
      <h3 className="font-semibold text-slate-800">霸凌防治主管自評：情境判讀{data && `（${data.scenarioConfirmed ? '開放中' : '鎖住'}）`}</h3>
      <p className="mt-1 text-sm text-slate-600">6 題的答案與理由都填齊並儲存後，才能開放。答案只存在資料庫，稽核紀錄也不會記下內容。</p>
      {data && <details className="mt-3"><summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-slate-700">輸入或修改答案</summary>
        <ol className="space-y-4">{data.items.map((x) => <li key={x.id} className="border-t border-slate-200 pt-3"><p className="text-sm text-slate-900">{x.id}. {x.text}</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-[14rem_1fr]"><label className="text-sm text-slate-700">{x.id} 答案<select className="input mt-1" value={key[x.id]?.answer ?? ''} onChange={(e) => set(x.id, { answer: e.target.value })}><option value="">還沒填</option>{data.choices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
            <label className="text-sm text-slate-700">{x.id} 理由<textarea className="input mt-1" rows={2} maxLength={500} value={key[x.id]?.reason ?? ''} onChange={(e) => set(x.id, { reason: e.target.value })} /></label></div></li>)}</ol></details>}
      {data && <div className="mt-3 flex flex-wrap gap-2"><button type="button" className="btn-secondary" disabled={busy || !dirty} onClick={() => save({ key }, '答案已儲存。')}>儲存答案</button><button type="button" className="btn-secondary" disabled={busy || dirty || (!data.scenarioConfirmed && !full)} onClick={toggle}>{data.scenarioConfirmed ? '鎖住情境判讀' : '開放情境判讀'}</button></div>}
      {note && <p role="status" className="mt-2 text-sm font-semibold text-slate-800">{note}</p>}{error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
    </section>);
}
