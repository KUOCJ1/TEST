import { useId, useState } from 'react';
import { formatDate } from '../utils/format';
import { removedGoalNotes } from './planText';

function CommentList({ notes, currentGoal = null }) {
  return (
    <ul className="mt-2 space-y-2">
      {notes.map((n) => (
        <li key={n.id} className="border-l-2 border-slate-300 pl-3 text-sm">
          <p className="text-xs text-slate-500">{n.authorName}（{n.by === 'manager' ? '主管' : '員工'}）．{formatDate(n.at)}</p>
          <p className="mt-0.5 whitespace-pre-wrap break-words text-slate-700">{n.text}</p>
          {n.goal !== currentGoal && <p className="mt-0.5 break-words text-xs text-slate-500">寫這則時的目標：{n.goal}</p>}
        </li>
      ))}
    </ul>
  );
}

/** 單一目標下面的評語。onAdd 有值才能寫；學員要主管先寫了評語才會出現「回覆」。 */
export default function GoalComments({ item, index, notes, manager = false, onAdd = null }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = useId();
  const mine = notes.filter((n) => n.itemId === item.id);
  const canWrite = Boolean(onAdd) && (manager || mine.length > 0);
  if (!mine.length && !canWrite) return null;
  const verb = manager ? '寫評語' : '回覆';
  const send = async () => {
    setBusy(true); setError('');
    try { await onAdd(item.id, text.trim()); setText(''); setOpen(false); } catch (e) { setError(e.message || '儲存失敗，請再試一次'); } finally { setBusy(false); }
  };
  return (
    <section aria-label={`第 ${index + 1} 項的評語`} className="mt-3 border-t border-slate-100 pt-3">
      {mine.length > 0 && <><p className="text-sm font-medium text-slate-700">評語</p><CommentList notes={mine} currentGoal={item.goal} /></>}
      {canWrite && !open && <button type="button" className="btn-secondary btn-sm mt-2" onClick={() => setOpen(true)} aria-label={`第 ${index + 1} 項${verb}`}>{verb}</button>}
      {canWrite && open && (
        <div className="mt-2">
          <label htmlFor={field} className="block text-sm font-medium text-slate-700">{manager ? '給這個目標的評語' : '回覆主管'}</label>
          <p className="text-xs text-slate-500">{manager ? '成員看得到、也能回覆。換主管後，新主管看得到這些內容。' : '主管看得到。換主管後，新主管看得到這些內容。'}</p>
          <textarea id={field} rows={3} maxLength={1000} className="input mt-1 w-full" value={text} onChange={(e) => setText(e.target.value)} />
          {error && <p role="alert" className="mt-1 text-sm text-red-600">{error}</p>}
          <div className="mt-2 flex flex-wrap gap-3">
            <button type="button" className="btn-primary btn-sm" disabled={busy || !text.trim()} aria-busy={busy} onClick={send}>{busy ? '送出中…' : '送出'}</button>
            <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => { setOpen(false); setText(''); setError(''); }}>取消</button>
          </div>
        </div>
      )}
    </section>
  );
}

/** 目標已經從計畫移除，評語仍保留，只能查看。 */
export function RemovedGoalComments({ content, notes }) {
  const left = removedGoalNotes(content, notes);
  if (!left.length) return null;
  return (
    <details className="mt-4 text-sm text-slate-600">
      <summary className="cursor-pointer font-semibold">已移除目標的評語（{left.length}）</summary>
      <CommentList notes={left} />
    </details>
  );
}
