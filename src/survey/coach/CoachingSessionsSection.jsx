import { useEffect, useState } from 'react';
import { noGuard } from '../hooks/useUnsavedGuard';
import { carryOverFocus } from '../utils/sessionCarryOver';
import { CalendarPlus, MessageSquareReply, Pencil, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { formatDate, formatDay, toDateInputValue } from '../utils/format';
import { useConfirm } from '../components/useConfirm';

// 教練會談與會後反思（Sprint 40）：建立一對一／團隊會談 → 學員各自收到「會後反思」待填（四題、預設 3 天內）
// → 這裡看繳交狀況與全文、回一句話。反思全文只有這場會談的教練看得到；班級報告只放彙總。
const STATUS = { submitted: ['已繳交', 'bg-emerald-50 text-emerald-700'], pending: ['未繳', 'bg-slate-100 text-slate-600'], overdue: ['逾期未繳', 'bg-amber-50 text-amber-800'] };
const today = () => toDateInputValue(new Date());

function NewSessionForm({ group, members, prefill, sessions = [], onCreated, onCancel, showToast }) {
  const [type, setType] = useState(prefill?.userId ? 'one-on-one' : 'team');
  const [title, setTitle] = useState(prefill?.title ?? '');
  const [date, setDate] = useState(today());
  const [focus, setFocus] = useState('');
  const [focusTouched, setFocusTouched] = useState(false);
  const [ids, setIds] = useState(prefill?.userId ? [prefill.userId] : members.map((m) => m.id));
  // 教練還沒自己動過「本次焦點」之前，依目前選的類型與學員，帶入上一場的「下次焦點」（C3-2）。
  // 明確帶進來的焦點（從成員抽屜安排會談）優先；教練一動手就以教練輸入為準。
  const carry = carryOverFocus(sessions, type, ids);
  const focusValue = focusTouched ? focus : (prefill?.focus ?? carry?.text ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toggle = (id) => setIds((cur) => (type === 'one-on-one' ? [id] : cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const setKind = (k) => { setType(k); if (k === 'one-on-one') setIds((cur) => cur.slice(0, 1)); };

  const submit = async () => {
    setBusy(true); setError('');
    try {
      const s = await api.createSession(group.id, { type, title, focus: focusValue, sessionDate: new Date(`${date}T12:00:00`).toISOString(), participantIds: ids });
      showToast?.(`已建立會談，${s.participants.length} 位學員會收到會後反思`);
      onCreated(s);
    } catch (e) { setError(e.message || '建立失敗'); } finally { setBusy(false); }
  };

  return (
    <section aria-label="建立會談" className="mb-5 rounded-xl border border-brass-200 bg-brass-50 px-4 py-4">
      <h4 className="font-bold text-ink-700">建立會談</h4>
      <fieldset className="mt-3">
        <legend className="text-sm font-medium text-slate-700">類型</legend>
        <div className="mt-1 flex gap-4 text-sm">
          {[['one-on-one', '一對一教練'], ['team', '團隊教練']].map(([k, l]) => (
            <label key={k} className="flex items-center gap-1.5"><input type="radio" name="session-type" checked={type === k} onChange={() => setKind(k)} />{l}</label>
          ))}
        </div>
      </fieldset>
      <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_11rem]">
        <label className="text-sm font-medium text-slate-700">主題
          <input className="input mt-1" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="例如：授權與交辦（第一次）" />
        </label>
        <label className="text-sm font-medium text-slate-700">會談日期
          <input type="date" className="input mt-1" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      <label className="mt-3 block text-sm font-medium text-slate-700">本次焦點（學員填反思時看得到，選填）
        <textarea className="input mt-1" rows={2} maxLength={500} value={focusValue} onChange={(e) => { setFocus(e.target.value); setFocusTouched(true); }} placeholder="例如：延續報告裡「人才發展」偏低的部分，練習一對一回饋" />
      </label>
      {!focusTouched && !prefill?.focus && carry && (
        <p role="note" className="mt-1 text-xs text-brass-700">已帶入上一場（{formatDay(carry.from.sessionDate)}「{carry.from.title}」）的「下次焦點」。這一欄學員填反思時看得到，儲存前請確認；不想帶入，直接修改或清空即可。</p>
      )}
      <fieldset className="mt-3">
        <legend className="text-sm font-medium text-slate-700">參與學員（{ids.length}）</legend>
        <div className="mt-1 flex max-h-48 flex-wrap gap-2 overflow-y-auto">
          {members.map((m) => (
            <label key={m.id} className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${ids.includes(m.id) ? 'border-ink-700/40 bg-white' : 'border-slate-200 bg-white/60 text-slate-500'}`}>
              <input type={type === 'one-on-one' ? 'radio' : 'checkbox'} name="session-member" checked={ids.includes(m.id)} onChange={() => toggle(m.id)} />{m.name}
            </label>
          ))}
        </div>
      </fieldset>
      <p className="mt-3 text-sm text-slate-500">建立後，參與的學員會在「我的學習」看到「會後反思」待填（四題：收穫、行動、需要的支持、對這次會談的回饋），期限是會談後 3 天，第 2 天還沒交會收到一封提醒信。反思全文只有你看得到。</p>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn-primary" disabled={busy || !title.trim() || ids.length === 0} onClick={submit}>{busy ? '建立中…' : '建立會談'}</button>
        <button type="button" className="btn-ghost" onClick={onCancel}>取消</button>
      </div>
    </section>
  );
}

// 教練筆記與下次焦點（C3-2）：只有這場會談的教練與管理員看得到，學員看不到、也不在「下載我的資料」裡、班級報告不含。
// 「下次焦點」會在建立下一場會談時問是否帶入「本次焦點」（那一欄學員看得到，所以帶入前教練可以修改）。
export function NotesPanel({ session, onSaved, showToast, guard = noGuard }) {
  const [notes, setNotes] = useState(session.coachNotes ?? '');
  const [next, setNext] = useState(session.nextFocus ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dirty = notes.trim() !== (session.coachNotes ?? '') || next.trim() !== (session.nextFocus ?? '');
  const { setDirty } = guard;
  useEffect(() => {
    setDirty(`session-notes-${session.id}`, dirty);
    return () => setDirty(`session-notes-${session.id}`, false);
  }, [dirty, session.id, setDirty]);

  const save = async () => {
    setBusy(true); setError('');
    try {
      const saved = await api.updateSession(session.id, { coachNotes: notes, nextFocus: next });
      onSaved(saved);
      showToast?.('已儲存教練筆記');
    } catch (e) { setError(e.message || '儲存失敗'); } finally { setBusy(false); }
  };

  const id = `notes-${session.id}`;
  const has = Boolean(session.coachNotes || session.nextFocus);
  return (
    <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2" open={has}>
      <summary className="cursor-pointer text-sm font-semibold text-ink-700">
        教練筆記與下次焦點{has ? '（已有紀錄）' : ''}
        <span className="mt-1 inline-block whitespace-nowrap rounded-full bg-white px-2 py-0.5 text-xs font-normal text-slate-500 ring-1 ring-slate-200 sm:ml-2 sm:mt-0">只有你與管理員看得到</span>
      </summary>
      <div className="mt-2">
        <label htmlFor={`${id}-body`} className="text-sm font-medium text-slate-700">教練筆記</label>
        <textarea id={`${id}-body`} className="input mt-1" rows={4} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="這次觀察到的、學員的變化、下次要留意的事。學員看不到，也不會出現在班級報告。" />
        <p className="mt-0.5 text-right text-xs text-slate-400">{notes.length}／4000</p>
      </div>
      <div className="mt-1">
        <label htmlFor={`${id}-next`} className="text-sm font-medium text-slate-700">下次焦點</label>
        <input id={`${id}-next`} className="input mt-1" maxLength={500} value={next} onChange={(e) => setNext(e.target.value)} placeholder="例如：練習在會議上先聽完再回應" />
        <p className="mt-0.5 text-xs text-slate-500">建立下一場會談時，會自動帶入「本次焦點」（學員看得到那一欄，帶入後你還可以修改）。</p>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-secondary btn-sm" disabled={busy || !dirty} onClick={save}>{busy ? '儲存中…' : '儲存筆記'}</button>
        {dirty && <span className="text-xs text-amber-700">有尚未儲存的變更</span>}
      </div>
    </details>
  );
}

// 編輯會談（C3-1）：主題、焦點、期限隨時可改；日期與參與者在「還沒有任何學員繳反思」之前可改，之後鎖定。
// 只把「有改的欄位」送出去：沒碰的期限不會被改成別的時間，日期沒變也不會觸發重算期限或重設提醒。
export function EditSessionForm({ session, members, onSaved, onCancel, showToast }) {
  const initial = {
    title: session.title,
    focus: session.focus ?? '',
    date: toDateInputValue(session.sessionDate),
    due: toDateInputValue(session.dueAt),
    ids: session.participants.map((p) => p.userId),
  };
  const [title, setTitle] = useState(initial.title);
  const [focus, setFocus] = useState(initial.focus);
  const [date, setDate] = useState(initial.date);
  const [due, setDue] = useState(initial.due);
  const [ids, setIds] = useState(initial.ids);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = Boolean(session.locked);
  const one = session.type === 'one-on-one';
  // 選項＝班上現有成員＋已經在這場會談裡的人（已被排除的成員仍在名單上時，存檔不能悄悄把他拿掉）。
  const options = [...members.map((m) => ({ id: m.id, name: m.name })), ...session.participants.filter((p) => !members.some((m) => m.id === p.userId)).map((p) => ({ id: p.userId, name: `${p.name}（已不在班上名單）` }))];
  const toggle = (id) => setIds((cur) => (one ? [id] : cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const idsChanged = ids.length !== initial.ids.length || ids.some((id) => !initial.ids.includes(id));

  const submit = async () => {
    const body = {};
    if (title.trim() !== initial.title) body.title = title;
    if (focus.trim() !== initial.focus) body.focus = focus;
    if (!locked && date !== initial.date) body.sessionDate = new Date(`${date}T12:00:00`).toISOString();
    if (due !== initial.due) body.dueAt = new Date(`${due}T12:00:00`).toISOString();
    if (!locked && idsChanged) body.participantIds = ids;
    if (Object.keys(body).length === 0) { showToast?.('沒有變更'); onCancel(); return; }
    setBusy(true); setError('');
    try {
      const saved = await api.updateSession(session.id, body);
      const added = body.participantIds ? saved.participants.filter((p) => !initial.ids.includes(p.userId)).length : 0;
      showToast?.(added > 0 ? `已更新會談；新加入的 ${added} 位學員會收到會後反思通知` : '已更新會談');
      onSaved(saved);
    } catch (e) { setError(e.message || '儲存失敗'); } finally { setBusy(false); }
  };

  const id = `edit-${session.id}`;
  return (
    <section aria-label={`編輯會談「${session.title}」`} className="rounded-xl border border-brass-200 bg-brass-50 px-4 py-4">
      <h4 className="font-bold text-ink-700">編輯會談</h4>
      {locked && (
        <p role="note" className="mt-2 rounded-lg bg-white px-3 py-2 text-sm text-slate-600">已經有學員繳交會後反思，<strong className="font-semibold">會談日期與參與者已鎖定</strong>；主題、焦點與繳交期限仍可修改。</p>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_9.5rem_9.5rem]">
        <div>
          <label htmlFor={`${id}-title`} className="text-sm font-medium text-slate-700">主題</label>
          <input id={`${id}-title`} className="input mt-1" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label htmlFor={`${id}-date`} className="text-sm font-medium text-slate-700">會談日期</label>
          <input id={`${id}-date`} type="date" className="input mt-1 disabled:cursor-not-allowed disabled:opacity-60" value={date} disabled={locked} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <label htmlFor={`${id}-due`} className="text-sm font-medium text-slate-700">繳交期限</label>
          <input id={`${id}-due`} type="date" className="input mt-1" value={due} onChange={(e) => setDue(e.target.value)} />
        </div>
      </div>
      {!locked && date !== initial.date && due === initial.due && (
        <p className="mt-1 text-xs text-slate-500">改了會談日期：如果繳交期限原本是預設的（會談後 3 天），會自動跟著重算；你自己設過的期限不會動。</p>
      )}
      <div className="mt-3">
        <label htmlFor={`${id}-focus`} className="text-sm font-medium text-slate-700">本次焦點（學員填反思時看得到）</label>
        <textarea id={`${id}-focus`} className="input mt-1" rows={2} maxLength={500} value={focus} onChange={(e) => setFocus(e.target.value)} />
      </div>
      <fieldset className="mt-3" disabled={locked}>
        <legend className="text-sm font-medium text-slate-700">參與學員（{ids.length}）{locked ? '・已鎖定' : ''}</legend>
        <div className="mt-1 flex max-h-48 flex-wrap gap-2 overflow-y-auto">
          {options.map((m) => (
            <label key={m.id} className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${ids.includes(m.id) ? 'border-ink-700/40 bg-white' : 'border-slate-200 bg-white/60 text-slate-500'}`}>
              <input type={one ? 'radio' : 'checkbox'} name={`${id}-member`} checked={ids.includes(m.id)} onChange={() => toggle(m.id)} />{m.name}
            </label>
          ))}
        </div>
      </fieldset>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn-primary" disabled={busy || !title.trim() || ids.length === 0} onClick={submit}>{busy ? '儲存中…' : '儲存變更'}</button>
        <button type="button" className="btn-ghost" onClick={onCancel}>取消</button>
      </div>
    </section>
  );
}

function ReplyBox({ session, participant, onSaved, showToast }) {
  const [text, setText] = useState(participant.reflection?.coachReply?.text ?? '');
  const [busy, setBusy] = useState(false);
  return (
    <div className="mt-2 flex flex-col gap-2 sm:flex-row">
      <label className="sr-only" htmlFor={`reply-${session.id}-${participant.userId}`}>回覆 {participant.name}</label>
      <input id={`reply-${session.id}-${participant.userId}`} className="input flex-1" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="回一句話（學員看得到）" />
      <button type="button" className="btn-secondary btn-sm shrink-0" disabled={busy} onClick={async () => {
        setBusy(true);
        try { onSaved(await api.replyReflection(session.id, participant.userId, text)); showToast?.(`已回覆 ${participant.name}`); }
        catch (e) { showToast?.(e.message || '回覆失敗，請稍後再試', 'error'); }
        finally { setBusy(false); }
      }}>
        <MessageSquareReply className="h-4 w-4" aria-hidden="true" /> {participant.reflection?.coachReply ? '更新回覆' : '回覆'}
      </button>
    </div>
  );
}

// 學員對這場會談的回饋是匿名彙總（A4）：不足門檻或還沒全員繳完／過期限時，不給平均。
function feedbackText(f) {
  if (!f || f.count === 0) return '';
  if (f.insufficient) return '回饋人數不足，不顯示';
  if (f.pendingClose) return `已收到 ${f.count} 份回饋，全員繳完或過期限後顯示平均`;
  return `本場回饋平均 ${f.avg}／5（${f.count} 人）`;
}

export default function CoachingSessionsSection({ group, members, prefill = null, onPrefillUsed, showToast, guard = noGuard }) {
  const [sessions, setSessions] = useState(null);
  const [creating, setCreating] = useState(Boolean(prefill));
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState(null);
  const confirm = useConfirm();
  const active = members.filter((m) => !m.excluded);

  useEffect(() => {
    let alive = true;
    api.groupSessions(group.id).then((s) => alive && setSessions(s)).catch((e) => alive && setError(e.message || '載入失敗'));
    return () => { alive = false; };
  }, [group.id]);

  const replace = (s) => setSessions((cur) => cur.map((x) => (x.id === s.id ? s : x)));

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold text-ink-700">教練會談與會後反思</h3>
          <p className="text-sm text-slate-500">一對一或團隊教練之後，讓學員留下收穫、行動與回饋；你的評語會出現在學員的反思頁，作為這次會談的起點。</p>
        </div>
        {!creating && <button type="button" className="btn-primary btn-sm" onClick={() => setCreating(true)}><CalendarPlus className="h-4 w-4" aria-hidden="true" /> 建立會談</button>}
      </div>

      {creating && (
        <NewSessionForm
          key={prefill?.userId ?? 'new'}
          group={group}
          members={active}
          prefill={prefill}
          sessions={sessions ?? []}
          showToast={showToast}
          onCancel={() => { setCreating(false); onPrefillUsed?.(); }}
          onCreated={(s) => { setSessions((cur) => [s, ...(cur ?? [])]); setCreating(false); onPrefillUsed?.(); }}
        />
      )}

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {sessions === null ? null : sessions.length === 0 ? (
        <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">還沒有會談紀錄。做完一對一或團隊教練後，在這裡建立一筆，學員就會收到會後反思。</p>
      ) : (
        <ul className="space-y-4">
          {sessions.map((s) => {
            const done = s.participants.filter((p) => p.status === 'submitted').length;
            return (
              <li key={s.id} className="rounded-xl bg-white px-4 py-4 ring-1 ring-paper-300">
                {editingId === s.id ? (
                  <EditSessionForm
                    session={s}
                    members={active}
                    showToast={showToast}
                    onCancel={() => setEditingId(null)}
                    onSaved={(saved) => { replace(saved); setEditingId(null); }}
                  />
                ) : (
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-brass-600">{s.typeLabel}・{formatDay(s.sessionDate)}・期限 {formatDay(s.dueAt)}</p>
                    <h4 className="font-bold text-slate-900">{s.title}</h4>
                    {s.focus && <p className="mt-0.5 text-sm text-slate-500">焦點：{s.focus}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-600">已繳 {done}／{s.participants.length}</span>
                    <span className="text-xs text-slate-500" data-testid="session-feedback">{feedbackText(s.feedback)}</span>
                    <button type="button" aria-label={`編輯會談「${s.title}」`} className="btn-icon" onClick={() => setEditingId(s.id)}><Pencil className="h-4 w-4" /></button>
                    {done === 0 && (
                      <button type="button" aria-label={`刪除會談「${s.title}」`} className="btn-icon" onClick={async () => {
                        if (!(await confirm({ title: '刪除這場會談？', message: '學員的會後反思待辦也會一起移除。', confirmLabel: '刪除', danger: true }))) return;
                        try {
                          await api.deleteSession(s.id);
                          setSessions((cur) => cur.filter((x) => x.id !== s.id));
                          showToast?.('已刪除會談');
                        } catch (e) { showToast?.(e.message || '刪除失敗，請稍後再試', 'error'); }
                      }}><Trash2 className="h-4 w-4" /></button>
                    )}
                  </div>
                </div>
                )}
                <ul className="mt-3 divide-y divide-slate-100">
                  {s.participants.map((p) => {
                    const [label, tone] = STATUS[p.status];
                    const r = p.reflection;
                    return (
                      <li key={p.userId} className="py-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-slate-800">{p.name}</span>
                          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>{label}{r?.late ? '（逾期繳交）' : ''}</span>
                          {r && <span className="text-xs text-slate-400">{formatDate(r.updatedAt ?? r.submittedAt)}</span>}
                        </div>
                        {r && (
                          <details className="mt-1.5">
                            <summary className="cursor-pointer text-sm font-semibold text-ink-700">看反思內容{r.rating != null ? `（對會談的回饋 ${r.rating}／5，僅管理員可見）` : ''}</summary>
                            <dl className="mt-2 space-y-2 text-sm">
                              <div><dt className="font-semibold text-slate-600">收穫／覺察</dt><dd className="whitespace-pre-wrap text-slate-800">{r.insight}</dd></div>
                              <div><dt className="font-semibold text-slate-600">要做的一個行動</dt><dd className="whitespace-pre-wrap text-slate-800">{r.action}{r.goalId ? '（已設成發展目標）' : ''}</dd></div>
                              {r.support && <div><dt className="font-semibold text-slate-600">需要的支持</dt><dd className="whitespace-pre-wrap text-slate-800">{r.support}</dd></div>}
                              {r.rating != null && <div><dt className="font-semibold text-slate-600">對這次會談（僅管理員可見）</dt><dd className="text-slate-800">{r.rating}／5{r.ratingNote ? `：${r.ratingNote}` : ''}</dd></div>}
                            </dl>
                            <ReplyBox session={s} participant={p} onSaved={replace} showToast={showToast} />
                          </details>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <NotesPanel session={s} onSaved={replace} showToast={showToast} guard={guard} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
