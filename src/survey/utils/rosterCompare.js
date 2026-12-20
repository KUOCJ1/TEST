// 「客戶名單」流程的比對（純函式）：把貼上或上傳的名單（姓名,Email）和目前班上的成員、邀請對照，分成
//   - toInvite：名單上、還沒加入的人 → 預設要邀請（alreadyInvited＝已經有一份有效邀請，送出時沿用、不重複建立）；
//   - inRoster：已在班上、也在名單上；
//   - outsiders：已在班上、但不在名單上（而且還沒被排除）→ 由教練決定要不要排除（排除＝不列入統計，可恢復）；
//   - excluded：目前已被排除的成員（可恢復）。
// 只用 Email 比對（不分大小寫）；沒有 Email 的列、格式不對的列放進 invalid，重複的 Email 只算一次。
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const norm = (e) => String(e ?? '').trim().toLowerCase();

export function compareRoster(entries, members = [], memberInvites = []) {
  const seen = new Set();
  const valid = [];
  const invalid = [];
  for (const e of entries ?? []) {
    const email = norm(e.email);
    if (!EMAIL.test(email)) { invalid.push(String(e.email ?? '').trim()); continue; }
    if (seen.has(email)) continue;
    seen.add(email);
    valid.push({ name: String(e.name ?? '').trim(), email });
  }
  const memberEmails = new Set(members.map((m) => norm(m.email)));
  const invited = new Set((memberInvites ?? []).filter((i) => i.state === 'invited').map((i) => norm(i.email)));
  return {
    hasRoster: valid.length > 0,
    valid,
    invalid,
    toInvite: valid.filter((r) => !memberEmails.has(r.email)).map((r) => ({ ...r, alreadyInvited: invited.has(r.email) })),
    inRoster: members.filter((m) => seen.has(norm(m.email))),
    outsiders: members.filter((m) => !seen.has(norm(m.email)) && !m.excluded),
    excluded: members.filter((m) => m.excluded),
  };
}

/** 送出前的摘要文字（確認視窗用）。 */
export function rosterSummary({ invite, exclude }) {
  const parts = [];
  if (invite > 0) parts.push(`邀請 ${invite} 人`);
  if (exclude > 0) parts.push(`排除 ${exclude} 人（不列入統計，資料保留、可以恢復）`);
  return parts.join('；');
}
