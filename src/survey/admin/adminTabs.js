// 管理後台的分頁與分組。管理後台本身與左側選單（AppShell → SideNav）共用。
// 分頁名稱依「你要看什麼／做什麼」命名；hint 顯示在分頁列下方，說明這一頁的用途。
// 「班級分析」是選一個班看那一班；「各評量統計」是依評量看所有填答者的整體（原名「快速分析」「數據分析」）。
export const ADMIN_TABS = [
  { id: 'home', label: '工作台', hint: '今天要處理什麼：新名單與到期的聯繫、可結案的班、寄信與備份是否正常、管理員帳號的安全設定。' },
  { id: 'quickAnalysis', label: '班級分析', hint: '選一個班級，看這一班的分數、強弱項與每位成員。' },
  { id: 'analytics', label: '各評量統計', hint: '選一份評量，看所有填答者的整體分佈、趨勢與明細（可匯出 CSV）。' },
  { id: 'users', label: '用戶管理', hint: '調整角色、停用帳號、產生重設密碼連結。' },
  { id: 'groups', label: '班別與發佈', hint: '管理所有班別的負責教練、施測期間，並發佈成果。（評量要不要對學員開放，在「題庫啟用狀態」區塊。）' },
  { id: 'leads', label: '名單', hint: '活動名單（/ai-check 快速評估）與企業評測「同意顧問聯繫」的人，一家公司一列：狀態、下次聯繫日、備註，可匯出 CSV。' },
  { id: 'companyMaturity', label: '企業成熟度', hint: '「企業 AI 成熟度評測」的作答：面談預備單與面談紀錄、等級切點與追問規則設定。顧問聯繫名單已併入「名單」。只有管理員看得到。' },
  { id: 'templates', label: '專案範本', hint: '客戶專案開班用的固定組合（評量、附加課後問卷、專屬班級）。教練開班選範本，評量就鎖定，不會選錯。' },
  { id: 'content', label: '題庫內容', hint: '修改題目、構面與評語的文字（草稿、預覽、發佈、還原）；不影響計分。' },
  { id: 'import', label: '批次上傳', hint: '用 CSV 匯入既有的作答與 360° 評分資料。' },
  { id: 'reveal', label: '身分還原', hint: '嚴格隱私評量（領導力羅盤）的評分者身分，只有管理員能查，必須填理由並留下稽核紀錄。' },
  { id: 'audit', label: '稽核紀錄', hint: '敏感操作的永久紀錄：還原評分者身分、刪班、調整成員、評語等（只讀）。' },
  { id: 'operator', label: 'AI 營運員', hint: '讓 Claude 透過專用金鑰代管建班、設定與匯出：產生與撤銷金鑰、核准需要確認的操作、看最近活動。' },
  { id: 'system', label: '系統狀態', hint: '版本、外部服務連線、寄信設定與伺服器看到的 IP。' },
];

// 分頁分成四組（D2）：桌機左側分組選單、手機下拉（optgroup）。同一組的功能放在一起，不用在 13 個橫排分頁裡找。
export const ADMIN_GROUPS = [
  { id: 'ops', label: '營運', tabs: ['home', 'quickAnalysis', 'groups', 'templates'] },
  { id: 'lists', label: '名單', tabs: ['leads', 'companyMaturity'] },
  { id: 'data', label: '題庫與資料', tabs: ['analytics', 'content', 'import'] },
  { id: 'security', label: '帳號與安全', tabs: ['users', 'operator', 'reveal', 'audit', 'system'] },
];

// 左側選單的子項目：「工作台」就是上層的「管理後台」，不重複列。
export const ADMIN_NAV_CHILDREN = ADMIN_GROUPS.flatMap((g) => g.tabs.filter((id) => id !== 'home')
  .map((id, i) => ({ path: `/admin?tab=${id}`, label: ADMIN_TABS.find((t) => t.id === id).label, ...(i === 0 && { group: g.label }) })));
