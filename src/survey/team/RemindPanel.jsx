import { useState } from 'react';
import { api } from '../api/client';
import { useToast } from '../components/useToast';
import { formatDay } from '../utils/format';

/** 主管手動提醒：選項目、加一句話、看過預覽才寄。同一人 7 天一次。 */
export default function RemindPanel({ member, remindAgainAt }) {
  const showToast = useToast();
  const kinds = [
    !member.assessment.completed && ['assessment', '完成評測'],
    ['none', 'returned'].includes(member.plan) && ['plan', '送出發展計畫'],
    member.plan === 'confirmed' && ['progress', '更新計畫進度'],
  ].filter(Boolean);
  const [open, setOpen] = useState(false);
  const [picked, setKind] = useState('');
  const kind = kinds.some(([id]) => id === picked) ? picked : kinds[0]?.[0] ?? ''; // 狀態改變（例如剛確認計畫）後選項會不同
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  if (!kinds.length) return null;
  if (sent || remindAgainAt) return <p className="mb-4 text-sm text-slate-500">{sent ? '已寄出提醒，7 天後可以再提醒一次。' : `最近提醒過了，${formatDay(remindAgainAt)} 之後可以再提醒。`}</p>;
  const body = { groupId: member.group.id, kind, message };
  const run = async (fn) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e.message || '操作失敗，請再試一次'); } finally { setBusy(false); } };
  if (!open) return <button type="button" className="btn-secondary btn-sm mb-4" onClick={() => setOpen(true)}>提醒 {member.name}</button>;
  return (
    <section aria-label="提醒成員" className="card mb-4">
      <h3 className="text-base font-bold text-slate-700">提醒 {member.name}</h3>
      <p className="mt-0.5 text-sm text-slate-500">以 Email 或 LINE 寄給成員本人，同一人 7 天一次。</p>
      <label className="mt-3 block text-sm font-medium text-slate-700">提醒什麼
        <select className="input mt-1 block w-full sm:max-w-xs" value={kind} onChange={(e) => { setKind(e.target.value); setPreview(null); }}>{kinds.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label className="mt-3 block text-sm font-medium text-slate-700">想說的話（選填，最多 200 字）
        <textarea rows={2} maxLength={200} className="input mt-1 w-full" value={message} onChange={(e) => { setMessage(e.target.value); setPreview(null); }} /></label>
      {preview && <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700" aria-label="提醒預覽"><p className="font-semibold">{preview.subject}</p><p className="mt-2 whitespace-pre-wrap break-words">{preview.text}</p></div>}
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-3">
        {preview ? <button type="button" className="btn-primary btn-sm" disabled={busy} aria-busy={busy} onClick={() => run(async () => { await api.remindMember(member.learnerId, body); setSent(true); showToast?.('已寄出提醒'); })}>{busy ? '寄送中…' : '寄出'}</button>
          : <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => run(async () => setPreview(await api.previewRemind(member.learnerId, body)))}>預覽</button>}
        <button type="button" className="btn-secondary btn-sm" onClick={() => setOpen(false)}>取消</button>
      </div>
    </section>
  );
}
