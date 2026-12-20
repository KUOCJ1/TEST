// X2：非受測帳號（管理員、教練）不進班級統計。
//
// 管理員或教練可以被加進班級（測試、旁聽、代報名），但他們不是受測者：完成率、應填人數、待辦、目標彙總、
// 自動提醒都不該把他們算進去。這裡是唯一的判斷，各處統計一律用 learnerIdsOf／isLearnerAccount，不要自己寫 role 判斷。
// 被教練手動排除（excludedUserIds）與已停用的帳號同樣不算。
export const isStaffAccount = (user) => user?.role === 'admin' || user?.role === 'coach';

/** 這個帳號算不算「受測者」（不看班級的排除名單）。 */
export const isLearnerAccount = (user) => Boolean(user) && !user.disabled && !isStaffAccount(user);

/** 班級裡「算人頭」的成員 id：存在、是受測者帳號、沒被排除。 */
export function learnerIdsOf(db, group) {
  const excluded = new Set(group.excludedUserIds ?? []);
  return (group.memberIds ?? []).filter((id) => {
    if (excluded.has(id)) return false;
    return isLearnerAccount(db.data.users.find((u) => u.id === id));
  });
}

/** 班級裡不進統計的 id（管理員／教練）。作答與他評也要一起排除。 */
export function staffIdsOf(db, group) {
  return (group.memberIds ?? []).filter((id) => isStaffAccount(db.data.users.find((u) => u.id === id)));
}
