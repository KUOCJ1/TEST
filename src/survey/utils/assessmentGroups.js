import { getAssessment } from '../data/assessments/index.js';
import { CATEGORIES } from '../data/assessments/categories.js';

/**
 * 依題庫設定的 CATEGORY 分組，順序照 CATEGORIES，沒有題庫的類別不回傳。
 * 已下架的一律放最後的「已下架」，不混進原本的類別；資料庫有、程式沒有設定檔的歸「其他」，不會消失。
 * @template T @param {T[]} items 帶 id 的評量（可有 retired）
 * @returns {{id:string,label:string,items:T[]}[]}
 */
export function groupByCategory(items) {
  const keyOf = (a) => {
    const cfg = getAssessment(a.id);
    if (a.retired || cfg?.RETIRED) return 'retired';
    return CATEGORIES.some((c) => c.id === cfg?.CATEGORY) ? cfg.CATEGORY : 'other';
  };
  return [...CATEGORIES, { id: 'other', label: '其他' }, { id: 'retired', label: '已下架' }]
    .map((c) => ({ ...c, items: items.filter((a) => keyOf(a) === c.id) }))
    .filter((g) => g.items.length > 0);
}

/** 題庫 id 依類別排序（下拉選單的預設值要和畫面第一項一致）。 */
export const sortIdsByCategory = (ids) => groupByCategory(ids.map((id) => ({ id }))).flatMap((g) => g.items.map((a) => a.id));
