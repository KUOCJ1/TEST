import { badgeText } from '../utils/navBadges';

// 導覽列圖示右上角的待辦數字。數字本身對螢幕閱讀器隱藏，改由按鈕的名稱說明（見 utils/navBadges.js 的 navLabel）。
export default function NavBadge({ count, className = '' }) {
  if (!count) return null;
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold leading-none text-white ring-2 ring-white ${className}`}
    >
      {badgeText(count)}
    </span>
  );
}
