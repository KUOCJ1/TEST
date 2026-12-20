/**
 * 構面排序的單一來源（C1）。
 *
 * 班級報告裡有兩個地方會說「最強的構面」與「最需投資的構面」：
 *   - 給管理者的一頁摘要（groupSummary.buildExecutiveSummary）：三個優勢構面、三個優先發展構面；
 *   - 群體敘事分析（narrative.buildGroupNarrative）：開頭那一段「集體優勢／最需要投資」。
 * 以前後者拿「題目層級的子能力」排序，結果同一份報告的兩頁講出不同的重點（例如敘事說最需投資「使命承諾、採取行動」，
 * 摘要卻說優先發展「任務管理、思辨與決策」），客戶會問到底要練哪個。兩頁現在都呼叫這裡，排序規則只有一份。
 *
 * 輸入的每個構面都要有 percent（0–100，全班平均）；同分時維持傳入順序（＝題庫的構面順序），所以兩頁的結果完全一致。
 */
export function rankDimensions(dimensions) {
  return [...(dimensions ?? [])].sort((a, b) => b.percent - a.percent);
}

/** 三個優勢構面（最高三個）與三個優先發展構面（最低三個，最弱的排最前）。構面不超過 3 個時沒有「優先發展」。 */
export function pickStrengthsAndPriorities(dimensions) {
  const ranked = rankDimensions(dimensions);
  return {
    ranked,
    strengths: ranked.slice(0, 3),
    priorities: ranked.length > 3 ? ranked.slice(-3).reverse() : [],
  };
}
