// 子能力的發展活動庫（70-20-10，Sprint 45）。
// 每個子能力三個活動：做中學（工作中刻意練習）、向人學（討論、回饋、觀察）、自己學（閱讀、練習、反思）。
// 新撰，待顧問審核；只是文字，不影響計分與題庫結構。新增子能力要補（有測試檢查）。

export const ACTIVITY_TYPES = {
  work: { label: '做中學', hint: '在工作中刻意練習' },
  people: { label: '向人學', hint: '找人討論、請人回饋' },
  learn: { label: '自己學', hint: '閱讀、練習、反思' },
};

// 目前沒有任何題庫提供發展活動（原本的內容屬於已下架題庫，已移除）；沒有資料時結果頁與帶人指南不顯示這一塊。
// 格式：子能力 id → { work, people, learn }。
export const DEVELOPMENT_ACTIVITIES = {};

/** 某個子能力的三個活動（依做中學、向人學、自己學的順序）；沒有資料回空陣列。 */
export function activitiesFor(subId) {
  const a = DEVELOPMENT_ACTIVITIES[subId];
  if (!a) return [];
  return Object.keys(ACTIVITY_TYPES).filter((t) => a[t]).map((t) => ({ type: t, ...ACTIVITY_TYPES[t], text: a[t] }));
}

/**
 * 結果頁要列的子能力：焦點構面裡分數最低的幾個（有活動資料的才算）。
 * @param {object|null} dimension 焦點構面（含 subs: [{id, name, average}]）
 */
export function focusSubsWithActivities(dimension, max = 2) {
  if (!dimension?.subs?.length) return [];
  return [...dimension.subs]
    .filter((s) => DEVELOPMENT_ACTIVITIES[s.id] && typeof s.average === 'number')
    .sort((a, b) => a.average - b.average)
    .slice(0, max);
}
