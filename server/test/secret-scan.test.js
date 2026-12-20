import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanText, scanRepo } from '../../scripts/scan-secrets.mjs';

// 機密掃描（scripts/scan-secrets.mjs）：repo 是公開的，這是金鑰被提交前的最後一道防線。
// 測試用的金鑰在執行時產生，不寫死任何看起來像真的字串。

const fakeKey = () => `aiop_${randomBytes(4).toString('hex')}_${randomBytes(32).toString('base64url')}`;

describe('機密掃描', () => {
  test('抓得到營運員金鑰格式、OpenRouter 金鑰、私鑰、真實的環境變數值', () => {
    assert.equal(scanText(`Authorization: Bearer ${fakeKey()}`, 'a.md')[0].rule, 'operator-key');
    assert.equal(scanText(`const k = "sk-or-v1-${randomBytes(16).toString('hex')}"`, 'a.js')[0].rule, 'openrouter-key');
    assert.equal(scanText(`${'-'.repeat(5)}BEGIN ${'PRIVATE'} KEY${'-'.repeat(5)}`, 'a.pem')[0].rule, 'private-key');
    assert.equal(scanText(`JWT_SECRET=${randomBytes(24).toString('hex')}`, '.env')[0].rule, 'env:JWT_SECRET');
    assert.equal(scanText(`OPENROUTER_API_KEY: ${randomBytes(20).toString('hex')}`, 'ci.yml')[0].rule, 'env:OPENROUTER_API_KEY');
    assert.equal(scanText(`export TOTP_ENC_KEY="${randomBytes(32).toString('hex')}"`, 'x.sh')[0].rule, 'env:TOTP_ENC_KEY');
  });

  test('佔位字、範例、空白、變數引用不誤判；金鑰格式的說明文字不誤判', () => {
    const clean = [
      'JWT_SECRET=請改成夠長的隨機字串', 'ADMIN_PASSWORD=請改成強密碼', 'OPENROUTER_API_KEY=', 'JWT_SECRET=${JWT_SECRET}',
      'TOTP_ENC_KEY=$(openssl rand -hex 32)', 'JWT_SECRET=<請填入>', 'const jwtSecret = process.env.JWT_SECRET;',
      'JWT_SECRET=your-secret-here-please-change', 'SMTP_PASS=changeme-example-value',
      '格式：aiop_<識別碼>_<機密值>', "const re = /^aiop_[a-z0-9]{8}_[A-Za-z0-9_-]{43}$/;", 'Authorization: Bearer <金鑰>',
    ];
    for (const line of clean) assert.deepEqual(scanText(line, 'x'), [], line);
  });

  test('整個 repo（git 追蹤的檔案）沒有金鑰或疑似機密', () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
    const hits = scanRepo(root);
    assert.deepEqual(hits, [], `疑似機密：${hits.map((h) => `${h.file}:${h.line}[${h.rule}]`).join('、')}`);
  });
});
