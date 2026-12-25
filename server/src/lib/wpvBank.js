// 職場不法侵害風險健檢・員工匿名版題庫（榕耀原創草稿）。題目正本：docs/work-orders/新評量題庫_v0.1.xlsx。
// 改任何一題都要升 BANK_VERSION，升版後管理員要重新核可才能發送（docs/WPV_SURVEY.md）。
export const BANK_VERSION = '2026-12-25.draft1';
export const AXES = [
  { id: 'D1', name: '尊重的日常互動', description: '同事之間說話、開玩笑、糾正彼此時，有沒有顧及彼此的尊嚴' },
  { id: 'D2', name: '合理的管理方式', description: '主管的要求、糾正與派工，是否在業務必要且合理的範圍內' },
  { id: 'D3', name: '團隊包容', description: '有沒有人被長期排除在訊息、討論或互助之外' },
  { id: 'D4', name: '外部人員互動安全', description: '面對客戶、廠商等外部人員的辱罵或威脅時，公司有沒有保護' },
  { id: 'D5', name: '申訴管道的認知與信任', description: '知不知道向誰反映、相不相信反映會被保密與處理' },
  { id: 'D6', name: '組織回應與不報復', description: '公司有沒有說清楚界線、主管會不會出面、反映的人會不會被差別對待' },
];
export const NA_LABEL = '我的工作很少接觸外部人員';
// reverse：反向題（計分時用 6 減）；na：可以選「我的工作很少接觸外部人員」，選了不計入該構面。
export const ITEMS = [
  { id: 'D1-1', axis: 'D1', text: '我們單位的人在意見不同時，仍會用對方能接受的語氣說話。' },
  { id: 'D1-2', axis: 'D1', text: '在這裡開玩笑時，大家會留意不拿別人的外表、出身或私事當笑點。' },
  { id: 'D1-3', axis: 'D1', text: '有人在群組或會議上被講得很難堪時，通常會有人出來緩和。' },
  { id: 'D1-4', axis: 'D1', text: '這裡的人會在背後拿特定同事的事說笑或傳話。', reverse: true },
  { id: 'D1-5', axis: 'D1', text: '新進或外籍同事在這裡受到的對待，和其他人差不多。' },
  { id: 'D2-1', axis: 'D2', text: '主管交辦工作時，會講清楚要什麼、什麼時候要。' },
  { id: 'D2-2', axis: 'D2', text: '工作做錯時，主管會指出哪裡要改，而不是只罵人。' },
  { id: 'D2-3', axis: 'D2', text: '主管需要嚴格要求時，多半會私下講，不會當著整個單位的面。' },
  { id: 'D2-4', axis: 'D2', text: '困難或吃力的工作，在單位裡大致輪流分配，不會一直落在同一個人身上。' },
  { id: 'D2-5', axis: 'D2', text: '在這裡，有人跟主管意見不合之後，就被刻意刁難或冷落。', reverse: true },
  { id: 'D3-1', axis: 'D3', text: '單位裡沒有人被長期排除在聚餐、群組或工作討論之外。' },
  { id: 'D3-2', axis: 'D3', text: '有人加入或調來時，大家會讓他知道工作上需要知道的事。' },
  { id: 'D3-3', axis: 'D3', text: '同事遇到困難時，單位裡有人願意幫忙，不分親疏。' },
  { id: 'D3-4', axis: 'D3', text: '單位裡有小圈圈，不在圈內的人做事明顯比較吃虧。', reverse: true },
  { id: 'D4-1', axis: 'D4', text: '遇到客戶或廠商辱罵時，我知道可以先離開現場或請主管接手。', na: true },
  { id: 'D4-2', axis: 'D4', text: '主管會站在同仁這邊處理外部人員的無理要求，而不是要同仁自己忍下來。', na: true },
  { id: 'D4-3', axis: 'D4', text: '需要面對客戶或外部人員的工作，公司有基本的安全安排（例如兩人同行、通報方式）。', na: true },
  { id: 'D4-4', axis: 'D4', text: '被客戶罵到很難受，在這裡也只能自己吞下去。', reverse: true, na: true },
  { id: 'D5-1', axis: 'D5', text: '我知道公司受理職場霸凌或不當對待反映的管道在哪裡。' },
  { id: 'D5-2', axis: 'D5', text: '我知道除了直屬主管，還可以向誰反映。' },
  { id: 'D5-3', axis: 'D5', text: '如果我需要反映，我相信內容會被保密，不會傳開。' },
  { id: 'D5-4', axis: 'D5', text: '我相信反映之後，公司會認真處理，而不是不了了之。' },
  { id: 'D5-5', axis: 'D5', text: '在這裡反映這類事情，反而可能被貼上麻煩人物的標籤。', reverse: true },
  { id: 'D6-1', axis: 'D6', text: '公司曾用明確的方式（例如公告、訓練、會議）讓大家知道哪些行為不被接受。' },
  { id: 'D6-2', axis: 'D6', text: '主管聽到有人被不當對待時，會出面處理，而不是當作沒聽到。' },
  { id: 'D6-3', axis: 'D6', text: '據我所知，在這裡反映過問題的同事，之後沒有因此被差別對待。' },
  { id: 'D6-4', axis: 'D6', text: '被反映的行為如果屬實，公司會處理，不會因為對方業績好或資深就放過。' },
  { id: 'D6-5', axis: 'D6', text: '公司對職場的不當對待，多半是出事之後才處理。', reverse: true },
];
// 經歷題：不計入保護分數，只存、只顯示全公司層級。
export const FREQUENCY = ['從未', '一兩次', '大約每月', '大約每週', '幾乎每天'];
export const SKIP_LABEL = '不想回答';
export const EXPERIENCE = [
  { id: 'X1', text: '我曾在工作中被當眾用貶低或羞辱的話對待。' },
  { id: 'X2', text: '我曾被刻意排除在工作需要的訊息、會議或群組之外。' },
  { id: 'X3', text: '我曾被持續分派明顯不合理的工作量或期限，而同單位其他人沒有。' },
  { id: 'X4', text: '我曾在工作中被言語威脅，或被拿考績、調職、排班來要脅。' },
  { id: 'X5', text: '我曾在工作中被客戶、廠商或其他外部人員辱罵、威脅或肢體冒犯。' },
  { id: 'X6', text: '我曾看到同事受到上面其中一種對待。' },
];
export const SOURCE = {
  id: 'X7',
  text: '上面這些情況，主要來自哪裡？',
  options: [{ id: 'manager', label: '主管' }, { id: 'peer', label: '同事' }, { id: 'subordinate', label: '部屬' }, { id: 'external', label: '外部人員' }, { id: 'skip', label: SKIP_LABEL }],
};
export const OPEN_QUESTIONS = [
  { id: 'O1', text: '如果公司只能先改一件事，讓大家在工作上更被尊重，你建議是什麼？（請不要寫任何人的名字或可以認出是誰的事件）' },
];
export const currentBank = () => ({ version: BANK_VERSION, axes: AXES, items: ITEMS, naLabel: NA_LABEL, experience: EXPERIENCE, frequency: FREQUENCY, skipLabel: SKIP_LABEL, source: SOURCE, open: OPEN_QUESTIONS });
