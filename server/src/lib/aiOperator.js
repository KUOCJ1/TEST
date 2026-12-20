// AI 營運員（docs/AI_OPERATOR_API.md）：專用金鑰、驗證、速率限制與失敗封鎖。
//
// 這支檔案只管「這把金鑰是誰、能不能用」；能做什麼由 routes/operator.js 的端點登錄表決定（預設拒絕）。
//
// 金鑰格式：aiop_ ＋ 8 碼識別碼 ＋ _ ＋ 32 bytes 隨機值（base64url，43 字元）。
// 識別碼只用來查資料（不是機密）；資料庫只存 SHA-256 雜湊與顯示用的前 8 碼，明文只在產生當下回傳一次。
// 用 SHA-256 而不是 bcrypt：這是 256 位元隨機值、不是人設的密碼，沒有暴力破解的空間，也讓每次請求驗證很快。
import { randomBytes, randomUUID, createHash, timingSafeEqual } from 'node:crypto';

export const KEY_PREFIX = 'aiop_';
export const MAX_ACTIVE_KEYS = 3;
export const DEFAULT_TTL_DAYS = 90;
export const MAX_TTL_DAYS = 180;
export const REVOKED_KEEP_DAYS = 90; // 撤銷或到期後保留紀錄多久（稽核用），之後由定期清理刪除
export const EXPIRY_WARN_DAYS = 14;
export const RATE_PER_MINUTE = 60;
export const WRITE_PER_MINUTE = 20;
export const FAIL_LIMIT = 10;
export const FAIL_WINDOW_MS = 10 * 60 * 1000;
export const APPROVAL_TTL_DAYS = 7;

const DAY = 86400000;
const TOKEN_RE = /^aiop_([a-z0-9]{8})_([A-Za-z0-9_-]{43})$/;

/** 總開關：預設關閉。只認明確的 true／1，其他一律關閉。 */
export const operatorEnabled = (env = process.env) => ['true', '1'].includes(String(env.AI_OPERATOR_ENABLED ?? '').trim().toLowerCase());

