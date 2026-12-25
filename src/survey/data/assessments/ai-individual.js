// 個人 AI 應用力自評（WO-07，docs/AI_INDIVIDUAL.md）。構面 A–F 對齊企業 AI 成熟度，題目不同；員工本人記名自評。
// 隱私：F4 的個人作答不給任何端點；公司只拿得到 5 人以上的彙總（server/src/lib/aiIndividual.js）。
export const ID = 'ai-individual';
export const CATEGORY = 'ai'; // 類別見 categories.js
export const ITEM_VERSION = '2026-12-25';
export const NAME = '個人 AI 應用力自評';
export const NAME_EN = 'Personal AI Use Self-Assessment';
export const ABBR = 'AI個人';
export const DESCRIPTION = '6 構面、24 題，看自己目前怎麼用 AI';
export const SUPPORTS_360 = false;
export const PAGINATE = false;
export const LIBRARY_HIDDEN = true; // 還沒對外開放：不放首頁的評測工具庫；開放時拿掉這行並補 marketing/assessmentSummary.js
export const REPORT = 'focus'; // 以構面為主的報告（components/focus/）
export const HEADLINE = 'level';
export const CUTS_PROVISIONAL = true; // 等級切點暫定，累積資料後再校準
export const CLASS_AVERAGE = true; // 個人報告附同班平均（3 人以上）
export const PRIVACY_NOTE = '公司看不到您個人的答案。公司只會拿到完成 5 人以上的整體彙總；所屬班級的教練與平台管理員看得到您的分數，看不到逐題作答。';

export const SCALE_MIN = 1;
export const SCALE_MAX = 5;
export const SCALE_LABELS = [
  { value: 1, label: '非常不同意' },
  { value: 2, label: '不太同意' },
  { value: 3, label: '普通' },
  { value: 4, label: '大致同意' },
  { value: 5, label: '非常同意' },
];

export const DIMENSIONS = [
  {
    id: 'A', index: 1, name: '方向與共識', subtitle: '方向與共識', color: '#2b6cb0', description: '知不知道公司要用 AI 解決什麼、省下的時間要做什麼',
    questions: [
      { id: 'A1', text: '我說得出公司或部門目前希望用 AI 改善的一兩件事。', reversed: false },
      { id: 'A2', text: '最近三個月，主管曾和我們談過 AI 在工作上要怎麼用。', reversed: false },
      { id: 'A3', text: '我清楚用 AI 省下來的時間，公司希望我們拿去做什麼。', reversed: false },
      { id: 'A4', text: '公司對 AI 的期待，我多半是從傳聞或新聞聽來，沒有人正式說明過。', reversed: true },
    ],
  },
  {
    id: 'B', index: 2, name: '工作流程應用', subtitle: '工作流程應用', color: '#2f855a', description: 'AI 有沒有固定進到自己的工作步驟',
    questions: [
      { id: 'B1', text: '我每週至少有一項固定的工作，會用 AI 完成其中一個步驟。', reversed: false },
      { id: 'B2', text: '我說得出某項工作用了 AI 之後，流程哪一步變得不一樣。', reversed: false },
      { id: 'B3', text: '我曾把自己的 AI 用法寫成步驟或範本，讓同事照著用。', reversed: false },
      { id: 'B4', text: '我用 AI 多半是想到才用，沒有固定用在哪些工作上。', reversed: true },
    ],
  },
  {
    id: 'C', index: 3, name: '學習與分享', subtitle: '學習與分享', color: '#b7791f', description: '有沒有持續學、知道去哪問、會不會教別人',
    questions: [
      { id: 'C1', text: '最近三個月，我學會至少一種新的 AI 用法，並實際用在工作上。', reversed: false },
      { id: 'C2', text: 'AI 用不好的時候，我知道可以問誰或去哪裡找方法。', reversed: false },
      { id: 'C3', text: '我曾教過同事一個 AI 用法，或回答過同事的 AI 問題。', reversed: false },
      { id: 'C4', text: '我想學 AI，但工作太滿，實際上撥不出時間。', reversed: true },
    ],
  },
  {
    id: 'D', index: 4, name: '判斷與成效', subtitle: '判斷與成效', color: '#805ad5', description: '分得清哪些判斷要自己做、說得出成效、成果被看見',
    questions: [
      { id: 'D1', text: '我能分辨自己工作中哪些判斷必須由我做，不能交給 AI。', reversed: false },
      { id: 'D2', text: '我說得出 AI 幫我省了多少時間或改善了哪一項品質，並能舉出例子。', reversed: false },
      { id: 'D3', text: '我用 AI 做出來的成果，主管或同事看得到，也會給我回饋。', reversed: false },
      { id: 'D4', text: '我用 AI 省下的時間，通常只是被塞進更多同樣的工作。', reversed: true },
    ],
  },
  {
    id: 'E', index: 5, name: '資料與工具', subtitle: '資料與工具', color: '#2c7a7b', description: '找不找得到資料、用的是不是公司核准的工具',
    questions: [
      { id: 'E1', text: '我需要的工作資料，多半能在共用的位置找到，不用一個個去問人。', reversed: false },
      { id: 'E2', text: '我工作用的 AI 帳號，是公司核准或提供的。', reversed: false },
      { id: 'E3', text: '我會先整理好資料或檔案，再交給 AI 處理，讓結果比較準。', reversed: false },
      { id: 'E4', text: '想用 AI 處理工作時，我常因為找不到資料或資料太亂而放棄。', reversed: true },
    ],
  },
  {
    id: 'F', index: 6, name: '安全與責任', subtitle: '安全與責任', color: '#97266d', description: '知道什麼不能給 AI、產出前會查核、責任在人',
    questions: [
      { id: 'F1', text: '我清楚知道哪些資料（客戶個資、報價、合約）不能輸入 AI 工具。', reversed: false },
      { id: 'F2', text: 'AI 產出的內容要交給客戶或主管之前，我會自己查核數字、出處和用詞。', reversed: false },
      { id: 'F3', text: 'AI 出錯造成問題時，我知道責任在使用的人，不能說是 AI 說的。', reversed: false },
      { id: 'F4', text: '為了趕時間，我曾把公司內部資料貼進個人的 AI 帳號處理。', reversed: true },
    ],
  },
];
export const ALL_QUESTIONS = DIMENSIONS.flatMap((d) => d.questions);
export const TOTAL_QUESTIONS = ALL_QUESTIONS.length;
export const MIN_SCORE = TOTAL_QUESTIONS * SCALE_MIN;
export const MAX_SCORE = TOTAL_QUESTIONS * SCALE_MAX;

