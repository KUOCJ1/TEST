/* global process */
// 檢查「已下架題庫的原文」沒有回到網站程式包或 repo（docs/RETIRE_L9D.md）。找到就以錯誤碼結束。
//
//   node scripts/check-retired-content.mjs          檢查 dist/（npm run build 會自動跑）
//   node scripts/check-retired-content.mjs --repo   檢查 repo 追蹤的檔案（CI 會跑）
//
// 這個 repo 是公開的，所以不能把要找的句子寫在這裡：retired-content-hashes.json 只存每一句的長度與雜湊，
// 用滑動視窗比對，還原不出原文。涵蓋兩份題庫 10 個字以上的題目，以及評語、等級與構面說明。
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BASE = 0x01000193;
const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 24);
const roll = (s) => { let h = 0; for (let i = 0; i < s.length; i += 1) h = (Math.imul(h, BASE) + s.charCodeAt(i)) | 0; return h; };

/** 句子 → 指紋：{ 長度: [[快速雜湊, sha256], …] } */
export function fingerprint(sentences) {
  const out = {};
  for (const s of new Set(sentences)) (out[s.length] ??= []).push([roll(s), sha(s)]);
  return out;
}

/** 打包工具可能把中文寫成 \uXXXX：先還原再比對。 */
const decode = (text) => text.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

/** 文字裡出現幾句（不重複計）。 */
export function countMatches(raw, prints) {
  const text = decode(raw);
  const found = new Set();
  for (const [len, rows] of Object.entries(prints)) {
    const n = Number(len);
    if (text.length < n) continue;
    const quick = new Map();
    for (const [r, s] of rows) quick.set(r, [...(quick.get(r) ?? []), s]);
    let pow = 1;
    for (let i = 0; i < n; i += 1) pow = Math.imul(pow, BASE);
    let h = roll(text.slice(0, n));
    for (let i = 0; ; i += 1) {
      if (quick.has(h)) {
        const s = sha(text.slice(i, i + n));
        if (quick.get(h).includes(s)) found.add(s);
      }
      if (i + n >= text.length) break;
      h = (Math.imul(h, BASE) + text.charCodeAt(i + n) - Math.imul(text.charCodeAt(i), pow)) | 0;
    }
  }
  return found.size;
}

const TEXT = /\.(m?jsx?|tsx?|css|html?|json|svg|map|txt|md|csv|xml|ya?ml|webmanifest|py|sh)$/i;
const walk = (dir) => readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const repo = process.argv.includes('--repo');
  const dist = join(root, 'dist');
  if (!repo && !existsSync(dist)) { console.error('找不到 dist/，請先執行 npm run build。'); process.exit(1); }
  const prints = JSON.parse(readFileSync(new URL('./retired-content-hashes.json', import.meta.url), 'utf8'));
  const files = (repo
    ? execFileSync('git', ['ls-files', '-z'], { cwd: root }).toString().split('\0').filter(Boolean).map((f) => join(root, f))
    : walk(dist)).filter((f) => TEXT.test(f) && existsSync(f));
  let bad = 0;
  for (const f of files) {
    const n = countMatches(readFileSync(f, 'utf8'), prints);
    if (n) { bad += 1; console.error(`  ${f.slice(root.length)}：${n} 句`); }
  }
  const total = Object.values(prints).reduce((a, r) => a + r.length, 0);
  if (bad) { console.error(`下架題庫檢查失敗：${bad} 個檔案含有已下架題庫的原文（L9D／70 題），不能發佈。見 docs/RETIRE_L9D.md。`); process.exit(1); }
  console.log(`下架題庫檢查通過（${repo ? 'repo' : 'dist'}：${files.length} 個檔案，比對 ${total} 句，0 句相符）。`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
