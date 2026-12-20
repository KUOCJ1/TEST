import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * 橫向捲動區塊的左右漸層提示：還有內容被切掉的那一側會出現淡出的漸層，
 * 讓人知道「這裡可以滑」，不要看起來像分頁只有那幾個（B4-6）。
 * 純視覺提示，不攔截點擊（pointer-events-none）。
 */
export default function ScrollFade({ children, className = '' }) {
  const ref = useRef(null);
  const [edge, setEdge] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setEdge((cur) => (cur.left === left && cur.right === right ? cur : { left, right }));
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);

  return (
    <div className={`relative max-w-full ${className}`}>
      <div ref={ref} onScroll={measure} className="no-scrollbar max-w-full overflow-x-auto">{children}</div>
      <span aria-hidden="true" data-testid="scroll-fade-left"
        className={`pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-paper-50 to-transparent transition-opacity ${edge.left ? 'opacity-100' : 'opacity-0'}`} />
      <span aria-hidden="true" data-testid="scroll-fade-right"
        className={`pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-paper-50 to-transparent transition-opacity ${edge.right ? 'opacity-100' : 'opacity-0'}`} />
    </div>
  );
}
