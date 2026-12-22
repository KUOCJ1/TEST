import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import BanyanGlow from '../survey/marketing/BanyanGlow';
import { DOTS, MAX_SHIFT } from '../survey/marketing/banyanDots';

describe('榕蔭光斑（介紹頁首屏裝飾）', () => {
  it('純裝飾：螢幕閱讀器略過、列印不出現', () => {
    render(<BanyanGlow />);
    const root = screen.getByTestId('banyan-glow');
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(root.className).toContain('print:hidden');
  });

  it('桌機最多 14 個、手機最多 6 個，尺寸、透明度、週期在需求範圍內', () => {
    render(<BanyanGlow />);
    const dots = [...screen.getByTestId('banyan-glow').querySelectorAll('.banyan-dot')];
    expect(dots.length).toBeLessThanOrEqual(14);
    expect(dots.filter((d) => !d.className.includes('max-sm:hidden')).length).toBeLessThanOrEqual(6);
    DOTS.forEach(([, , size, , opacity, duration]) => {
      expect(size).toBeGreaterThanOrEqual(40);
      expect(size).toBeLessThanOrEqual(280);
      expect(opacity).toBeGreaterThanOrEqual(0.15);
      expect(opacity).toBeLessThanOrEqual(0.45);
      expect(duration).toBeGreaterThanOrEqual(18);
      expect(duration).toBeLessThanOrEqual(40);
    });
    expect(MAX_SHIFT).toBeLessThanOrEqual(16);
  });
});
