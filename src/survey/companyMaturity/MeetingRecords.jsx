import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { formatDay, toDateInputValue } from '../utils/format';
import { useConfirm } from '../components/useConfirm';
import MeetingNotesFields from '../components/MeetingNotesFields';

// 企業面談紀錄（C3-3）：顧問面談後留下的紀錄，掛在這份企業作答底下。只有管理員看得到（伺服器也擋）；
// 受測者看不到、不在「下載我的資料」裡、不給 AI 小幫手，跟著作答一起保存與刪除。
// 兩個區塊都是 print:hidden：面談預備單可能列印帶去現場或給別人看，面談紀錄不該跟著印出去。

const atNoon = (dateStr) => new Date(`${dateStr}T12:00:00`).toISOString();

/** 預備單上方：上一次面談留下的「下次焦點」（最近一筆有填的）。 */
export function NextFocusBanner({ meetings }) {
  const last = (meetings ?? []).find((m) => m.nextFocus); // meetings 已依面談日期由新到舊
  if (!last) return null;
  return (
    <section aria-label="上次的下次焦點" className="rounded-xl border border-brass-200 bg-brass-50 px-4 py-3 print:hidden">
      <p className="text-xs font-semibold text-brass-700">上次面談（{formatDay(last.meetingDate)}）留下的下次焦點</p>
      <p className="mt-0.5 whitespace-pre-wrap font-semibold text-slate-800">{last.nextFocus}</p>
    </section>
  );
}

function MeetingForm({ initial, submitLabel, onSubmit, onCancel, idPrefix }) {
  const [date, setDate] = useState(initial.date);
  const [notes, setNotes] = useState(initial.notes);
  const [next, setNext] = useState(initial.nextFocus);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const empty = !notes.trim() && !next.trim();
  const submit = async () => {
    setBusy(true); setError('');
    try { await onSubmit({ meetingDate: atNoon(date), notes, nextFocus: next }); } catch (e) { setError(e.message || '儲存失敗'); } finally { setBusy(false); }
  };
  return (
    <div className="rounded-xl border border-brass-200 bg-brass-50 px-4 py-3">
      <div className="max-w-[11rem]">
        <label htmlFor={`${idPrefix}-date`} className="text-sm font-medium text-slate-700">面談日期</label>
        <input id={`${idPrefix}-date`} type="date" className="input mt-1" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <MeetingNotesFields
        idPrefix={idPrefix}
        notes={notes} nextFocus={next} onNotes={setNotes} onNextFocus={setNext}
        notesLabel="面談筆記"
        notesPlaceholder="面談中聽到的、老闆真正在意的事、承諾要做的事。只有管理員看得到，受測者看不到。"
        nextFocusPlaceholder="例如：下次先談資料盤點與誰負責"
        nextFocusHint="下次打開這家公司的預備單時，會顯示在最上面。"
      />
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn-primary" aria-busy={busy} disabled={busy || empty || !date} onClick={submit}>{busy ? '儲存中…' : submitLabel}</button>
        <button type="button" className="btn-ghost" onClick={onCancel}>取消</button>
      </div>
    </div>
  );
}

export default function MeetingRecords({ responseId, meetings, onChange, showToast }) {
  const confirm = useConfirm();
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState(null);

  const create = async (body) => {
    const saved = await api.adminCreateCompanyMeeting(responseId, body);
    onChange([saved, ...meetings].sort((a, b) => b.meetingDate.localeCompare(a.meetingDate) || b.createdAt.localeCompare(a.createdAt)));
    setCreating(false);
    showToast?.('已新增面談紀錄');
  };
  const update = (id) => async (body) => {
    const saved = await api.adminUpdateCompanyMeeting(id, body);
    onChange(meetings.map((m) => (m.id === id ? saved : m)).sort((a, b) => b.meetingDate.localeCompare(a.meetingDate) || b.createdAt.localeCompare(a.createdAt)));
    setEditingId(null);
    showToast?.('已更新面談紀錄');
  };
  const remove = async (m) => {
    if (!(await confirm({ title: '刪除這筆面談紀錄？', message: `${formatDay(m.meetingDate)} 的面談紀錄刪除後無法復原。`, confirmLabel: '刪除', danger: true }))) return;
    try {
      await api.adminDeleteCompanyMeeting(m.id);
      onChange(meetings.filter((x) => x.id !== m.id));
      showToast?.('已刪除面談紀錄');
    } catch (e) { showToast?.(e.message || '刪除失敗，請稍後再試', 'error'); }
  };

  return (
    <section aria-label="面談紀錄" className="surface p-4 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-slate-900">面談紀錄（{meetings.length}）</h3>
          <p className="mt-0.5 text-xs text-slate-500">只有管理員看得到；受測者看不到，也不在「下載我的資料」裡；跟著這份作答一起保存與刪除。列印預備單時不會印出。</p>
        </div>
        {!creating && <button type="button" className="btn-primary btn-sm" onClick={() => { setCreating(true); setEditingId(null); }}>新增面談紀錄</button>}
      </div>
      {creating && (
        <div className="mt-3" aria-label="新增面談紀錄">
          <MeetingForm idPrefix={`meeting-new-${responseId}`} initial={{ date: toDateInputValue(new Date()), notes: '', nextFocus: '' }} submitLabel="儲存紀錄" onSubmit={create} onCancel={() => setCreating(false)} />
        </div>
      )}
      {meetings.length === 0 && !creating ? (
        <p className="mt-3 rounded-lg bg-slate-50 px-3 py-4 text-center text-sm text-slate-500">還沒有面談紀錄。面談結束後在這裡留下重點與下次焦點。</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {meetings.map((m) => (
            <li key={m.id} className="rounded-xl bg-white px-4 py-3 ring-1 ring-paper-300">
              {editingId === m.id ? (
                <MeetingForm idPrefix={`meeting-${m.id}`} initial={{ date: toDateInputValue(m.meetingDate), notes: m.notes, nextFocus: m.nextFocus }} submitLabel="儲存變更" onSubmit={update(m.id)} onCancel={() => setEditingId(null)} />
              ) : (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-semibold text-brass-700">{formatDay(m.meetingDate)} 面談</p>
                    <div className="flex items-center gap-1">
                      <button type="button" aria-label={`編輯 ${formatDay(m.meetingDate)} 的面談紀錄`} className="btn-icon" onClick={() => { setEditingId(m.id); setCreating(false); }}><Pencil className="h-4 w-4" /></button>
                      <button type="button" aria-label={`刪除 ${formatDay(m.meetingDate)} 的面談紀錄`} className="btn-icon" onClick={() => remove(m)}><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>
                  {m.notes && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{m.notes}</p>}
                  {m.nextFocus && <p className="mt-2 text-sm text-slate-700"><span className="font-semibold">下次焦點：</span>{m.nextFocus}</p>}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
