// 職場霸凌防治：主管處理準備度自評（WO-05，docs/WPV_SURVEY.md）。主管本人記名自評，課前課後各做一次。
// 情境判讀（6 題）的題目、答案與理由都不在這裡：由伺服器提供，預設鎖住（server/src/lib/wpvLeader.js）。
export const ID = 'wpv-leader';
export const CATEGORY = 'organization'; // 類別見 categories.js
export const ITEM_VERSION = '2026-12-25';
export const NAME = '職場霸凌防治：主管處理準備度自評';
export const NAME_EN = 'Workplace Bullying Response Readiness (Leaders)';
export const ABBR = '霸凌防治';
export const DESCRIPTION = '5 構面、21 題，看遇到部屬反映時準備好了沒';
export const SUPPORTS_360 = false;
export const PAGINATE = false;
export const REPORT = 'focus'; // 以構面為主的報告（components/focus/）
export const HEADLINE = 'dimensions';
export const HAS_SCENARIOS = true;
export const LIBRARY_HIDDEN = true; // 還沒對外開放：不放首頁的評測工具庫；開放時拿掉這行並補 marketing/assessmentSummary.js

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
    id: 'L1', index: 1, name: '分得清', subtitle: '分得清', color: '#2b6cb0', description: '分辨合理要求、灰色地帶與可能構成霸凌的行為',
    questions: [
      { id: 'L1-1', text: '我能說出合理的工作要求和職場霸凌之間，最主要的幾個判斷差別。', reversed: false },
      { id: 'L1-2', text: '部屬說我太嚴時，我會回頭檢查自己的方式和場合，不只檢查出發點。', reversed: false },
      { id: 'L1-3', text: '我知道就算只發生一次，情節嚴重的行為也可能構成問題。', reversed: false },
      { id: 'L1-4', text: '只要出發點是為了品質或交期，說話重一點都不算越線。', reversed: true },
    ],
  },
  {
    id: 'L2', index: 2, name: '接得住', subtitle: '接得住', color: '#2f855a', description: '部屬來反映時，完成一段不評斷、只記事實的初次談話',
    questions: [
      { id: 'L2-1', text: '部屬來反映被不當對待時，我會先把話聽完，不急著判斷誰對誰錯。', reversed: false },
      { id: 'L2-2', text: '我知道初次談話要問清楚發生的事實、對方的感受，以及他希望怎麼處理。', reversed: false },
      { id: 'L2-3', text: '我能把談話內容寫成只有事實、不加評論的紀錄。', reversed: false },
      { id: 'L2-4', text: '部屬說「我只是跟你講，你不要說出去」時，我知道該怎麼回應，而不是直接答應保密。', reversed: false },
      { id: 'L2-5', text: '部屬沒有正式申訴的事，我通常先當作沒聽到，等他真的提出再說。', reversed: true },
    ],
  },
  {
    id: 'L3', index: 3, name: '轉得對', subtitle: '轉得對', color: '#b7791f', description: '知道自己做到哪一步、何時交給公司正式管道',
    questions: [
      { id: 'L3-1', text: '我說得出公司受理職場霸凌反映的窗口或管道。', reversed: false },
      { id: 'L3-2', text: '我知道哪些事我該做，哪些事要交給公司的正式流程，不由我自己調查。', reversed: false },
      { id: 'L3-3', text: '接到反映之後，我知道要在多久之內把事情交給負責的窗口。', reversed: false },
      { id: 'L3-4', text: '遇到這類事情，我傾向先私下把雙方找來談開，不必驚動人資。', reversed: true },
    ],
  },
  {
    id: 'L4', index: 4, name: '帶得回', subtitle: '帶得回', color: '#805ad5', description: '處理期間與事後，保護當事人並把團隊帶回正常',
    questions: [
      { id: 'L4-1', text: '我知道處理期間要怎麼安排工作，避免反映的人和被反映的人再起衝突。', reversed: false },
      { id: 'L4-2', text: '我會留意不讓團隊裡出現猜測是誰去反映的議論。', reversed: false },
      { id: 'L4-3', text: '如果被反映的是我自己，我知道第一時間該做和不該做的事。', reversed: false },
      { id: 'L4-4', text: '如果有部屬反映我，我會想知道是誰，好當面把話說清楚。', reversed: true },
    ],
  },
  {
    id: 'L5', index: 5, name: '日常自我覺察', subtitle: '日常自我覺察', color: '#2c7a7b', description: '自己的日常管理方式，有沒有可能讓部屬受傷',
    questions: [
      { id: 'L5-1', text: '過去一個月，我糾正部屬時，多半是私下講。', reversed: false },
      { id: 'L5-2', text: '交辦困難的工作時，我會留意不要老是落在同一個人身上。', reversed: false },
      { id: 'L5-3', text: '我能舉出一句自己常講、但可能讓部屬不舒服的話。', reversed: false },
      { id: 'L5-4', text: '壓力大的時候，我說話容易變得很衝。', reversed: true },
    ],
  },
];
export const ALL_QUESTIONS = DIMENSIONS.flatMap((d) => d.questions);
export const TOTAL_QUESTIONS = ALL_QUESTIONS.length;
export const MIN_SCORE = TOTAL_QUESTIONS * SCALE_MIN;
export const MAX_SCORE = TOTAL_QUESTIONS * SCALE_MAX;

