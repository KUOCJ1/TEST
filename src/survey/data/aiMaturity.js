// 中小企業 AI 成熟度快速評估（行銷活動 /ai-check）的題目與報告文字。
// 新撰初稿，待顧問審核；改文字不用改伺服器。題號與面向的結構要和 server/src/lib/aiMaturityItems.js 一致
// （src/test/ai-maturity.test.jsx 檢查）。對象是企業主與主管，稱呼一律用「您」。

export const SCALE = [
  { value: 1, label: '完全沒有' },
  { value: 2, label: '剛開始' },
  { value: 3, label: '部分做到' },
  { value: 4, label: '大致做到' },
  { value: 5, label: '已經很成熟' },
];

export const SIZE_OPTIONS = ['10人以下', '10–50人', '51–199人', '200人以上'];

export const DIMENSIONS = [
  {
    id: 'strategy', name: '策略與領導',
    intro: '老闆與主管對 AI 有沒有方向、有沒有投入。',
    items: [
      { id: 's1', text: '公司已經想清楚，AI 要先用來解決哪一兩個經營問題（例如降成本、搶時間、提升客戶體驗）。' },
      { id: 's2', text: '有明確的負責人在推動 AI 導入，而不是各自摸索。' },
      { id: 's3', text: '公司願意為 AI 投入固定的預算與時間（工具費、教育訓練、試行專案）。' },
    ],
    advice: '先由老闆選定一個最痛的經營問題，指定一位負責人，用 30 天做一個小試行，比一次規劃大藍圖有效。',
  },
  {
    id: 'usecases', name: '應用場景',
    intro: 'AI 已經用在哪些日常工作上。',
    items: [
      { id: 'u1', text: '同仁已經在日常工作中使用 AI（例如寫文案、整理會議紀錄、回覆客戶、做簡報）。' },
      { id: 'u2', text: '至少有一個工作流程因為 AI 而明顯省下時間或提升品質，而且說得出省了多少。' },
      { id: 'u3', text: '公司有在盤點「還有哪些重複性的工作可以交給 AI」。' },
    ],
    advice: '把每週最花時間的 5 件重複工作列出來，挑一件用 AI 做兩週，記下前後花的時間，作為擴大的依據。',
  },
  {
    id: 'data', name: '資料基礎',
    intro: 'AI 能不能拿到整理好、可信的公司資料。',
    items: [
      { id: 'd1', text: '公司的重要資料（客戶、訂單、產品、文件）大多已經電子化，而且找得到。' },
      { id: 'd2', text: '常用的文件與資料有固定的存放位置與命名方式，不是散落在個人電腦或聊天群組。' },
      { id: 'd3', text: '公司知道哪些資料是機密、不能放進外部 AI 工具。' },
    ],
    advice: '先整理一份「AI 可以用的資料」清單：產品說明、常見問答、標準作業流程，放在同一個共用資料夾，AI 才幫得上忙。',
  },
  {
    id: 'people', name: '人才與文化',
    intro: '同仁會不會用、願不願意用。',
    items: [
      { id: 'p1', text: '大部分同仁都會基本的 AI 操作，例如下指令、修改結果、查證內容。' },
      { id: 'p2', text: '公司有安排 AI 的教育訓練或分享，讓會用的人帶不會用的人。' },
      { id: 'p3', text: '同仁願意嘗試用 AI 改變做事方法，不會因為擔心被取代而抗拒。' },
    ],
    advice: '每月辦一次 30 分鐘的「AI 小技巧分享」，請已經用得好的同仁示範一個實際案例，比外部課程更能帶動風氣。',
  },
  {
    id: 'tools', name: '工具與系統',
    intro: '工具怎麼選、帳號怎麼管、能不能接上現有系統。',
    items: [
      { id: 't1', text: '公司有統一選定的 AI 工具，並提供公司帳號，而不是每個人用自己的免費帳號。' },
      { id: 't2', text: 'AI 已經和公司現有的系統或工具連在一起（例如雲端文件、客服系統、試算表）。' },
      { id: 't3', text: '選工具時會評估費用、安全性與實際效益，而不是跟著潮流換來換去。' },
    ],
    advice: '先統一一套主要的 AI 工具並開公司帳號，資料與費用都比較好管；等用出成效，再考慮串接現有系統。',
  },
  {
    id: 'governance', name: '風險與治理',
    intro: '使用規範、機密保護與品質把關。',
    items: [
      { id: 'g1', text: '公司有書面的 AI 使用規範（哪些可以用、哪些資料不能放、產出要誰確認）。' },
      { id: 'g2', text: 'AI 產出的內容在對外使用前，會經過人工查核，避免錯誤或侵權。' },
      { id: 'g3', text: '公司清楚 AI 相關的個資、著作權與客戶合約風險，並有對應的做法。' },
    ],
    advice: '用一頁紙寫下 AI 使用三原則：機密不上傳、對外內容必查核、出問題找誰。先求有，再逐步完善。',
  },
];

export const ALL_ITEMS = DIMENSIONS.flatMap((d) => d.items.map((it) => ({ ...it, dimensionId: d.id })));

export const LEVELS = {
  watch: {
    name: '觀望期', summary: '公司對 AI 還在觀察階段，多數同仁沒有實際使用。',
    next: '最划算的第一步是：選一個具體的小問題，讓一兩位同仁先用起來，累積第一個成功案例。',
  },
  trial: {
    name: '試用期', summary: '已經有人在用 AI，但多半是個人自發、零散的使用，還沒變成公司的做法。',
    next: '下一步是把零散的使用收攏：統一工具、指定負責人，挑一個流程正式試行並記錄成效。',
  },
  adopt: {
    name: '導入期', summary: 'AI 已經進入部分工作流程，開始看到效益，接下來的挑戰是擴大與管理。',
    next: '下一步是建立規範與資料基礎，讓成功經驗能複製到其他部門，同時控制風險。',
  },
  scale: {
    name: '擴展期', summary: 'AI 已經是公司營運的一部分，有規劃、有規範，也有成效。',
    next: '下一步是讓 AI 成為競爭優勢：串接系統、發展專屬應用，並持續培養內部人才。',
  },
};

/** 前端即時算簡要分數（伺服器送出時會再算一次）。與 server/src/lib/aiMaturityItems.js 相同的規則。 */
export function scoreLocally(answers) {
  if (!ALL_ITEMS.every((it) => Number.isInteger(answers[it.id]))) return null;
  const r1 = (n) => Math.round(n * 10) / 10;
  const dimensions = DIMENSIONS.map((d) => ({ id: d.id, name: d.name, average: r1(d.items.reduce((s, it) => s + answers[it.id], 0) / d.items.length) }));
  const average = r1(ALL_ITEMS.reduce((s, it) => s + answers[it.id], 0) / ALL_ITEMS.length);
  const levelId = average >= 4 ? 'scale' : average >= 3 ? 'adopt' : average >= 2 ? 'trial' : 'watch';
  return { average, score: Math.round(((average - 1) / 4) * 100), level: { id: levelId, name: LEVELS[levelId].name }, dimensions };
}

/** 報告的「建議先做的三件事」：最弱兩個面向的建議＋該等級的下一步。 */
export function topActions(result) {
  const weakest = result.weakest ?? [...result.dimensions].sort((a, b) => a.average - b.average).slice(0, 2).map((d) => d.id);
  return [
    ...weakest.map((id) => {
      const d = DIMENSIONS.find((x) => x.id === id);
      return { title: `補強「${d.name}」`, text: d.advice };
    }),
    { title: `從「${LEVELS[result.level.id].name}」往下一級`, text: LEVELS[result.level.id].next },
  ];
}
