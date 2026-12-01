import { badgeText } from '../utils/navBadges';

// 導覽列圖示右上角的待辦數字。數字本身對螢幕閱讀器隱藏，改由按鈕的名稱說明（見 utils/navBadges.js 的 navLabel）。
export default function NavBadge({ count, className = '' }) {
  if (!count) return null;
  return (
    <span
      aria-hidden="true"
      // 固定用鮮紅色（行內樣式）：專案的紅色系被品牌色調過、偏暗褐，當提醒不夠醒目。白字對比 4.8:1。
      style={{ background: '#dc2626', color: '#ffffff' }}
      className={`pointer-events-none absolute flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-xs font-bold leading-none shadow-sm ring-2 ring-white ${className}`}
    >
      {badgeText(count)}
    </span>
  );
}
