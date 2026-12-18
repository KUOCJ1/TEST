// 密碼規則（純函式、不依賴任何套件：前端測試也會 import，檢查前後端的規則一致）。
export const MIN_PASSWORD_LENGTH = 8;

// 常見弱密碼（刻意只放最常被撞的一小批；長度夠但太好猜的密碼，在 8 碼底線之外多擋一道）。
export const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password123', '12345678', '123456789', '1234567890', '11111111', '00000000', 'qwertyui', 'qwerty123',
  'iloveyou', 'admin1234', 'admin123', 'letmein1', 'welcome1', 'abc12345', 'a1234567', 'aa123456', '88888888', '66666666',
]);

/**
 * 密碼太弱時回傳原因（給使用者看的一句話），沒問題回傳 null。
 * 規則：在最短長度之外，不能是常見弱密碼、全部同一個字元，或等於 Email 的帳號部分。
 */
export function passwordProblem(password, email = '') {
  const p = String(password ?? '');
  const lower = p.toLowerCase();
  if (COMMON_PASSWORDS.has(lower) || /^(.)\1+$/.test(p)) return '這個密碼太常見，很容易被猜到，請換一個';
  const local = String(email).trim().toLowerCase().split('@')[0];
  if (local && local.length >= 4 && lower === local) return '密碼不能和 Email 的帳號部分相同';
  return null;
}
