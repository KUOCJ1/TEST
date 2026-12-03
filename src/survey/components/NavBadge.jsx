import { badgeText } from '../utils/navBadges';

// 導覽列圖示右上角的待辦數字。數字本身對螢幕閱讀器隱藏，改由按鈕的名稱說明（見 utils/navBadges.js 的 navLabel）。
export default function NavBadge({ count, className = '' }) {
  if (!count) return null;
  return (
    <span
      aria-hidden="true"
      // 榕耀「新芽綠」是小面積焦點色；紅色（danger）專指錯誤，待辦數字不是錯誤。午夜藍字對比 10.77:1。
      style={{ background: '#c3da61', color: '#101f2d' }}
      className={`pointer-events-none absolute flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-xs font-bold leading-none shadow-sm ring-2 ring-paper-100 ${className}`}
    >
      {badgeText(count)}
    </span>
  );
}
