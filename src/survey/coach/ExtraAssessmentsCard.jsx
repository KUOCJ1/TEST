import { groupByCategory } from '../utils/assessmentGroups.js';
import { useEffect, useState } from 'react';
import { ClipboardList } from 'lucide-react';
import { api } from '../api/client';
import { useConfirm } from '../components/useConfirm';

/**
 * 附加問卷（一班多份問卷）：主要評量之外，再請這個班做其他評量。勾選即存；分數分開看，不合併。
 * 課後問卷有自己的開關（施測與提醒），存檔時要一起帶回去，不能洗掉。
 */
export default function ExtraAssessmentsCard({ group, onGroupUpdated, showToast }) {
  const [options, setOptions] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const confirm = useConfirm();
  const current = group.extraAssessmentIds ?? [];
  useEffect(() => {
    let active = true;
    api.assessments().then((list) => active && setOptions(list.filter((a) => a.attachable))).catch(() => {});
    return () => { active = false; };
  }, []);
  const choices = options.filter((a) => a.id !== (group.assessmentId ?? 'ai-competency'));
  if (choices.length === 0) return null;

  const toggle = async (a, on) => {
    if (!on && !(await confirm({ title: `不再使用「${a.name}」？`, message: '學員不會再看到這個指定。已經交的結果會保留，但在重新勾選之前，這裡看不到。', confirmLabel: '不再使用' }))) return;
    setSaving(true); setError('');
    try {
      onGroupUpdated(await api.updateGroup(group.id, { extraAssessmentIds: on ? [...current, a.id] : current.filter((id) => id !== a.id) }));
      showToast?.(on ? `已附加「${a.name}」` : `已移除「${a.name}」`);
    } catch (e) { setError(e.message || '儲存失敗'); } finally { setSaving(false); }
  };

  return (
    <section aria-label="附加問卷" className="panel-secondary">
      <h3 className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700"><ClipboardList className="h-4 w-4 text-ink-700" aria-hidden="true" /> 附加問卷</h3>
      <p className="mb-3 text-sm text-slate-500">除了主要評量，還要請這個班做哪些（按一下就儲存）。作答期間和班級相同，每人每份算一次。您只看得到學員以這個班名義交的結果，他們以前自己做的不會顯示。</p>
      <div className="space-y-3">
        {groupByCategory(choices).map((g) => (
          <div key={g.id} role="group" aria-label={g.label}>
            <p className="mb-1.5 text-sm font-semibold text-slate-600">{g.label}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {g.items.map((a) => (
                <label key={a.id} className="flex min-h-[44px] items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-200">
                  <input type="checkbox" checked={current.includes(a.id)} disabled={saving} className="h-4 w-4 shrink-0 accent-ink-700" onChange={(e) => toggle(a, e.target.checked)} />
                  {a.name}
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
    </section>
  );
}
