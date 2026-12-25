import { groupByCategory } from '../utils/assessmentGroups.js';

/**
 * 「我的評量」的卡片區：班級指定的先列，其他依類別。只有一組時不加標題。
 * aiExtra：企業 AI 成熟度的入口卡片（獨立題組），放在「AI 相關」裡；沒有這一類時放最後。
 */
export default function AssessmentSections({ assigned, others, renderCard, aiExtra = null }) {
  const groups = [...(assigned.length ? [{ id: 'assigned', label: '班級指定', items: assigned }] : []), ...groupByCategory(others)];
  const grid = (items) => <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{items.map(renderCard)}</div>;
  if (groups.length <= 1) return <>{groups.map((g) => <div key={g.id}>{grid(g.items)}</div>)}{aiExtra}</>;
  return (
    <div className="space-y-8">
      {groups.map((g) => (
        <section key={g.id} aria-labelledby={`assessment-group-${g.id}`}>
          <h3 id={`assessment-group-${g.id}`} className="mb-3 text-base font-bold text-slate-700">{g.label}</h3>
          {grid(g.items)}
          {g.id === 'ai' && aiExtra}
        </section>
      ))}
      {!groups.some((g) => g.id === 'ai') && aiExtra}
    </div>
  );
}
