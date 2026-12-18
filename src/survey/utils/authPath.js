// 登入入口的網址（Sprint 53）：/login、/register、/forgot-password、/join、/join/:代碼、/start。
// /join/:代碼 同時接受兩種代碼：10 碼的個人邀請碼（教練邀請你）與 8 碼的班級報到碼（QR 報到）。
// 舊的 ?invite=、?join= 連結（已經寄出去的信、印出去的 QR）照常有效。

export const JOIN_CODE_LENGTH = 8;
export const INVITE_CODE_LENGTH = 10;

export const normalizeCode = (raw) => String(raw ?? '').replace(/[\s-]/g, '').toUpperCase();

/** 代碼是哪一種：長度 8＝班級報到碼，其他（預期 10）＝個人邀請碼（無效的交給伺服器回報）。 */
export const codeKind = (code) => (normalizeCode(code).length === JOIN_CODE_LENGTH ? 'join' : 'invite');

/**
 * 解析登入入口網址（pathname 已去掉 basename）。不是登入入口回 null。
 * @returns {{ kind: 'login'|'register'|'forgot'|'join'|'start', code?: string|null } | null}
 */
export function parseAuthPath(pathname) {
  const p = String(pathname ?? '/').replace(/\/+$/, '') || '/';
  if (p === '/login') return { kind: 'login' };
  if (p === '/register') return { kind: 'register' };
  if (p === '/forgot-password') return { kind: 'forgot' };
  if (p === '/start') return { kind: 'start' };
  if (p === '/join') return { kind: 'join', code: null };
  const m = p.match(/^\/join\/([^/]+)$/);
  if (m) {
    let raw = m[1];
    try { raw = decodeURIComponent(raw); } catch { /* 保持原樣 */ }
    return { kind: 'join', code: normalizeCode(raw) };
  }
  return null;
}

/** 從網址路徑取出報到碼／邀請碼（?join=、?invite= 之外的 /join/:代碼 寫法）。 */
export function codesFromPath(pathname) {
  const r = parseAuthPath(pathname);
  if (r?.kind !== 'join' || !r.code) return { joinCode: null, inviteCode: null };
  return codeKind(r.code) === 'join' ? { joinCode: r.code, inviteCode: null } : { joinCode: null, inviteCode: r.code };
}

/** 給行銷頁、教練後台產生連結用：邀請與報到都用 /join/:代碼。 */
export const joinPath = (code) => `/join/${encodeURIComponent(normalizeCode(code))}`;
