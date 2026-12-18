import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// UX 規範：襯線標題只給官網、登入／政策頁與報告敘事；操作介面（學員端、教練、管理後台）一律無襯線。
const ALLOW = /(marketing[\\/]|LandingPage|auth[\\/]LoginPage|auth[\\/]ResetPasswordPage|legal[\\/]|ConsentGate|ProfileGate|DeletionPendingGate|ResultPanel|NarrativeReport|GroupNarrativeReport|printable|Printable|ThreeSixtyReport|compass[\\/]|succession[\\/])/;
function walk(d, out = []) {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.jsx')) out.push(p);
  }
  return out;
}

describe('襯線標題只在允許的頁面使用', () => {
  it('操作介面不得出現 font-serif／font-display', () => {
    const bad = walk('src/survey')
      .filter((f) => !ALLOW.test(f))
      .filter((f) => /\bfont-(serif|display)\b/.test(readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
});
