import { todoTotal } from './workbench.js';

// 預設要自動選哪個班（教練後台進頁面時）：
//   1. 工作台待辦最多的班（今天最需要處理的；待辦數相同時最近更新的優先）；
//   2. 沒有任何待辦時：進行中的（最近更新優先）→ 否則最近建立的。
// workbench 是 GET /coach/workbench 的 groups（每班一筆，含各項待辦人數）；沒有或載入失敗就只用第 2 條。
// 封存班不會出現在教練的班別列表，所以不會被選到。
export function pickDefaultGroup(groups, workbench = []) {
  if (!groups?.length) return null;
  const byRecent = (a, b) => new Date(b.updatedAt ?? b.createdAt ?? 0) - new Date(a.updatedAt ?? a.createdAt ?? 0);
  const todo = new Map((workbench ?? []).map((w) => [w.id, todoTotal(w)]));
  const busy = groups.filter((g) => (todo.get(g.id) ?? 0) > 0).sort((a, b) => todo.get(b.id) - todo.get(a.id) || byRecent(a, b));
  if (busy[0]) return busy[0];
  const active = groups.filter((g) => g.phase === 'in_progress').sort(byRecent);
  return active[0] ?? [...groups].sort((a, b) => new Date(b.createdAt ?? 0) - new Date(a.createdAt ?? 0))[0];
}
