// 註冊時即時顯示的密碼規則（Sprint 53-B）。與伺服器 server/src/auth.js 的 passwordProblem／MIN_PASSWORD_LENGTH 相同的規則；
// 「太常見的弱密碼」清單只在伺服器，送出時若被擋會顯示伺服器的說明。
export const MIN_PASSWORD_LENGTH = 8;

/** @returns {Array<{ id: string, label: string, ok: boolean }>} */
export function passwordChecks(password, email = '') {
  const p = String(password ?? '');
  const local = String(email ?? '').trim().toLowerCase().split('@')[0];
  return [
    { id: 'length', label: `至少 ${MIN_PASSWORD_LENGTH} 碼`, ok: p.length >= MIN_PASSWORD_LENGTH },
    { id: 'varied', label: '不能全部是同一個字元', ok: p.length > 0 && !/^(.)\1+$/.test(p) },
    { id: 'notEmail', label: '不能和 Email 帳號部分相同', ok: p.length > 0 && !(local.length >= 4 && p.toLowerCase() === local) },
  ];
}

export const passwordOk = (password, email = '') => passwordChecks(password, email).every((c) => c.ok);
