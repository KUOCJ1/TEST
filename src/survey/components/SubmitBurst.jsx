import { useEffect } from 'react';

// 送出評測成功時的光斑散開（約 1 秒，只放一次）。純裝飾：不擋點擊、不需要關閉；
// 要求「減少動態」或列印時由 CSS 整個隱藏。
const DOTS = [
  [-38, -30, 90, 'brass.100'], [34, -34, 70, 'brand.300'], [-44, 6, 60, 'brand.200'], [42, 2, 100, 'brass.100'],
  [-26, 34, 76, 'brass.200'], [28, 30, 56, 'brand.300'], [-8, -42, 48, 'brass.200'], [10, 40, 92, 'brand.200'],
  [-20, -14, 36, 'brand.300'], [22, -12, 40, 'brass.100'], [-40, -12, 30, 'brass.200'], [38, 22, 34, 'brass.200'],
];
const COLORS = { 'brass.100': '#f8dfa6', 'brass.200': '#d4a24c', 'brand.200': '#a9d1ba', 'brand.300': '#7cb89a' };

export default function SubmitBurst({ onDone }) {
  useEffect(() => {
    const t = setTimeout(onDone, 1100);
    return () => clearTimeout(t);
  }, [onDone]);

  return (
    <div className="submit-burst print:hidden" aria-hidden="true" data-testid="submit-burst">
      {DOTS.map(([x, y, size, color]) => (
        <span key={`${x}-${y}`} style={{ '--x': `${x}vw`, '--y': `${y}vh`, '--s': `${size}px`, '--c': COLORS[color] }} />
      ))}
    </div>
  );
}
