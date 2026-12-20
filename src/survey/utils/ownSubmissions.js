// 「自己的成績」只看自評。
//
// GET /submissions/me 回傳 userId 等於本人的全部紀錄，其中包含本人「評別人」（360° 他評）時送出的紀錄
// （raterType 為 manager／peer／subordinate，rateeId 是被評的人）。raterType 沒填的舊紀錄一律視為自評。
// 凡是要算「我的結果、趨勢、進步幅度、傳給小幫手的結果、下一步」，都用這裡的判斷，不要各元件自己寫一份：
// 漏濾的後果是剛評完同事，「我的分析」就變成同事的分數。

export const isSelf = (s) => (s?.raterType ?? 'self') === 'self';

/** 只留自評（依原順序）。 */
export const selfSubmissions = (subs) => (subs ?? []).filter(isSelf);

/** 只留「我評別人」的紀錄。 */
export const ratingsOfOthers = (subs) => (subs ?? []).filter((s) => !isSelf(s));
