import { describe, it, expect } from 'vitest';
import { hasAnswerKey, hasScenarioText } from '../../scripts/check-scenario-key.mjs';
import { CHOICES, SCENARIOS } from '../../server/src/lib/wpvLeader.js';

// 樣本在執行時組出來（題號與選項都隨機），檔案裡不會出現任何像答案的寫法。
const id = SCENARIOS[Math.floor(Math.random() * 6)].id; const c = CHOICES[Math.floor(Math.random() * 3)];
describe('情境判讀的答案鍵檢查', () => {
  it('認得常見的寫法', () => {
    for (const t of [`${id}: '${c.id}'`, `"${id}":{"answer":"${c.id}"}`, `${id} → ${c.label}`, `| ${id} | ${c.label} |`, `${id}：${c.label}`]) expect(hasAnswerKey(t), t).toBe(true);
  });
  it('題目、選項清單、題號本身不算', () => {
    for (const t of [`${id} 的答案由管理員輸入`, CHOICES.map((x) => x.label).join('／'), `{ id: '${id}', text: '${c.label}' }`]) expect(hasAnswerKey(t), t).toBe(false);
    expect(hasScenarioText(SCENARIOS[0].text)).toBe(true); expect(hasScenarioText('沒有題目')).toBe(false);
  });
});
