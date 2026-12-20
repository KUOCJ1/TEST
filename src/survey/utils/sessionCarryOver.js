/**
 * 建立下一場會談時，要帶入哪一段「上次的下次焦點」（C3-2）。
 *
 * 規則：找「最近一場」同類型、而且有填下次焦點的會談——
 *   - 一對一：必須是同一位學員；還沒選學員（或選了不只一位）時不帶入。
 *   - 團隊：任何一場團隊會談都算。
 * 回傳 { text, from }，找不到回 null。只是預先填好「本次焦點」，不會自動送出；
 * 那一欄學員看得到，所以畫面會提醒教練儲存前確認。
 */
export function carryOverFocus(sessions, type, participantIds) {
  const ids = participantIds ?? [];
  const candidates = (sessions ?? []).filter((s) => {
    if (!s.nextFocus || s.type !== type) return false;
    if (type === 'team') return true;
    return ids.length === 1 && (s.participants ?? []).some((p) => p.userId === ids[0]);
  });
  candidates.sort((a, b) => new Date(b.sessionDate) - new Date(a.sessionDate));
  return candidates[0] ? { text: candidates[0].nextFocus, from: candidates[0] } : null;
}
