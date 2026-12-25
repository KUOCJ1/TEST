import { describe, it, expect } from 'vitest';
import { countMatches, fingerprint } from '../../scripts/check-retired-content.mjs';
import hashes from '../../scripts/retired-content-hashes.json';

// 用自己編的句子測比對方法；真正的原文不在 repo，指紋檔也看不出內容。
const A = '這是一句拿來測試比對的假題目';
const B = '另外一句長度不同、也是假的範例題目文字';
const prints = fingerprint([A, B]);

describe('下架題庫原文檢查', () => {
  it('夾在程式碼中間、多次出現、寫成 \\uXXXX 都找得到', () => {
    expect(countMatches(`const q=[{id:"l1",text:"${A}"}];`, prints)).toBe(1);
    expect(countMatches(`${B}${A}${A}`, prints)).toBe(2);
    const escaped = [...A].map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`).join('');
    expect(countMatches(`x="${escaped}"`, prints)).toBe(1);
  });
  it('差一個字、太短、空字串都不算', () => {
    expect(countMatches(A.replace('假', '真'), prints)).toBe(0);
    expect(countMatches('短', prints)).toBe(0);
    expect(countMatches('', prints)).toBe(0);
  });
  it('指紋檔只有長度與雜湊，沒有原文；涵蓋兩份題庫', () => {
    const rows = Object.values(hashes).flat();
    expect(rows.length).toBeGreaterThan(200);
    for (const [quick, full] of rows) { expect(Number.isInteger(quick)).toBe(true); expect(full).toMatch(/^[0-9a-f]{24}$/); }
    expect(JSON.stringify(hashes)).not.toMatch(/[\u4e00-\u9fff]/);
  });
});