// 等級看構面平均（需要補強 <3.0、基本具備 3.0–3.9、熟練 ≥4.0）。總分級距是同一組切點換算，只給班級分布用，不在個人報告當主角。
export const LEVELS = [
  { id: 'build', min: 21, max: 62, badge: '需要補強', badgeEn: 'Building', color: '#b7791f', desc: '還有幾個步驟不熟，先把流程走過一遍。', advice: '先弄清楚公司的受理窗口與交接時限，再練一次初次談話。' },
  { id: 'basic', min: 63, max: 83, badge: '基本具備', badgeEn: 'Basic', color: '#2b6cb0', desc: '大方向知道，細節還要練。', advice: '挑最弱的構面，用一個假設情境從頭走到交接。' },
  { id: 'skilled', min: 84, max: 105, badge: '熟練', badgeEn: 'Skilled', color: '#2f855a', desc: '知道每一步該做什麼，也留意自己的方式。', advice: '把做法教給其他主管，並定期確認流程有沒有更新。' },
];
export function dimensionRating(average) {
  const v = Number(average.toFixed(1));
  if (v >= 4) return { label: '熟練', tone: 'good' };
  if (v >= 3) return { label: '基本具備', tone: 'mid' };
  return { label: '需要補強', tone: 'low' };
}

export const DIMENSION_ADVICE = {
  L1: { develop: '把「目的、方式、場合、次數、對象是不是只有他」當成固定的五個檢查點，遇到灰色的情況先了解再判斷。', leverage: '您分得出界線，可以帶著其他主管用工作上的例子討論。' },
  L2: { develop: '先練把話聽完，再補問事實、感受與期待；談完只記時間、地點、誰、說了什麼。', leverage: '您接得住部屬的反映，可以示範一次初次談話給其他主管看。' },
  L3: { develop: '先查清楚公司的受理窗口、交接時限與自己不該做的事，寫成一張卡放手邊。', leverage: '您知道何時交給正式流程，可以協助團隊認識這些管道。' },
  L4: { develop: '先想好處理期間的工作怎麼分開安排，以及聽到猜測或議論時要說的一句話。', leverage: '您能穩住團隊，可以把安排的做法整理給其他主管參考。' },
  L5: { develop: '每週回想一次自己糾正人的場合與用詞，請一位信任的人告訴您哪一句話不舒服。', leverage: '您會留意自己的方式，請繼續固定請人回饋。' },
};

export const CARDS = {
  title: '接案五步、五不',
  groups: [
    { title: '五步', items: [['停', '放下手邊的事，找一個安靜、不被打斷的地方。'], ['聽', '先聽完，不急著判斷誰對誰錯。'], ['記', '只記事實：時間、地點、誰、說了什麼、做了什麼。'], ['轉', '在公司規定的時間內，交給負責受理的窗口。'], ['護', '安排好處理期間的工作，留意當事人有沒有被差別對待。']] },
    { title: '五不', items: [['不壓', '不勸對方算了，也不要求他先別說。'], ['不查', '不自己展開調查，交給正式流程。'], ['不傳', '不告訴不需要知道的人。'], ['不對質', '不把雙方找來當面說清楚。'], ['不報復', '不因為有人反映，就改變他的考績、排班或工作。']] },
  ],
};

/** 教練版班級報告：最弱構面對應的課程單元。 */
export const COURSE_UNITS = {
  L1: '分得清：合理要求、灰色地帶與可能構成霸凌的判斷練習',
  L2: '接得住：初次談話的演練與事實紀錄',
  L3: '轉得對：公司的受理管道、時限與主管的界線',
  L4: '帶得回：處理期間的工作安排與團隊恢復',
  L5: '日常自我覺察：糾正與派工方式的自我檢查',
};
