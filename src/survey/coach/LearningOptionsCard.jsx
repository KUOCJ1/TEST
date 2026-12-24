import { useEffect, useState } from 'react';
import { BookOpen, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { getAssessment } from '../data/assessments/index.js';
import { learningFromGroup } from '../learning/learningContext';

const CHOICES = [
  { key: 'reading', label: '延伸閱讀（第二大腦）', hint: '依重點構面，從榕耀的知識庫推薦文章。' },
  { key: 'practice', label: '四週微練習', hint: '每週一個約 5 分鐘的小練習，學員自己開始。' },
  { key: 'goals', label: '發展目標', hint: '報告裡的「選一件事」、發展活動建議與訂目標的按鈕。' },
  { key: 'materials', label: '教練自備教材', hint: '顯示下方您自己準備的連結。' },
];
export const MAX_MATERIALS = 20;
const blank = () => ({ title: '', url: '', note: '', dimensionId: '' });
const clean = (list) => list.map(({ id, title, url, note, dimensionId }) => ({ ...(id && { id }), title: title.trim(), url: url.trim(), note: (note ?? '').trim(), dimensionId: dimensionId || null }));

/**
 * 學習發展方式（S1）：勾選學員在這個班的結果頁看得到哪些。勾選即存；教材是表單，有「尚未儲存」狀態。
 * 關閉只是不再推薦，學員已建立的目標與練習紀錄都還在。
 */
export default function LearningOptionsCard({ group, onGroupUpdated, showToast, guard }) {
  const { options } = learningFromGroup(group);
  const [items, setItems] = useState(group.materials ?? []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dims = getAssessment(group.assessmentId)?.DIMENSIONS ?? [];
  const dirty = JSON.stringify(clean(items)) !== JSON.stringify(clean(group.materials ?? []));
  useEffect(() => { guard.setDirty('materials', dirty); return () => guard.setDirty('materials', false); }, [dirty, guard]);

  const save = async (payload, message) => {
    setSaving(true); setError('');
    try {
      const updated = await api.updateGroup(group.id, payload);
      onGroupUpdated(updated);
      if (payload.materials) setItems(updated.materials ?? []);
      showToast?.(message);
    } catch (e) { setError(e.message || '儲存失敗'); } finally { setSaving(false); }
  };
  const set = (i, patch) => setItems((prev) => prev.map((m, j) => (j === i ? { ...m, ...patch } : m)));

  return (
    <section aria-label="學習發展方式" className="panel-secondary">
      <h3 className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700"><BookOpen className="h-4 w-4 text-ink-700" aria-hidden="true" /> 學習發展方式</h3>
      <p className="mb-3 text-sm text-slate-500">勾選學員在這個班的結果頁看得到哪些（按一下就儲存）。取消勾選只是不再推薦，學員已建立的目標與練習紀錄都還在。</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {CHOICES.map((c) => (
          <label key={c.key} className="flex min-h-[44px] items-start gap-2 rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-slate-200">
            <input type="checkbox" checked={options[c.key]} disabled={saving} className="mt-1 h-4 w-4 shrink-0 accent-ink-700"
              onChange={(e) => { const on = e.target.checked; save({ learningOptions: { [c.key]: on } }, `已${on ? '開放' : '關閉'}「${c.label}」`); }} />
            <span><span className="font-semibold text-slate-700">{c.label}</span><span className="block text-xs text-slate-500">{c.hint}</span></span>
          </label>
        ))}
      </div>

      {(options.materials || items.length > 0) && (
        <div className="mt-4 border-t border-slate-100 pt-3">
          <p className="mb-2 text-sm font-semibold text-slate-700">自備教材（{items.length}／{MAX_MATERIALS}）{!options.materials && <span className="ml-1 text-xs font-normal text-slate-500">目前沒有開放給學員</span>}</p>
          <ul className="space-y-3">
            {items.map((m, i) => (
              <li key={m.id ?? `new-${i}`} className="grid gap-2 rounded-lg bg-white p-3 ring-1 ring-slate-200 sm:grid-cols-2">
                <input aria-label={`第 ${i + 1} 筆標題`} value={m.title} maxLength={80} onChange={(e) => set(i, { title: e.target.value })} className="input" placeholder="標題" />
                <input aria-label={`第 ${i + 1} 筆連結`} type="url" value={m.url} maxLength={500} onChange={(e) => set(i, { url: e.target.value })} className="input" placeholder="https://" />
                <input aria-label={`第 ${i + 1} 筆說明`} value={m.note ?? ''} maxLength={120} onChange={(e) => set(i, { note: e.target.value })} className="input" placeholder="一句說明（選填）" />
                <div className="flex gap-2">
                  <select aria-label={`第 ${i + 1} 筆對應構面`} value={m.dimensionId ?? ''} onChange={(e) => set(i, { dimensionId: e.target.value })} className="input min-w-0 flex-1">
                    <option value="">不指定構面</option>
                    {dims.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                  <button type="button" onClick={() => setItems((prev) => prev.filter((_, j) => j !== i))} aria-label={`移除第 ${i + 1} 筆教材`} className="btn-icon shrink-0"><Trash2 className="h-4 w-4" /></button>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" disabled={items.length >= MAX_MATERIALS} onClick={() => setItems((prev) => [...prev, blank()])} className="btn-secondary btn-sm"><Plus className="h-3.5 w-3.5" aria-hidden="true" /> 新增教材</button>
            <button type="button" disabled={saving || !dirty} aria-busy={saving} onClick={() => save({ materials: clean(items) }, '已儲存教材')} className="btn-primary btn-sm">{saving ? '儲存中…' : '儲存教材'}</button>
            {dirty && <span className="text-xs font-semibold text-amber-700">有尚未儲存的變更</span>}
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
    </section>
  );
}
