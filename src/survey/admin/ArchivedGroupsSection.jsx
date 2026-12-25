import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { displayNameOf } from '../data/assessments/index.js';
import { formatDate } from '../utils/format';
import { useConfirm } from '../components/useConfirm';

// 封存班級（唯讀）：題庫下架時自動封存的班級。資料保留，但不能產報告、匯出或寄信，所以這裡只列基本資料與成員作答「筆數」。
// 沒有「解除封存」：要還原請照 docs/RETIRE_L9D.md 的 .env 還原流程，並另外手動處理這些班級。
const REASON = { retired_assessment: '題庫下架', closed_by_coach: '教練結案' };

export default function ArchivedGroupsSection() {
  const [groups, setGroups] = useState(null);
  const [open, setOpen] = useState(null);
  const confirm = useConfirm();
  const [msg, setMsg] = useState('');
  useEffect(() => {
    let alive = true;
    Promise.resolve().then(() => api.adminArchivedGroups()).then((g) => alive && setGroups(g)).catch(() => alive && setGroups([])); // 次要清單：載入失敗就不顯示，不干擾「班別與發佈」
    return () => { alive = false; };
  }, []);
  if (!groups || groups.length === 0) return null;
  const unarchive = async (g) => {
    if (!(await confirm({ title: '解除封存？', message: `「${g.name}」會回到教練的班別列表，可以再產報告與寄信。報到 QR 與已取消的邀請不會復原，要由教練重新產生。`, confirmLabel: '解除封存', danger: false }))) return;
    try { await api.adminUnarchiveGroup(g.id); setGroups((xs) => xs.filter((x) => x.id !== g.id)); setMsg(`已解除封存：${g.name}（請重新整理班別列表）`); } catch (e) { setMsg(e.message || '解除封存失敗'); }
  };
  const remove = async (g) => {
    if (!(await confirm({ title: '永久刪除這個班？', message: `「${g.name}」會永久刪除：會談、會後反思與各種邀請會一併清掉；${g.memberCount} 位成員的作答會保留，但不再屬於這個班。無法復原。`, confirmLabel: '永久刪除' }))) return;
    try { await api.adminDeleteArchivedGroup(g.id); setGroups((xs) => xs.filter((x) => x.id !== g.id)); setMsg(`已刪除：${g.name}`); } catch (e) { setMsg(e.message || '刪除失敗'); }
  };
  return (
    <section aria-label="封存班級" className="mt-10">
      <h3 className="text-base font-bold text-slate-700">封存班級（唯讀，{groups.length} 個）</h3>
      <p className="mt-1 text-sm text-slate-500">使用已下架題庫的班級會自動封存：資料保留，但不能再產出報告、匯出資料或寄信，教練後台也不再列出。教練結案的班可以解除封存；題庫下架的班不行（還原流程見 docs/RETIRE_L9D.md）。永久刪除要先封存，且只刪會談與邀請等關聯資料，作答保留。封存滿 1 年會自動整筆刪除（含作答）。</p>
      {msg && <p role="status" className="mt-2 text-sm text-emerald-800">{msg}</p>}
      <ul className="mt-3 divide-y divide-slate-100 rounded-xl bg-white ring-1 ring-slate-200">
        {groups.map((g) => (
          <li key={g.id} className="px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-slate-800">{g.name}{g.companyName ? <span className="ml-2 font-normal text-slate-500">{g.companyName}</span> : null}</p>
                <p className="text-slate-600">{displayNameOf(g.assessmentId, g.assessmentName)}・{g.memberCount} 人・封存於 {formatDate(g.archivedAt)}・原因：{REASON[g.archivedReason] ?? g.archivedReason ?? '—'}・預計刪除日 {g.purgeOn ? formatDate(g.purgeOn) : '—'}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" aria-expanded={open === g.id} onClick={() => setOpen(open === g.id ? null : g.id)} className="btn-secondary min-h-[44px] rounded-full px-4 py-2 text-sm font-semibold">
                  {open === g.id ? '收起成員作答筆數' : '看成員作答筆數'}
                </button>
                {g.canUnarchive && <button type="button" onClick={() => unarchive(g)} className="btn-secondary min-h-[44px] rounded-full px-4 py-2 text-sm font-semibold">解除封存</button>}
                <button type="button" onClick={() => remove(g)} className="min-h-[44px] px-3 text-sm text-slate-500 underline">永久刪除</button>
              </div>
            </div>
            {open === g.id && (
              <ul className="mt-2 space-y-1 rounded-lg bg-paper-50 p-3 text-slate-700">
                {g.members.map((m) => <li key={m.userId}>{m.name}：{m.submissionCount} 筆作答</li>)}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
