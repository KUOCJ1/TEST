// 隱私門檻（伺服器端的單一來源）：彙總少於 MIN_GROUP 人，就不給分數、平均或可以反推個人的數字。
// 前端的對應檔是 src/survey/utils/privacyThreshold.js，兩邊的值必須一樣（src/test/privacy-constants.test.js 檢查）。
// 各處保留原本的常數名稱（MIN_N、MIN_RATERS…），但值都來自這裡；不要在別的地方再寫死 3。
export const MIN_GROUP = 3;
