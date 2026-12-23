import { useEffect, useRef, useState } from 'react';

// 介紹頁「一個完整的發展循環」：四步驟之間的連線，捲到畫面時畫一次，之後靜止。
export default function StepsFlow({ steps }) {
  const ref = useRef(null);
  const [drawn, setDrawn] = useState(() => typeof IntersectionObserver !== 'function');

  useEffect(() => {
    if (drawn) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setDrawn(true);
      observer.disconnect();
    }, { threshold: 0.35 });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [drawn]);

  return (
    <div ref={ref} data-drawn={drawn} data-testid="steps-flow" className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
      {steps.map(({ step, title, desc }, i) => (
        <div key={step} className={`flex flex-col gap-3 ${i % 2 === 1 ? 'step-row-end' : ''}`}>
          <div className="relative">
            <div className="font-serif flex h-12 w-12 items-center justify-center rounded-sm bg-ink-700 text-base font-semibold text-paper-50">
              {step}
            </div>
            {i < steps.length - 1 && <span className="step-link" style={{ '--i': i }} aria-hidden="true" />}
          </div>
          <h3 className="font-serif text-lg font-bold text-ink-700">{title}</h3>
          <p className="text-sm leading-relaxed text-ink-100">{desc}</p>
        </div>
      ))}
    </div>
  );
}
