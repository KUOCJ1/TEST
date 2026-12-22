import { useEffect, useRef } from 'react';
import { DOTS, MAX_SHIFT, MOBILE_DOTS } from './banyanDots';

// 榕蔭光斑：介紹頁首屏的裝飾背景（陽光穿過榕樹葉的柔邊光點）。樣式在 src/index.css 的 .banyan-*。
// 純裝飾：aria-hidden、不吃滑鼠事件、列印不出現；只動 transform 與 opacity。
// 左半邊（文字後面）放淡的，亮的放右側與邊緣；手機只留前 6 個。
export default function BanyanGlow() {
  const rootRef = useRef(null);
  const layerRef = useRef(null);

  // 首屏離開畫面或分頁切到背景時暫停。
  useEffect(() => {
    const root = rootRef.current;
    let onScreen = true;
    const apply = () => { root.dataset.paused = String(!onScreen || document.hidden); };
    const observer = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; apply(); })
      : null;
    observer?.observe(root);
    document.addEventListener('visibilitychange', apply);
    apply();
    return () => { observer?.disconnect(); document.removeEventListener('visibilitychange', apply); };
  }, []);

  // 輕微視差：只在有滑鼠的裝置、且沒有要求減少動態時。
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const pointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!pointer.matches) return undefined;
    let frame = 0;
    const shift = (x, y) => {
      layerRef.current?.style.setProperty('--px', `${x.toFixed(1)}px`);
      layerRef.current?.style.setProperty('--py', `${y.toFixed(1)}px`);
    };
    const onMove = (e) => {
      if (reduced.matches) { shift(0, 0); return; }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => shift(
        -(e.clientX / window.innerWidth - 0.5) * 2 * MAX_SHIFT,
        -(e.clientY / window.innerHeight - 0.5) * 2 * MAX_SHIFT,
      ));
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => { cancelAnimationFrame(frame); window.removeEventListener('pointermove', onMove); };
  }, []);

  return (
    <div ref={rootRef} className="banyan print:hidden" aria-hidden="true" data-testid="banyan-glow">
      <div ref={layerRef} className="banyan-layer">
        {DOTS.map(([x, y, size, color, opacity, dur, delay], i) => (
          <span
            key={`${x}-${y}`}
            className={`banyan-dot banyan-${color} ${i >= MOBILE_DOTS ? 'max-sm:hidden' : ''}`}
            style={{ left: `${x}%`, top: `${y}%`, width: size, height: size, '--o': opacity, '--dur': `${dur}s`, '--delay': `${delay}s` }}
          />
        ))}
      </div>
    </div>
  );
}
