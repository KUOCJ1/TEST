/* global process */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// UX-1：互動元件的邊框與焦點對比，直接從 CSS 變數算（改 token 時測試會擋住不達標的值）。
const root = process.cwd();
const light = readFileSync(join(root, 'src/index.css'), 'utf8');
const dark = readFileSync(join(root, 'src/styles/dark.css'), 'utf8');

const lum = (hex) => {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const token = (css, name) => {
  const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!m) throw new Error(`找不到 --${name}`);
  return m[1];
};

describe('UX-1 互動元件對比', () => {
  const pageLight = ['#fbf7ef', '#ffffff'];
  const surfacesDark = ['#14201b', '#1b2a24', '#17241f'];

  it('亮底：操作元件邊框與焦點外框對頁面與卡片底都 ≥ 3:1', () => {
    for (const name of ['border-strong', 'focus']) {
      for (const bg of pageLight) expect(ratio(token(light, name), bg), `${name} on ${bg}`).toBeGreaterThanOrEqual(3);
    }
  });
  it('亮底：容器邊界（--border）至少 1.8:1，不低於榕耀的 1.94', () => {
    for (const bg of pageLight) expect(ratio(token(light, 'border'), bg)).toBeGreaterThanOrEqual(1.8);
  });
  it('深色：操作元件邊框與焦點外框對各種深色底都 ≥ 3:1', () => {
    for (const name of ['border-strong', 'focus']) {
      for (const bg of surfacesDark) expect(ratio(token(dark, name), bg), `${name} on ${bg}`).toBeGreaterThanOrEqual(3);
    }
  });
  it('焦點樣式只由全域規則接管：元件不再自訂半透明 focus ring', () => {
    expect(light).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--focus\)/);
    expect(light).not.toMatch(/focus-visible:ring-ink-700\/25/);
    expect(light).not.toMatch(/focus:ring-ink-700\/15/);
  });
});
