// Google 登入（Sprint 52）：驗證前端 Google Identity Services 給的 ID token（JWT, RS256）。
// 不另外裝套件：用 Google 公開的 JWKS 與 node:crypto 驗簽，金鑰依 Cache-Control 快取。
// 只取 sub、email、email_verified、name；不存任何 Google 權杖。設定 GOOGLE_CLIENT_ID 才啟用。
import { createPublicKey, createVerify } from 'node:crypto';

export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
export const googleClientId = () => (process.env.GOOGLE_CLIENT_ID ?? '').trim();

let cache = { keys: null, until: 0 };
export function resetGoogleKeyCache() { cache = { keys: null, until: 0 }; }

async function loadKeys(fetchImpl, now) {
  if (cache.keys && now < cache.until) return cache.keys;
  const res = await fetchImpl(GOOGLE_JWKS_URL, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`JWKS ${res.status}`);
  const { keys } = await res.json();
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers?.get?.('cache-control') ?? '')?.[1] ?? 3600);
  cache = { keys, until: now + Math.min(maxAge, 86400) * 1000 };
  return keys;
}

const b64json = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));

/**
 * @returns {Promise<{ok:true, claims:{sub,email,name}} | {ok:false, code:string}>}
 */
export async function verifyGoogleIdToken(token, { clientId = googleClientId(), fetchImpl = globalThis.fetch, now = Date.now() } = {}) {
  if (!clientId) return { ok: false, code: 'GOOGLE_NOT_CONFIGURED' };
  const parts = typeof token === 'string' ? token.split('.') : [];
  if (parts.length !== 3) return { ok: false, code: 'INVALID_TOKEN' };
  let header; let payload;
  try { header = b64json(parts[0]); payload = b64json(parts[1]); } catch { return { ok: false, code: 'INVALID_TOKEN' }; }
  if (header.alg !== 'RS256' || !header.kid) return { ok: false, code: 'INVALID_TOKEN' };
  let keys;
  try { keys = await loadKeys(fetchImpl, now); } catch { return { ok: false, code: 'GOOGLE_UNAVAILABLE' }; }
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    // Google 換了金鑰：清掉快取再抓一次
    cache.until = 0;
    try { keys = await loadKeys(fetchImpl, now); } catch { return { ok: false, code: 'GOOGLE_UNAVAILABLE' }; }
    jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) return { ok: false, code: 'INVALID_TOKEN' };
  }
  const verifier = createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  let valid = false;
  try { valid = verifier.verify(createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url')); } catch { valid = false; }
  if (!valid) return { ok: false, code: 'INVALID_TOKEN' };
  const sec = Math.floor(now / 1000);
  if (!ISSUERS.has(payload.iss) || payload.aud !== clientId) return { ok: false, code: 'INVALID_TOKEN' };
  if (typeof payload.exp !== 'number' || payload.exp < sec - 60) return { ok: false, code: 'TOKEN_EXPIRED' };
  if (typeof payload.iat === 'number' && payload.iat > sec + 300) return { ok: false, code: 'INVALID_TOKEN' };
  if (!payload.sub || !payload.email) return { ok: false, code: 'INVALID_TOKEN' };
  if (payload.email_verified !== true && payload.email_verified !== 'true') return { ok: false, code: 'EMAIL_NOT_VERIFIED' };
  return { ok: true, claims: { sub: String(payload.sub), email: String(payload.email).trim().toLowerCase(), name: String(payload.name ?? '').trim() } };
}
