// 隱私門檻（全站同一個數字）：彙總少於 MIN_GROUP 人，就不顯示分數或平均——人太少時，平均很容易被推回個人。
// 用到的地方（各自保留原本的名稱，但值都來自這裡，改這一個地方就全部一起改）：
//   - 課堂模式（utils/classroom.js 的 MIN_CLASSROOM）
//   - 360° 報告的他評匿名（utils/report360.js 的 MIN_GROUP_SHOWN、MIN_OTHERS_SHOWN）
//   - 教練端「360° 他評收齊狀況」與成員比較表（utils/coverage360.js 的 GROUP_MIN、utils/groupRows.js）
//   - 班級報告（客戶版與教練版）的完成人數門檻（components/GroupPrintableReport.jsx、MobileReportViews.jsx）
// 伺服器端的同類規則在 server/src/lib/compassPrivacy.js 與 planVisibility，兩邊要一致。
export const MIN_GROUP = 3;

/** 班級報告在完成人數不足時，取代所有分數的一行說明。 */
export const BELOW_MIN_NOTE = `完成人數少於 ${MIN_GROUP} 位，為保護個人資料不顯示分數。`;

/** 成員比較表的他評欄在評分者不足時顯示的文字。 */
export const OTHERS_BELOW_MIN_TEXT = `他評未達 ${MIN_GROUP} 人`;

/** 教練版班級報告的封面與每一頁頁尾都要寫這一句：教練版含個別成員成績，不能轉給客戶或學員。 */
export const INTERNAL_REPORT_NOTE = '教練內部版，請勿轉交客戶';

/**
 * 「全班常模」（百分位、班級平均、常模樣本人數）只有在完成人數達門檻時才放進個人報告：
 * 兩三個人的班級平均與百分位，加上本人分數，就能推回另一位同學的分數。不足時回 null，
 * 報告就不會印出百分位、構面對照班級平均與「常模樣本」。教練自己看成員成績不受影響。
 */
export function benchmarkIfEnough(benchmark) {
  return benchmark && Number(benchmark.count) >= MIN_GROUP ? benchmark : null;
}