/** 不計分的題目：放在 24 題之後。N1 的選項與企業版相同，才能對照。 */
export const BACKGROUND = [
  { id: 'P1', text: '你的工作主要屬於哪一類？', type: 'single', options: ['業務', '客服', '行政文書', '財務會計', '人資', '生產製造', '品保', '研發設計', '資訊', '管理職', '其他'] },
  { id: 'P2', text: '過去一個月，你在工作上用 AI 的頻率？', type: 'single', options: ['沒有用', '每週 1–2 天', '每週 3–4 天', '幾乎每天'] },
  { id: 'N1', text: '你最希望 AI 先幫你改善哪些工作？', type: 'multi', max: 3, options: ['業務報價與開發', '客服與客戶溝通', '行政文書與報告', '財務會計與報表', '人資招募與訓練', '採購與庫存', '生產排程與品質', '研發設計', '資料分析與決策', '行銷內容', '其他'] },
];

export const LEVELS = [
  { id: 'starter', min: 24, max: 47, badge: '起步者', badgeEn: 'Starter', color: '#b7791f', desc: 'AI 還沒有固定進到工作裡，先找一件每週都要做的事試一次。', advice: '先問清楚公司允許用哪些工具，再挑一件小事開始。' },
  { id: 'explorer', min: 48, max: 71, badge: '嘗試者', badgeEn: 'Explorer', color: '#2b6cb0', desc: '用過幾次，也有一些心得，還沒變成固定的做法。', advice: '把用得順的那一次寫成步驟，下週照著再做一遍。' },
  { id: 'integrator', min: 72, max: 95, badge: '整合者', badgeEn: 'Integrator', color: '#2c7a7b', desc: 'AI 已經是部分工作的固定步驟，也知道哪些事要自己判斷。', advice: '記下省了多少時間或改善了什麼，拿給主管或同事看。' },
  { id: 'driver', min: 96, max: 120, badge: '帶動者', badgeEn: 'Driver', color: '#2f855a', desc: '自己用得穩，也能帶著同事一起用。', advice: '把做法整理成範本分享出去，並固定檢查資料安全。' },
];
/** 構面判讀沿用企業版的四段區間。 */
export function dimensionRating(average) {
  const v = Number(average.toFixed(1));
  if (v >= 4.3) return { label: '領先', tone: 'good' };
  if (v >= 3.5) return { label: '成形', tone: 'good' };
  if (v >= 2.5) return { label: '摸索中', tone: 'mid' };
  return { label: '起步', tone: 'low' };
}

export const DIMENSION_ADVICE = {
  A: { develop: '請主管用十分鐘說明：公司希望先用 AI 改善哪一件事，省下的時間要做什麼。', leverage: '您清楚方向，可以幫同事把公司的期待講成一件具體的工作。' },
  B: { develop: '挑一件每週固定的工作，把其中一個步驟交給 AI，連續做四週。', leverage: '您已經有固定用法，可以寫成步驟讓同事照著做。' },
  C: { develop: '找好一位可以問的人，並在行事曆排出每週三十分鐘的練習時間。', leverage: '您願意學也願意教，可以固定分享一個用法。' },
  D: { develop: '先列出哪些判斷一定要自己做，再記下 AI 省了多少時間。', leverage: '您說得出成效，可以把前後差別整理給主管看。' },
  E: { develop: '確認公司核准的工具，並把常用資料放到共用的位置、統一檔名。', leverage: '您找得到也整理得好資料，可以協助團隊整理共用資料夾。' },
  F: { develop: '先弄清楚哪些資料不能輸入 AI，產出交出去之前核對數字、出處與用詞。', leverage: '您有查核的習慣，可以把檢查清單分享給同事。' },
};
