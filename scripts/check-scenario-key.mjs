/* global process */
// 檢查情境判讀的「題目」沒有進前端程式包、「答案鍵」沒有進前端程式包或 repo（docs/WPV_SURVEY.md）。找到就以錯誤碼結束。
//
//   node scripts/check-scenario-key.mjs          檢查 dist/（npm run build 會自動跑）
//   node scripts/check-scenario-key.mjs --repo   檢查 repo 追蹤的檔案（CI 會跑）
//
// 答案只存在資料庫，這裡不知道答案是什麼，所以檢查的是「寫法」：題號 S1–S6 旁邊直接配上選項代號或選項文字。
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CHOICES, SCENARIOS } from '../server/src/lib/wpvLeader.js';

const decode = (t) => t.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const VALUE = CHOICES.flatMap((c) => [c.id, c.label]).join('|');
// S1: 'x'、"S1": { answer: 'x' }、S1 → x、| S1 | x |
const KEY = new RegExp(`\\bS[1-6]\\b["'\\]]?\\s*(?:[:=→|｜：]|->|=>)\\s*(?:\\{\\s*)?(?:["']?(?:answer|答案|正解)["']?\\s*[:：=]\\s*)?["'「]?(?:${VALUE})`);
export const hasAnswerKey = (text) => KEY.test(decode(text));
export const hasScenarioText = (text) => { const t = decode(text); return SCENARIOS.some((s) => t.includes(s.text)); };

const TEXT = /\.(m?jsx?|tsx?|css|html?|json|svg|map|txt|md|csv|xml|ya?ml|webmanifest|py|sh)$/i;
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
function main() {
  const root = fileURLToPath(new URL('..', import.meta.url)); const repo = process.argv.includes('--repo'); const dist = join(root, 'dist');
  if (!repo && !existsSync(dist)) { console.error('找不到 dist/，請先執行 npm run build。'); process.exit(1); }
  const files = (repo ? execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean).map((f) => join(root, f)).filter(existsSync) : walk(dist)).filter((f) => TEXT.test(f));
  const bad = files.filter((f) => { const t = readFileSync(f, 'utf8'); return hasAnswerKey(t) || (!repo && hasScenarioText(t)); });
  if (bad.length) { console.error(`情境判讀的題目或答案不應該出現在這些檔案（只列檔名）：\n${bad.map((f) => `  ${f.slice(root.length)}`).join('\n')}`); process.exit(1); }
  console.log(`情境判讀檢查通過：${repo ? 'repo' : 'dist'} 的 ${files.length} 個檔案都沒有答案鍵${repo ? '' : '與題目'}。`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
