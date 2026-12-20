import { dimLabel } from './dimensionLabel.js';

// A4 列印雷達圖的標籤字級：14px × 0.75 ＝ 10.5pt，不小於 10pt。
// viewBox 以 1:1 顯示（欄寬 ≥ printRadarWidth），字級才是實際大小。
export const PRINT_LABEL_FONT = 14;

/** 左右留白：依最長的中文構面名計算（中文字寬約等於字級），再留 8px 避免貼邊。 */
export function printPadX(dimensions) {
  const longest = Math.max(1, ...dimensions.map((d) => [...dimLabel(d)].length));
  return longest * PRINT_LABEL_FONT + 8;
}

/** printLabels 模式下雷達圖的顯示寬度（px）；欄寬要不小於它，字級才不會被縮小。 */
export function printRadarWidth(dimensions, size = 180) {
  return size + printPadX(dimensions) * 2;
}
