// 兩步驟驗證（TOTP，RFC 6238）：只開放給教練與管理員（權限高、資料影響面大）。
// 不依賴外部套件：HMAC-SHA1、30 秒一組、6 位數，相容 Google Authenticator／Microsoft Authenticator／1Password 等。
// 密鑰在資料庫裡以 AES-256-GCM 加密（金鑰由 JWT_SECRET 衍生）：只拿到資料庫檔案的人讀不到密鑰。
// 備用碼只存雜湊、用過就失效。
import crypto from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const STEP_SECONDS = 30;
export const DIGITS = 6;

export function base32Encode(buf) {
  let bits = ''; let out = '';
  for (const b of buf) bits += b.toString(2).padStart(8, '0');
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  return out;
}

export function base32Decode(str) {
  let bits = '';
  for (const c of String(str).toUpperCase().replace(/[^A-Z2-7]/g, '')) bits += B32.indexOf(c).toString(2).padStart(5, '0');
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export const newSecret = () => base32Encode(crypto.randomBytes(20));

export function hotp(secretB32, counter) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', base32Decode(secretB32)).update(buf).digest();
  const off = h[h.length - 1] & 0xf;
  const code = (h.readUInt32BE(off) & 0x7fffffff) % 10 ** DIGITS;
  return String(code).padStart(DIGITS, '0');
}

/** 驗證 6 位數驗證碼（容許前後各 1 個 30 秒的時鐘誤差）。回傳命中的時間步（防重放用），沒中回傳 null。 */
export function verifyTotp(secretB32, code, now = Date.now(), lastStep = -1) {
  const c = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const step = Math.floor(now / 1000 / STEP_SECONDS);
  for (const s of [step - 1, step, step + 1]) {
    if (s <= lastStep) continue; // 同一組碼不能重複使用
    const expected = hotp(secretB32, s);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(c))) return s;
  }
  return null;
}

export const otpauthUrl = (secretB32, email, issuer = '榕光評測') =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${secretB32}&issuer=${encodeURIComponent(issuer)}&digits=${DIGITS}&period=${STEP_SECONDS}`;

const key = (jwtSecret) => crypto.createHash('sha256').update(`totp:${jwtSecret}`).digest();

export function encryptSecret(secretB32, jwtSecret) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(jwtSecret), iv);
  const enc = Buffer.concat([c.update(secretB32, 'utf8'), c.final()]);
  return `${iv.toString('base64')}.${c.getAuthTag().toString('base64')}.${enc.toString('base64')}`;
}

export function decryptSecret(blob, jwtSecret) {
  try {
    const [iv, tag, enc] = String(blob).split('.').map((p) => Buffer.from(p, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', key(jwtSecret), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
  } catch { return null; }
}

const hashCode = (c) => crypto.createHash('sha256').update(String(c).toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');

/** 產生 8 組備用碼（只回傳一次明文，資料庫只留雜湊）。 */
export function newRecoveryCodes(n = 8) {
  const codes = Array.from({ length: n }, () => {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase();
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
  return { codes, hashes: codes.map(hashCode) };
}

/** 用掉一組備用碼：命中回傳 true 並從清單移除。 */
export function consumeRecoveryCode(totp, code) {
  const h = hashCode(code);
  const i = (totp.recovery ?? []).indexOf(h);
  if (i < 0) return false;
  totp.recovery.splice(i, 1);
  return true;
}

export const TOTP_ROLES = new Set(['coach', 'admin']);
