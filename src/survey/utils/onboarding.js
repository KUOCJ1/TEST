/** 新手引導：只給「還沒開過班」的教練。伺服器沒回 hasCreatedGroup（舊版）時，退回「看得到的學員為 0」。 */
export function showCoachOnboarding(overview) {
  if (!overview) return false;
  if (typeof overview.hasCreatedGroup === 'boolean') return !overview.hasCreatedGroup;
  return (overview.users?.length ?? 0) === 0;
}

