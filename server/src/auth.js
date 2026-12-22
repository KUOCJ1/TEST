import bcrypt from 'bcryptjs';
import { isProfileComplete, needsProfile } from './lib/profile.js';
import jwt from 'jsonwebtoken';

import { MIN_PASSWORD_LENGTH, passwordProblem } from './lib/passwordPolicy.js';

// 規則本體在 lib/passwordPolicy.js（前端測試也用）；這裡維持原本的匯出位置。
export { MIN_PASSWORD_LENGTH, passwordProblem };

export function hashPassword(pw) {
  return bcrypt.hash(pw, 10);
}

export function verifyPassword(pw, hash) {
  // 批次匯入的帳號沒有密碼雜湊（passwordHash: null）；bcrypt.compare 對 null 會丟例外，
  // 變成 500 並洩漏內部訊息、還能拿來探測哪些 Email 是匯入帳號。這裡統一回傳 false。
  if (typeof hash !== 'string' || !hash) return Promise.resolve(false);
  return bcrypt.compare(typeof pw === 'string' ? pw : '', hash);
}

export function signToken(payload, secret) {
  return jwt.sign(payload, secret, { expiresIn: '7d' });
}

export function verifyToken(token, secret) {
  try {
    return jwt.verify(token, secret);
  } catch {
    return null;
  }
}

/** 與前端一致的註冊驗證；不通過時 throw Error(message)。 */
export function validateRegistration({ name, email, password }) {
  if (!name || !name.trim()) throw new Error('請輸入姓名');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test((email || '').trim().toLowerCase())) {
    throw new Error('Email 格式不正確');
  }
  if ((password || '').length < MIN_PASSWORD_LENGTH) throw new Error(`密碼至少需 ${MIN_PASSWORD_LENGTH} 碼`);
  const weak = passwordProblem(password, email);
  if (weak) throw new Error(weak);
}

/** 移除敏感欄位（密碼雜湊）後的使用者物件。 */
export function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    twoFactorEnabled: Boolean(user.totp?.enc),
    createdAt: user.createdAt,
    preferences: user.preferences ?? {},
    // 管理者停用的帳號（Sprint 11）：不能登入、不收通知信、不出現在教練的成員搜尋。
    disabled: Boolean(user.disabled),
    // 試用帳號（推廣期自行註冊，見 lib/trial.js）：只開放部分評量，360° 與發展功能鎖定。
    trial: Boolean(user.trial),
    // 信箱是否已驗證（點過驗證信，或用邀請碼註冊）。
    emailVerified: Boolean(user.emailVerifiedAt),
    // 隱私權政策同意紀錄（Sprint 12）：沒有＝還沒同意過，登入後前端會先要求同意。
    consent: user.consent ? { version: user.consent.version, acceptedAt: user.consent.acceptedAt } : null,
    // 領導力羅盤：是否同意讓「上級」的評分顯示在自己的報告中（沒有紀錄＝未同意）。
    // 自助刪除帳號（Sprint 39）：已申請時是排定刪除的時間，前端據此顯示「可取消」的畫面。
    deletionScheduledFor: user.deletionScheduledFor ?? null,
    compassManagerShare: user.compassManagerShare ? { granted: Boolean(user.compassManagerShare.granted), at: user.compassManagerShare.at } : null,
  };
}

/**
 * 給「本人」看的使用者物件（登入、註冊、/auth/me、個人設定）：publicUser 再加上會員資料。
 * 會員資料（公司、職稱、手機等）只給本人與管理員，教練的成員清單用 publicUser，看不到。
 */
export function selfUser(user) {
  if (!user) return null;
  return {
    ...publicUser(user),
    profile: { ...(user.profile ?? {}) },
    profileComplete: isProfileComplete(user),
    needsProfile: needsProfile(user),
    // 從專用入口（/company-check）進來的帳號：前端據此只顯示企業 AI 成熟度評測（限制由伺服器強制，見 lib/trial.js）。
    entry: user.entry ?? null,
    hasPassword: Boolean(user.passwordHash),
    googleLinked: Boolean(user.googleSub),
  };
}
