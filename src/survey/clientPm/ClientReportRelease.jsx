import { lazy, Suspense, useEffect, useState } from 'react';
import { api } from '../api/client';
import { useConfirm } from '../components/useConfirm';
import { formatDay } from '../utils/format';

const ClientReport = lazy(() => import('./ClientReport'));

/** 專案頁：預覽並發布給窗口的班級彙總報告。內容由伺服器算好、發布後固定。 */
export default function ClientReportRelease({ groups, showToast }) {
  if (!groups.length) return null;
  return (
    <section aria-label="給窗口的班級報告" className="mt-4">
      <h5 className="text-sm font-semibold text-slate-700">給窗口的班級報告</h5>
      <p className="mt-0.5 text-sm leading-relaxed text-slate-500">只有全班彙總，沒有姓名與個人分數。發布後內容固定；結案封存後窗口就看不到，請先請窗口下載。</p>
      <ul className="mt-2 space-y-2">{groups.map((g) => <Row key={g.id} group={g} showToast={showToast} />)}</ul>
    </section>
  );
}

function Row({ group, showToast }) {
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    Promise.resolve(api.groupClientReport(group.id)).then((d) => alive && setData(d)).catch((e) => alive && setError(e.message || '讀取失敗'));
    return () => { alive = false; };
  }, [group.id]);
  const run = async (fn, done) => { setBusy(true); setError(''); try { await fn(); setData(await api.groupClientReport(group.id)); showToast(done, 'success'); } catch (e) { setError(e.message || '操作失敗'); } finally { setBusy(false); } };
  const release = async () => {
    if (await confirm({ title: `發布「${group.name}」的彙總報告？`, message: `${data.viewers.join('、')}會看得到這份報告並能下載。封面會印出您寫的班級評語，請確認裡面沒有提到個人。`, confirmLabel: '發布' })) run(() => api.releaseClientReport(group.id), '已發布給窗口');
  };
  const withdraw = async () => {
    if (await confirm({ title: '撤回這份報告？', message: '窗口會立即看不到。已經下載的檔案收不回來。', confirmLabel: '撤回', danger: true })) run(() => api.withdrawClientReport(group.id), '已撤回');
  };
  return (
    <li className="rounded-lg bg-white p-3 text-sm ring-1 ring-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 text-slate-700"><strong>{group.name}</strong>{data && <span className="block text-slate-500">{data.releasedAt ? `${formatDay(data.releasedAt)} 已發布` : '尚未發布'}</span>}</span>
        {data && (
          <span className="flex flex-wrap gap-2">
            {data.preview && <button type="button" className="btn-secondary btn-sm" aria-label={`預覽 ${group.name} 的報告`} onClick={() => setOpen(true)}>預覽</button>}
            {data.preview && <button type="button" className="btn-secondary btn-sm" disabled={busy} aria-label={`發布 ${group.name} 的報告`} onClick={release}>{data.releasedAt ? '重新發布' : '發布'}</button>}
            {data.releasedAt && <button type="button" className="btn-secondary btn-sm" disabled={busy} aria-label={`撤回 ${group.name} 的報告`} onClick={withdraw}>撤回</button>}
          </span>
        )}
      </div>
      {data?.blocked && <p className="mt-1 text-slate-600">{data.blocked}</p>}
      {error && <p role="alert" className="mt-1 text-red-600">{error}</p>}
      {open && <Suspense fallback={null}><ClientReport data={data.preview} onClose={() => setOpen(false)} /></Suspense>}
    </li>
  );
}
