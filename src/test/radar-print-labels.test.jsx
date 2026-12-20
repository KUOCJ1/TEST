import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import RadarChart from '../survey/components/RadarChart.jsx';
import { PRINT_LABEL_FONT, printPadX, printRadarWidth } from '../survey/utils/radarPrint.js';

const dims = [
  { id: 'a', name: '溝通', subtitle: 'Communication', percent: 62, color: '#8a6a2f' },
  { id: 'b', name: '思辨與決策', subtitle: 'Decision Making', percent: 48, color: '#276b42' },
  { id: 'c', name: '領導影響力', subtitle: 'Leadership Influence', percent: 71, color: '#2563eb' },
  { id: 'd', name: '任務管理', subtitle: 'Task Management', percent: 55, color: '#7c3aed' },
  { id: 'e', name: '建立關係', subtitle: 'Relationships', percent: 80, color: '#b45309' },
  { id: 'f', name: '人才發展', subtitle: 'Talent Development', percent: 66, color: '#0f766e' },
];

describe('客戶版班級報告雷達圖（A4 列印字級）', () => {
  it('列印字級至少 10pt（14px × 0.75 ＝ 10.5pt）', () => {
    expect(PRINT_LABEL_FONT * 0.75).toBeGreaterThanOrEqual(10);
  });

  it('標籤用 14px、viewBox 寬度 ＝ 顯示寬度（1:1，字級不會被縮小）', () => {
    const { container } = render(<RadarChart dimensions={dims} size={180} printLabels />);
    const svg = container.querySelector('svg');
    const [, , w] = svg.getAttribute('viewBox').split(' ').map(Number);
    expect(w).toBe(printRadarWidth(dims));
    expect(svg.style.maxWidth).toBe(`${w}px`);
    const texts = [...svg.querySelectorAll('text')];
    expect(texts.length).toBe(dims.length * 2); // 構面名＋百分比
    for (const t of texts) expect(Number(t.getAttribute('font-size'))).toBe(14);
  });

  it('列印版一律中文構面名；英文名不出現在圖上', () => {
    const { container } = render(<RadarChart dimensions={dims} size={180} printLabels />);
    const visible = [...container.querySelectorAll('svg text')].map((t) => t.textContent).join('|');
    expect(visible).toContain('溝通');
    expect(visible).toContain('思辨與決策');
    expect(visible).not.toMatch(/Communication|Decision/);
  });

  it('留白依最長的中文名稱計算，名稱不會被 viewBox 裁切', () => {
    expect(printPadX(dims)).toBe(5 * PRINT_LABEL_FONT + 8);
    const longer = [...dims, { id: 'g', name: '組織策略與變革領導', subtitle: 'X', percent: 50, color: '#000' }];
    expect(printPadX(longer)).toBeGreaterThan(printPadX(dims));
  });

  it('沒開 printLabels 時維持原本的版面（字級 11、留白 130）', () => {
    const { container } = render(<RadarChart dimensions={dims} size={260} zhLabels />);
    const svg = container.querySelector('svg');
    expect(svg.getAttribute('viewBox')).toBe('-130 -40 520 340');
    expect(svg.querySelector('text').getAttribute('font-size')).toBe('11');
  });
});
