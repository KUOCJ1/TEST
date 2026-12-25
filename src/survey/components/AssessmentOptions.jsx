import { groupByCategory } from '../utils/assessmentGroups.js';

/** 題庫下拉選單的選項，依類別分組；只有一類時不加分組標題。items：{id, name}。 */
export default function AssessmentOptions({ items }) {
  const groups = groupByCategory(items);
  const options = (list) => list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>);
  if (groups.length <= 1) return options(items);
  return groups.map((g) => <optgroup key={g.id} label={g.label}>{options(g.items)}</optgroup>);
}
