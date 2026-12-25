import { useEffect, useState } from 'react';
import { NotebookPen } from 'lucide-react';
import { api } from '../api/client';
import { useFeatures } from '../hooks/useFeatures';
import { formatDay } from '../utils/format';
import { PREP_NOTICE, PREP_TOPIC_MAX, prepToText } from '../utils/coachPrep';
import Collapsible from '../components/Collapsible';

const EXCLUDED = new Set(['succession-intent', 'wpv-leader', 'ai-individual']);

/**
 * 教練備課助手（S2）：接在帶人指南下面。按一下才呼叫 AI；草稿可以改，存進會談的教練筆記後學員也看不到。
 * 功能開關關閉時完全不出現。
 */
export default function CoachPrepPanel({ groupId, member, onPlanSession }) {
  const { coachPrep } = useFeatures();
  const assessmentId = member?.submission?.assessmentId ?? 'ai-competency';
  if (!coachPrep || !member?.submission?.result?.dimensions?.length || EXCLUDED.has(assessmentId)) return null;
  return <Panel groupId={groupId} member={member} onPlanSession={onPlanSession} />;
}

function Panel({ groupId, member, onPlanSession }) {
  const [topic, setTopic] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [sessions, setSessions] = useState([]);
  const [target, setTarget] = useState('');

  // 有草稿之後才查這位學員既有的一對一會談（存進哪一場）。
  const hasDraft = text !== '';
  useEffect(() => {
    if (!hasDraft) return undefined;
    let alive = true;
    Promise.resolve(api.groupSessions(groupId))
      .then((list) => { if (alive) setSessions((list ?? []).filter((s) => s.type === 'one-on-one' && s.participants.some((p) => p.userId === member.userId))); })
      .catch(() => {});
    return () => { alive = false; };
  }, [hasDraft, groupId, member.userId]);

  const generate = async () => {
    setBusy('gen'); setError(''); setMsg('');
    try { setText(prepToText(await api.coachPrep(groupId, { submissionId: member.submission.id, topic }), topic)); } catch (e) { setError(e.message || 'AI 備課暫時無法使用，請稍後再試。'); } finally { setBusy(''); }
  };
  const save = async () => {
    const s = sessions.find((x) => x.id === target);
    if (!s) return;
    setBusy('save'); setError(''); setMsg('');
    try {
      const saved = await api.updateSession(s.id, { coachNotes: s.coachNotes ? `${s.coachNotes}\n\n${text}` : text });
      setSessions((prev) => prev.map((x) => (x.id === saved.id ? saved : x)));
      setMsg(`已存到「${s.title}」的教練筆記。`);
    } catch (e) { setError(e.message || '儲存失敗'); } finally { setBusy(''); }
  };

  return (
    <div className="mb-5">
      <Collapsible id={`coach-prep-${member.userId}`} title="AI 備課助手" summary="產生學習發展建議與 15 分鐘對話計畫">
        <div className="space-y-3 text-sm text-slate-700">
          <p className="text-slate-500">依這份評量的構面分數與您填的主題產生草稿。只會送出評量名稱、構面分數與等級、本次主題給第三方 AI 服務，不含姓名、Email、作答內容與他評。草稿不會傳給學員。</p>
          <label className="block font-medium">本次主題（選填）
            <input className="input mt-1" value={topic} maxLength={PREP_TOPIC_MAX} onChange={(e) => setTopic(e.target.value)} placeholder="例如：把 AI 用進每週報告（請勿填姓名）" aria-describedby="prep-topic-hint" />
          </label>
          <p id="prep-topic-hint" className="text-xs text-slate-500">請勿填姓名、Email 或電話。</p>
          <button type="button" className="btn-secondary btn-sm" aria-busy={busy === 'gen'} disabled={Boolean(busy)} onClick={generate}>
            <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" /> {busy === 'gen' ? '產生中，約需 10–30 秒…' : hasDraft ? '重新產生（會取代下面的草稿）' : '產生備課草稿'}
          </button>
          {hasDraft && (
            <>
              <p role="note" className="rounded-lg bg-amber-50 px-3 py-2 font-semibold text-amber-800">{PREP_NOTICE}</p>
              <label className="block font-medium">備課內容（可以直接修改）
                <textarea className="input mt-1 leading-relaxed" rows={18} value={text} onChange={(e) => setText(e.target.value)} />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {sessions.length > 0 && (
                  <>
                    <select aria-label="存到哪一場會談" className="input w-auto min-w-0 max-w-full" value={target} onChange={(e) => setTarget(e.target.value)}>
                      <option value="">選擇一對一會談</option>
                      {sessions.map((s) => <option key={s.id} value={s.id}>{formatDay(s.sessionDate)} {s.title}</option>)}
                    </select>
                    <button type="button" className="btn-primary btn-sm" disabled={!target || Boolean(busy)} onClick={save}>{busy === 'save' ? '儲存中…' : '存成教練筆記'}</button>
                  </>
                )}
                {onPlanSession && <button type="button" className="btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => onPlanSession(member, text)}>安排新的一對一會談並帶入</button>}
              </div>
            </>
          )}
          {msg && <p role="status" className="font-semibold text-emerald-700">{msg}</p>}
          {error && <p role="alert" className="text-red-600">{error}</p>}
        </div>
      </Collapsible>
    </div>
  );
}
