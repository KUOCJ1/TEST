// 教練工作區的頁面（桌機與平板在左側選單、手機在底部導覽；圖示與短標籤在 navModel.js）。
// section／tab 對應班級工作區要顯示的內容；沒有的是整頁獨立內容。
export const COACH_PAGES = [
  { id: '', path: '/coach', label: '班級總覽', title: '教練後台', desc: '今天要處理的事，以及各班的進度與成績。', section: 'overview' },
  { id: 'projects', path: '/coach/projects', label: '專案', title: '專案', desc: '同一個客戶的班級與調查放在一起看進度。' },
  { id: 'sessions', path: '/coach/sessions', label: '會談', title: '會談', desc: '安排會談、記錄筆記、看會後反思。', section: 'sessions' },
  { id: 'members', path: '/coach/members', label: '報到與名單', title: '報到與名單', desc: '報到 QR Code、客戶名單、成員與邀請。', section: 'settings', tab: 'join' },
  { id: 'schedule', path: '/coach/schedule', label: '施測與提醒', title: '施測與提醒', desc: '施測時間、自動提醒與課後問卷。', section: 'settings', tab: 'schedule' },
  { id: 'assessment', path: '/coach/assessment', label: '評量設定', title: '評量設定', desc: '專屬班級、目標人數、重點構面與學習發展方式。', section: 'settings', tab: 'assessment' },
  { id: '360', path: '/coach/360', label: '360° 進度', title: '360° 進度', desc: '各受評者的他評回收狀況。' },
];
