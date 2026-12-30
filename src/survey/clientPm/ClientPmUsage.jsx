import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useFeatures } from '../hooks/useFeatures';
import { formatDay } from '../utils/format';

/** 管理後台：每位客戶窗口最近 30 天的使用次數，用來判斷要不要做後續功能。 */
export default function ClientPmUsage() {
  const { clientPm: on } = useFeatures();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    Promise.resolve(api.clientPmUsage()).then((r) => alive && setRows(r)).catch((e) => alive && setError(e.message || '讀取失敗'));
    return () => { alive = false; };
  }, [on]);
  if (!on) return null;
  return (
    <section aria-label="客戶窗口使用情況" className="card mt-6">
      <h3 className="text-base font-bold text-slate-700">客戶窗口使用情況（最近 30 天）</h3>
      <p className="mt-0.5 text-sm text-slate-500">邀請與開放班級在「教練 → 專案」。</p>
      {rows && !rows.length && <p className="mt-3 text-sm text-slate-500">目前沒有生效中的窗口。</p>}
      <ul className="mt-3 space-y-2">
        {(rows ?? []).map((r) => (
          <li key={r.email} className="rounded-lg bg-white p-3 text-sm text-slate-700 ring-1 ring-slate-200">
            <strong>{r.name}</strong><span className="block break-all text-slate-500">{r.email}．{r.projects.join('、')}</span>
            看進度 {r.views} 次{r.lastViewAt && `（最近 ${formatDay(r.lastViewAt)}）`}．催辦 {r.reminds} 次，共 {r.reminded} 人次
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
    </section>
  );
}
