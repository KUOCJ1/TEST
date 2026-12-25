// 已下架的題庫（2026-12-08，docs/RETIRE_L9D.md）：只留辨識用的名稱與簡稱。
// 題目、選項、評語不在程式碼裡，也不能加回來（權利不屬於我們，前端打包出去任何人都下載得到；
// scripts/check-retired-content.mjs 會在建置後與 CI 檢查）。
// 用途：管理後台的題庫狀態、封存班級清單、統計頁的名稱，以及既有報告的檔名。
// 停用與封存由伺服器的 RETIRED_ASSESSMENT_IDS 決定（server/src/lib/retired.js），這裡不做判斷。
// HIDDEN（WO-04b，2026-12-25）：任何介面都不列出、不顯示名稱（只寫「已下架題庫」）；資料與作答不動。拿掉 HIDDEN 就還原成「已下架・唯讀」。
const retired = (o) => Object.freeze({ CATEGORY: 'management', ...o, RETIRED: true, LIBRARY_HIDDEN: true, HIDDEN: true });

export const RETIRED_ASSESSMENTS = {
  'leadership-9d': retired({
    ID: 'leadership-9d', ABBR: 'L9D',
    NAME: '經贏® 領導力九大構面行為評量', NAME_EN: 'Leadership 9-Dimension Behavioral Assessment',
  }),
  'leadership-360-70': retired({
    ID: 'leadership-360-70', ABBR: 'L8D',
    NAME: '經贏® 領導力八大構面行為評量（70 題）', NAME_EN: 'Leadership Eight-Dimension Behavioral Assessment (70 items)',
  }),
};
