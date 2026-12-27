// 獨立題組：有自己的流程與資料，不走一般題庫（不在 REGISTRY、不能當班級評量）。
// 這裡只登記名稱與類別，讓管理後台的題庫清單看得到全貌；啟用與設定在各自的地方。
export const STANDALONE_BANKS = [
  { ID: 'ai-check', NAME: '免費 AI 成熟度量表（/ai-check）', CATEGORY: 'ai', MANAGED: '公開頁，一直開放' },
  { ID: 'company-ai-maturity', NAME: '企業 AI 成熟度評測', CATEGORY: 'ai', MANAGED: '在「企業成熟度 → 設定」管理' },
  { ID: 'wpv', NAME: '職場不法侵害風險健檢（員工匿名版）', CATEGORY: 'organization', MANAGED: '由伺服器功能開關控制' },
  { ID: 'engagement', NAME: '敬業度調查', CATEGORY: 'organization', MANAGED: '由伺服器功能開關控制' },
];
