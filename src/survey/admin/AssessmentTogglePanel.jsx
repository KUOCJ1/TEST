import { CATEGORIES } from '../data/assessments/categories.js';
import { STANDALONE_BANKS } from '../data/assessments/standalone.js';
import { groupByCategory } from '../utils/assessmentGroups.js';

const pill = 'shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold';
const box = 'flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-1.5 sm:justify-start';

/** 管理後台「題庫啟用狀態」：依類別列出題庫與開關；獨立題組只標明在哪裡管理；已下架的只能看。 */
export default function AssessmentTogglePanel({ assessments, busy, error, onToggle }) {
  const byId = new Map(groupByCategory(assessments).map((g) => [g.id, g]));
  // 只有獨立題組的類別（例如組織與團隊）也要出現，順序照類別設定。
  const groups = [...CATEGORIES, ...['other', 'retired'].map((id) => byId.get(id)).filter(Boolean)]
    .map((c) => ({ id: c.id, label: c.label, items: byId.get(c.id)?.items ?? [], standalone: STANDALONE_BANKS.filter((b) => b.CATEGORY === c.id) }))
    .filter((g) => g.items.length + g.standalone.length > 0);
  return (
    <section className="mb-5 rounded-2xl bg-white px-4 py-4 shadow-sm ring-1 ring-slate-100 sm:px-5">
      <h3 className="mb-1 text-sm font-semibold text-slate-500">題庫啟用狀態</h3>
      <p className="mb-3 text-xs text-slate-400">
        停用後，學員將無法在「選擇評量」看到並開始作答此題庫；既有作答紀錄與報告不受影響。
      </p>
      <div className="space-y-4">
        {groups.map((g) => (
          <div key={g.id} role="group" aria-label={g.label}>
            <p className="mb-1.5 text-sm font-bold text-slate-700">{g.label}</p>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-3">
              {g.items.map((a) => (
                <div key={a.id} className={box}>
                  <span className="text-sm font-medium text-slate-700">{a.name}</span>
                  {a.retired ? (
                    <span className={`${pill} bg-slate-100 text-slate-500`} title="已下架：資料保留，不能再啟用（伺服器 .env 的 RETIRED_ASSESSMENT_IDS）">已下架</span>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => onToggle(a)} title={a.enabled ? '點擊停用此題庫' : '點擊啟用此題庫'}
                      className={`${pill} transition-colors disabled:opacity-50 ${a.enabled ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}>
                      {a.enabled ? '啟用中' : '已停用'}
                    </button>
                  )}
                </div>
              ))}
              {g.standalone.map((b) => (
                <div key={b.ID} className={`${box} flex-wrap`}>
                  <span className="text-sm font-medium text-slate-700">{b.NAME}</span>
                  <span className="text-xs text-slate-500">{b.MANAGED}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
    </section>
  );
}
