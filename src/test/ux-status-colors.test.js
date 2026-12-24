/* global process */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// UX-3：寫死的色碼不再用冷色 slate／emerald／red（與榕耀暖色底衝突，且 #94A3B8 這類不及格）；
// 導覽待辦數字不用 danger 紅（紅色專指錯誤）。
const walk = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : /\.(jsx?|css)$/.test(n) ? [p] : [];
});
const files = walk(join(process.cwd(), 'src/survey'));
const COOL = /#(0f172a|1e293b|334155|475569|64748b|94a3b8|cbd5e1|e2e8f0|f1f5f9|f8fafc)\b/i;

describe('UX-3 狀態色與寫死色碼', () => {
  it('src/survey 裡沒有寫死的冷色 slate 色碼', () => {
    const bad = files.filter((f) => COOL.test(readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
  it('待辦數字（NavBadge、WorkspaceSwitch）用新芽綠與午夜藍，不用紅色', () => {
    for (const f of ['components/NavBadge.jsx', 'components/WorkspaceSwitch.jsx']) {
      const t = readFileSync(join(process.cwd(), 'src/survey', f), 'utf8');
      expect(t).not.toMatch(/#dc2626|#b3261e|bg-red-/i);
      expect(t).toMatch(/#c3da61/i);
    }
  });
  it('分數下降不用紅色：成長走向（JourneyTimeline）', () => {
    const t = readFileSync(join(process.cwd(), 'src/survey/components/JourneyTimeline.jsx'), 'utf8');
    expect(t).not.toMatch(/text-red-/);
  });
});