/** IP 白名單（逗號分隔）；空白代表不限制。 */
export const ipAllowlist = (env = process.env) => String(env.AI_OPERATOR_ALLOWED_IPS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export const hashKey = (token) => createHash('sha256').update(String(token)).digest('hex');

export function parseToken(token) {
  const m = TOKEN_RE.exec(String(token ?? ''));
  return m ? { keyId: m[1] } : null;
}

/** 從 Authorization 標頭取出 Bearer 值；沒有或格式不對回傳 null。 */
export function bearerOf(header) {
  const m = /^Bearer\s+(\S+)$/i.exec(String(header ?? '').trim());
  return m ? m[1] : null;
}

const activeKeys = (db, now = Date.now()) => (db.data.aiOperatorKeys ?? [])
  .filter((k) => !k.revokedAt && Date.parse(k.expiresAt) > now);

/**
 * 產生金鑰。回傳 { token, key }：token 是明文（只這一次），key 是存進資料庫的紀錄（沒有明文）。
 * 超過同時有效上限、名稱空白、到期天數不合法時丟出 { status, code, message }。
 */
export function createKey(db, { name, ttlDays, createdBy, now = Date.now() }) {
  const label = String(name ?? '').trim();
  if (!label || label.length > 40) throw Object.assign(new Error('請輸入金鑰名稱（40 字以內）'), { status: 400, code: 'INVALID_NAME' });
  const days = ttlDays === undefined || ttlDays === null || ttlDays === '' ? DEFAULT_TTL_DAYS : Number(ttlDays);
  if (!Number.isInteger(days) || days < 1 || days > MAX_TTL_DAYS) {
    throw Object.assign(new Error(`到期天數要在 1～${MAX_TTL_DAYS} 之間`), { status: 400, code: 'INVALID_TTL' });
  }
  if (activeKeys(db, now).length >= MAX_ACTIVE_KEYS) {
    throw Object.assign(new Error(`同時有效的金鑰最多 ${MAX_ACTIVE_KEYS} 把，請先撤銷不用的`), { status: 409, code: 'TOO_MANY_KEYS' });
  }
  const list = (db.data.aiOperatorKeys ??= []);
  let keyId;
  do { keyId = randomBytes(4).toString('hex'); } while (list.some((k) => k.keyId === keyId));
  const token = `${KEY_PREFIX}${keyId}_${randomBytes(32).toString('base64url')}`;
  const key = {
    id: randomUUID(),
    keyId,
    name: label,
    prefix: token.slice(0, 8),
    hash: hashKey(token),
    createdAt: new Date(now).toISOString(),
    createdBy: createdBy ?? null,
    expiresAt: new Date(now + days * DAY).toISOString(),
    lastUsedAt: null,
    lastUsedIp: null,
    revokedAt: null,
  };
  list.push(key);
  db.persist();
  return { token, key };
}

export function revokeKey(db, id, now = Date.now()) {
  const key = (db.data.aiOperatorKeys ?? []).find((k) => k.id === id);
  if (!key) return null;
  if (!key.revokedAt) { key.revokedAt = new Date(now).toISOString(); db.persist(); }
  return key;
}

/** 給管理後台列表用：永遠不含雜湊與明文。 */
export function keyView(k, now = Date.now()) {
  const expired = Date.parse(k.expiresAt) <= now;
  return {
    id: k.id,
    name: k.name,
    prefix: k.prefix,
    createdAt: k.createdAt,
    expiresAt: k.expiresAt,
    lastUsedAt: k.lastUsedAt,
    lastUsedIp: k.lastUsedIp,
    revokedAt: k.revokedAt,
    status: k.revokedAt ? 'revoked' : expired ? 'expired' : 'active',
    daysLeft: k.revokedAt || expired ? 0 : Math.ceil((Date.parse(k.expiresAt) - now) / DAY),
  };
}

/** 14 天內到期、還有效的金鑰（工作台提醒用）。 */
export function keysExpiringSoon(db, now = Date.now()) {
  return activeKeys(db, now).filter((k) => Date.parse(k.expiresAt) - now <= EXPIRY_WARN_DAYS * DAY).map((k) => keyView(k, now));
}

/** 定期清理：撤銷或到期超過保留天數的金鑰紀錄。回傳刪除筆數。 */
export function sweepKeys(db, now = Date.now()) {
  const list = db.data.aiOperatorKeys ?? [];
  const keep = list.filter((k) => {
    const end = k.revokedAt ? Date.parse(k.revokedAt) : Date.parse(k.expiresAt);
    return !(end + REVOKED_KEEP_DAYS * DAY < now);
  });
  const removed = list.length - keep.length;
  if (removed > 0) { db.data.aiOperatorKeys = keep; db.persist(); }
  return removed;
}

const DUMMY_HASH = hashKey('aiop_dummy_for_constant_time');

/**
 * 驗證 Authorization 標頭。回傳 { ok:true, key } 或 { ok:false, reason }。
 * reason：missing／malformed／unknown（查無、雜湊不符）／revoked／expired。
 * 不論查不查得到金鑰，都做一次雜湊比對，讓回應時間不透露識別碼是否存在。
 */
export function verifyBearer(db, header, now = Date.now()) {
  const token = bearerOf(header);
  if (!token) return { ok: false, reason: 'missing' };
  const parsed = parseToken(token);
  if (!parsed) return { ok: false, reason: 'malformed' };
  const key = (db.data.aiOperatorKeys ?? []).find((k) => k.keyId === parsed.keyId);
  const expected = Buffer.from(key?.hash ?? DUMMY_HASH, 'hex');
  const given = Buffer.from(hashKey(token), 'hex');
  const match = expected.length === given.length && timingSafeEqual(expected, given);
  if (!key || !match) return { ok: false, reason: 'unknown' };
  if (key.revokedAt) return { ok: false, reason: 'revoked', key };
  if (Date.parse(key.expiresAt) <= now) return { ok: false, reason: 'expired', key };
  return { ok: true, key };
}

/**
 * 速率限制與失敗封鎖（記憶體內、每個 createApp 一份）：
 * - 每把金鑰每分鐘 RATE_PER_MINUTE 次、寫入類 WRITE_PER_MINUTE 次（固定一分鐘視窗）。
 * - 同一 IP 在 FAIL_WINDOW_MS 內驗證失敗 FAIL_LIMIT 次就封鎖到視窗過去。
 */
export function createOperatorGuards({ now = () => Date.now() } = {}) {
  const calls = new Map(); // keyId -> { minute, total, writes }
  const fails = new Map(); // ip -> number[]（失敗時間）
  const blockedAudit = new Map(); // ip -> 上次寫「封鎖」稽核的時間

  const recentFails = (ip) => {
    const t = now();
    const list = (fails.get(ip) ?? []).filter((x) => t - x < FAIL_WINDOW_MS);
    if (list.length) fails.set(ip, list); else fails.delete(ip);
    return list;
  };

  return {
    recordFailure(ip) { const l = recentFails(ip); l.push(now()); fails.set(ip, l); },
    clearFailures(ip) { fails.delete(ip); },
    /** 回傳 null（沒被封鎖）或 { retryAfterSec }。 */
    blocked(ip) {
      const l = recentFails(ip);
      if (l.length < FAIL_LIMIT) return null;
      return { retryAfterSec: Math.max(1, Math.ceil((l[0] + FAIL_WINDOW_MS - now()) / 1000)) };
    },
    /** 封鎖稽核每個 IP 每分鐘最多寫一筆，避免被灌爆稽核紀錄。 */
    shouldAuditBlock(ip) {
      const t = now();
      if (t - (blockedAudit.get(ip) ?? 0) < 60000) return false;
      blockedAudit.set(ip, t);
      return true;
    },
    /** 回傳 null（放行）或 { retryAfterSec, scope }。 */
    consume(keyId, isWrite) {
      const minute = Math.floor(now() / 60000);
      let c = calls.get(keyId);
      if (!c || c.minute !== minute) { c = { minute, total: 0, writes: 0 }; calls.set(keyId, c); }
      const retryAfterSec = Math.max(1, 60 - Math.floor((now() % 60000) / 1000));
      if (c.total >= RATE_PER_MINUTE) return { retryAfterSec, scope: 'total' };
      if (isWrite && c.writes >= WRITE_PER_MINUTE) return { retryAfterSec, scope: 'write' };
      c.total += 1;
      if (isWrite) c.writes += 1;
      return null;
    },
  };
}
