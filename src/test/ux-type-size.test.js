/* global process */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// UX-4：榕耀最小字級是 12px（caption）。畫面元件不得再用 text-[9px]／[10px]／[11px]；
// 按鈕字級是 14px（.btn-sm 也一樣）；觸控裝置（粗略指標）在平板寬度也要有 44px 最小可點範圍。
const walk = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : /\.jsx$/.test(n) ? [p] : [];
});
const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8');

describe('UX-4 字級與觸控', () => {
  it('src/survey 的元件沒有 9 至 11px 的字級', () => {
    const bad = walk(join(process.cwd(), 'src/survey')).filter((f) => /text-\[(9|10|11)px\]/.test(readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
  it('.btn-sm 的字級是 text-sm（14px），不是 text-xs', () => {
    expect(css).toMatch(/\.btn-sm\s*\{[^}]*text-sm/);
    expect(css).not.toMatch(/\.btn-sm\s*\{[^}]*text-xs/);
  });
  it('平板以上的觸控裝置有 44px 最小可點範圍', () => {
    expect(css).toMatch(/@media \(pointer: coarse\) and \(min-width: 640px\)[\s\S]*min-height: 44px/);
  });
});
