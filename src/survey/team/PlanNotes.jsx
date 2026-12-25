import { useState } from 'react';
import { formatDate } from '../utils/format';

/** 追蹤紀錄：員工與主管都看得到、都能寫，沒有私人筆記。 */
export default function PlanNotes({ notes, onAdd, hint }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const add = async () => {
    setBusy(true); setError('');
    try { await onAdd(text.trim()); setText(''); } catch (e) { setError(e.message || '儲存失敗，請再試一次'); } finally { setBusy(false); }
  };
  return (
    <section aria-label="追蹤紀錄" className="card">
      <h3 className="text-base font-bold text-slate-700">追蹤紀錄</h3>
      <p className="mt-0.5 text-sm text-slate-500">{hint}</p>
      {onAdd && (
        <div className="mt-3">
          <p className="mb-2 text-sm text-slate-600">換主管後，新主管看得到這些紀錄。</p>
          <textarea aria-label="寫一則追蹤紀錄" rows={3} maxLength={1000} className="input w-full" value={text} onChange={(e) => setText(e.target.value)} />
          <button type="button" className="btn-primary btn-sm mt-2" disabled={busy || !text.trim()} aria-busy={busy} onClick={add}>{busy ? '儲存中…' : '新增紀錄'}</button>
          {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
        </div>
      )}
      {notes.length === 0 ? <p className="mt-3 text-sm text-slate-500">還沒有紀錄。</p> : (
        <ul className="mt-4 space-y-3">
          {[...notes].reverse().map((n) => (
            <li key={n.id} className="rounded-lg bg-white p-3 text-sm ring-1 ring-slate-200">
              <p className="text-xs text-slate-500">{n.authorName}（{n.by === 'manager' ? '主管' : '員工'}）．{formatDate(n.at)}</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-slate-700">{n.text}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
