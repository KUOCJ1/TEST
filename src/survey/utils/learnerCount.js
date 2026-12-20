// X2：班級的「人數」一律用 learnerIds（伺服器算的：不含管理員、教練、停用與被排除的人）。
// 沒有 learnerIds（舊的回應、測試資料）時退回 memberIds，行為與以前相同。
export const learnerCountOf = (group) => (group?.learnerIds ?? group?.memberIds ?? []).length;
