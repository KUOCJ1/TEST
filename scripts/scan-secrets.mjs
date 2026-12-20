// 機密掃描：repo 是公開的，這是「金鑰不小心被提交」的最後一道防線。CI 與本機測試都會跑。
//
// 檢查被 git 追蹤的所有文字檔，符合下列任一項就失敗：
//   1. AI 營運員金鑰格式（aiop_ ＋ 8 碼 ＋ _ ＋ 43 字元）；
//   2. OpenRouter 金鑰（sk-or-v1-…）、私鑰區塊（-----BEGIN … PRIVATE KEY-----）；
//   3. 環境變數賦值 JWT_SECRET／ADMIN_PASSWORD／OPENROUTER_API_KEY／TOTP_ENC_KEY／SMTP_PASS／LINE_*／GOOGLE_CLIENT_SECRET
//      等等，而且值看起來是真的（不是範例、佔位字、空白或變數引用）。
// 測試用的金鑰一律在測試執行時產生，不要寫死在檔案裡。
// 用法：node scripts/scan-secrets.mjs（掃 git ls-files）；失敗時印出檔案與行號（不印出疑似機密的完整內容）。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PATTERNS = [
  { id: 'operator-key', re: /aiop_[a-z0-9]{8}_[A-Za-z0-9_-]{43}/ },
  { id: 'openrouter-key', re: /sk-or-v1-[0-9a-f]{20,}/i },
  { id: 'private-key', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/ },
  { id: 'github-token', re: /\b(?:ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}\b/ },
];

const ENV_NAMES = 'JWT_SECRET|ADMIN_PASSWORD|OPENROUTER_API_KEY|TOTP_ENC_KEY|SMTP_PASS|SMTP_PASSWORD|LINE_CHANNEL_SECRET|LINE_CHANNEL_ACCESS_TOKEN|GOOGLE_CLIENT_SECRET|TEST_DATA_KEY|DB_PASSWORD';
const ENV_RE = new RegExp(`^\\s*(?:export\\s+)?(${ENV_NAMES})\\s*[:=]\\s*["']?([^\\s"'#]+)`, 'i');
// 佔位字、範例、變數引用、文件裡的說明：這些不是真的機密。
const PLACEHOLDER = /(change|your|example|placeholder|xxx|\.\.\.|<|>|\$\{|\$\(|process\.env|env\.|test-secret|dummy|fake|secret-please|請|隨機|長字串|randomhex|openssl|todo|\*\*\*|^\$)/i;

export function scanText(text, file = '') {
  const hits = [];
  text.split('\n').forEach((line, i) => {
    for (const p of PATTERNS) if (p.re.test(line)) hits.push({ file, line: i + 1, rule: p.id });
    const m = ENV_RE.exec(line);
    if (m && m[2].length >= 12 && !PLACEHOLDER.test(m[2]) && !PLACEHOLDER.test(line)) hits.push({ file, line: i + 1, rule: `env:${m[1].toUpperCase()}` });
  });
  return hits;
}

const SKIP = /(^|\/)(package-lock\.json|node_modules\/|dist\/|\.git\/|scripts\/scan-secrets\.mjs$|.*\.(png|jpg|jpeg|gif|webp|ico|pdf|xlsx|woff2?|ttf|zip|sqlite3?)$)/i;

export function trackedFiles(root) {
  return execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean);
}

export function scanRepo(root, files = trackedFiles(root)) {
  const hits = [];
  for (const f of files) {
    if (SKIP.test(f)) continue;
    let text;
    try { text = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    if (text.includes('\u0000') || text.length > 5 * 1024 * 1024) continue; // 二進位或過大
    hits.push(...scanText(text, f));
  }
  return hits;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const hits = scanRepo(root);
  if (hits.length) {
    console.error('機密掃描失敗：以下位置疑似含有金鑰或機密（內容已遮蔽）：');
    for (const h of hits) console.error(`  ${h.file}:${h.line}  [${h.rule}]`);
    console.error('若是誤判（範例或佔位字），請改成明顯的佔位寫法（例如 <請填入>）；若是真的機密，請立刻撤銷並更換。');
    process.exit(1);
  }
  console.log(`機密掃描通過（${trackedFiles(root).length} 個追蹤檔案）。`);
}
