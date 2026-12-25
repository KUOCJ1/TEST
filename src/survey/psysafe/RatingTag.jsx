import { RATING } from './psysafeText';

/** 判讀標籤：文字加底色，不只靠顏色（紅色在本站只給錯誤訊息）。 */
export default function RatingTag({ rating }) {
  return <span className="inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-semibold" style={{ background: RATING[rating].bg, color: RATING[rating].fg }}>{RATING[rating].name}</span>;
}
