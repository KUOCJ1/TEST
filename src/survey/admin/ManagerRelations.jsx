import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useFeatures } from '../hooks/useFeatures';

/** 管理後台：全部班級的主管關係，可以改派。看不到學員分享了什麼。 */
export default function ManagerRelations() {
  const { manager: on } = useFeatures();
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    Promise.resolve(api.adminManagers()).then((r) => alive && setRows(r)).catch((e) => alive && setError(e.message || '讀取失敗'));
    return () => { alive = false; };
  }, [on]);
  if (!on) return null;
  const save = async () => {
    setBusy(true); setError('');
    try { await api.reassignManager(edit.groupId, edit.id, { managerName: edit.managerName, managerEmail: edit.managerEmail }); setRows(await api.adminManagers()); setEdit(null); }
    catch (e) { setError(e.message || '改派失敗'); } finally { setBusy(false); }
  };
  const key = q.trim().toLowerCase();
  const shown = (rows ?? []).filter((r) => !key || [r.groupName, r.learnerName, r.learnerEmail, r.managerName, r.managerEmail].some((v) => v.toLowerCase().includes(key)));
  return (
    <section aria-label="主管關係" className="card mt-6">
      <h3 className="text-base font-bold text-slate-700">主管關係</h3>
      <p className="mt-0.5 text-sm text-slate-500">目前生效與等待接受的指派（不含已封存的班）。改派後原主管立即看不到，學員要重新決定是否分享。</p>
      {rows?.length > 0 && <input className="input mt-3 w-full sm:max-w-sm" type="search" aria-label="搜尋主管關係" placeholder="搜尋班級、學員或主管" value={q} onChange={(e) => setQ(e.target.value)} />}
      {rows && !shown.length && <p className="mt-3 text-sm text-slate-500">{rows.length ? '沒有符合的結果。' : '還沒有指派任何主管。教練可以在班級的「成員與設定」指派。'}</p>}
      <ul className="mt-3 space-y-2">
        {shown.map((r) => (
          <li key={r.id} className="rounded-lg bg-white p-3 text-sm ring-1 ring-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-words text-slate-700"><strong>{r.learnerName}</strong> 的主管：{r.managerName}<span className="block break-all text-xs text-slate-500">{r.groupName}．{r.managerEmail}．{r.status === 'active' ? '已生效' : '等主管接受邀請'}</span></span>
              <button type="button" className="btn-secondary btn-sm" aria-label={`改派 ${r.learnerName} 的主管`} onClick={() => setEdit({ id: r.id, groupId: r.groupId, managerName: '', managerEmail: '' })}>改派</button>
            </div>
            {edit?.id === r.id && (
              <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <input className="input" aria-label="新主管姓名" placeholder="新主管姓名" value={edit.managerName} onChange={(e) => setEdit({ ...edit, managerName: e.target.value })} />
                <input className="input" type="email" aria-label="新主管 Email" placeholder="新主管 Email" value={edit.managerEmail} onChange={(e) => setEdit({ ...edit, managerEmail: e.target.value })} />
                <span className="flex gap-2"><button type="button" className="btn-primary btn-sm" disabled={busy || !edit.managerName.trim() || !edit.managerEmail.trim()} onClick={save}>確認改派</button><button type="button" className="btn-secondary btn-sm" onClick={() => setEdit(null)}>取消</button></span>
              </div>
            )}
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
    </section>
  );
}
