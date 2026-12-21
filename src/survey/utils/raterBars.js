// 「各評測者類型分數比較」要怎麼分組（DEF-011）。
//
// 學員本人讀自己的 360° 時，伺服器已經套用匿名門檻（server/src/lib/rateePrivacy.js，與 report360.js 的 planVisibility 同規則），
// 回應裡用兩個標記告訴前端：
//  - suppressed：整份他評人數不足（< MIN_OTHERS_SHOWN），只回空殼，沒有任何分數；
//  - pooled：這個類別不單獨呈現（人數不足，或剩下的合計會被相減還原），每位評分者拿到的是「這群人的合併平均」。
// 畫面不能把這兩種情況畫成「同儕 0%」或三列相同的百分比，所以先分組：一般類別照舊逐列；合併類別併成一列並標「已合併計算」；
// 整份被隱藏的，只顯示「尚未達匿名門檻」的說明。沒有標記的資料（教練、管理員、嚴格隱私題庫的彙整項目）維持原樣。
import { MIN_GROUP } from './privacyThreshold.js';

const weightOf = (s) => (s.aggregate && s.count > 0 ? s.count : 1);
const countOf = (subs) => subs.reduce((n, s) => n + weightOf(s), 0);

/**
 * @param {Record<string, Array>} byType 依 raterType 分組的作答
 * @param {string[]} types 要畫的類別（依顯示順序，且該類至少有一筆）
 * @returns {{ normal: string[], merged: null | {types: string[], count: number}, suppressed: null | {types: string[], count: number} }}
 */
export function planBarGroups(byType, types) {
  const normal = [];
  const mergedTypes = [];
  const suppressedTypes = [];
  for (const t of types) {
    const list = byType[t] ?? [];
    if (!list.length) continue;
    if (t !== 'self' && list.every((s) => s.suppressed)) suppressedTypes.push(t);
    else if (t !== 'self' && list.every((s) => s.pooled)) mergedTypes.push(t);
    else normal.push(t);
  }
  const countFor = (ts) => ts.reduce((n, t) => n + countOf(byType[t]), 0);
  return {
    normal,
    merged: mergedTypes.length ? { types: mergedTypes, count: countFor(mergedTypes) } : null,
    suppressed: suppressedTypes.length ? { types: suppressedTypes, count: countFor(suppressedTypes) } : null,
  };
}

/** 整份他評人數不足時的說明（與列印版 ThreeSixtyReport 的 othersSuppressed 同一句意思）。 */
export const suppressedNote = (count) => `他評共 ${count} 位，少於 ${MIN_GROUP} 位，尚未達匿名門檻，為保護評分者匿名，暫不顯示各評測者類型的分數；補齊後會自動出現。`;

/** 不單獨呈現、已合併計算的說明（與列印版 hiddenTypes 同一句意思）。 */
export const mergedNote = (labels) => `${labels.join('、')}不單獨呈現（每類至少 ${MIN_GROUP} 位，且不能讓剩下的合計少於 ${MIN_GROUP} 位），已合併計算，以下為合併後的平均。`;
