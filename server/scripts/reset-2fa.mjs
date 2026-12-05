// 在 VPS 本機關閉某個帳號的兩步驟驗證（手機遺失又沒有備用碼、也沒有其他管理員可以幫忙時使用）。
// 其他管理員可以直接在「管理後台 → 用戶管理」重設；這支是最後手段。
//
// 用法（務必先停服務，理由同 reset-admin-password.mjs）：
//   cd /opt/ai-assessment/server
//   sudo systemctl stop ai-assessment-api
//   sudo -u www-data env $(grep -E '^DB_PATH=' .env | xargs) node scripts/reset-2fa.mjs user@example.com
//   sudo systemctl start ai-assessment-api
import { createDb } from '../src/db.js';
import { revokeUserTokens } from '../src/lib/helpers.js';

const DB_PATH = process.env.DB_PATH;
const email = String(process.argv[2] ?? '').trim().toLowerCase();
if (!DB_PATH || !email) {
  console.error('✗ 用法：DB_PATH=… node scripts/reset-2fa.mjs <帳號 Email>');
  process.exit(1);
}
const db = createDb(DB_PATH);
const user = db.data.users.find((u) => String(u.email).toLowerCase() === email);
if (!user) { console.error('✗ 找不到這個帳號'); process.exit(1); }
if (!user.totp && !user.totpPending) { console.log('這個帳號沒有啟用兩步驟驗證，不需處理。'); process.exit(0); }
delete user.totp;
delete user.totpPending;
revokeUserTokens(user);
(db.data.auditLog ??= []).push({ id: globalThis.crypto.randomUUID(), ts: new Date().toISOString(), actor: null, actorEmail: null, action: 'reset_2fa_cli', targetUserId: user.id });
db.persist();
console.log(`✓ 已關閉 ${email} 的兩步驟驗證，並讓該帳號現有的登入失效。請通知本人登入後重新設定。`);
