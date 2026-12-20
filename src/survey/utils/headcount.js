/** 目前人數三種狀態：已加入／邀請中／目標。達標只算「已加入」，還沒接受的邀請不算。 */
export function headcountOf(group, memberInvites = [], groupInvites = []) {
  const joined = (group.memberIds ?? []).length;
  const invited = memberInvites.filter((i) => i.state === 'invited').length + groupInvites.length;
  const target = group.targetHeadcount != null && Number(group.targetHeadcount) > 0 ? Number(group.targetHeadcount) : null;
  return { joined, invited, target, reached: target != null && joined >= target, missing: target != null ? Math.max(0, target - joined) : 0 };
}

