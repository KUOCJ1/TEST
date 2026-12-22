// 會員資料（Sprint 52，2026-12）：第一次登入（含 Google 登入）時要填完才能開始使用。
// 必填：公司／組織、職稱（姓名本來就有）；選填：部門、手機、產業、公司人數。
// 管理員不需要填（不是學員，也常在維運時登入）；教練與學員都要。
// 伺服器強制：資料沒填完時，requireAuth 只放行 PROFILE_ALLOWED 的路徑（見 lib/authContext.js）。
// 這些欄位只給本人與管理員看（auth.js 的 selfUser、管理後台用戶清單），教練看不到。

export const COMPANY_SIZE_OPTIONS = ['10人以下', '10–50人', '51–199人', '200人以上'];

export const PROFILE_FIELDS = {
  company: { label: '公司／組織', max: 80, required: true },
  title: { label: '職稱', max: 40, required: true },
  department: { label: '部門', max: 40 },
  phone: { label: '手機', max: 30 },
  industry: { label: '產業', max: 40 },
  companySize: { label: '公司人數', options: COMPANY_SIZE_OPTIONS },
};

const clean = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/**
 * 清洗會員資料。只處理有帶的欄位（PATCH 語意）；requireComplete 時必填欄位要有值。
 * @returns {{ profile?: object, error?: string }}
 */
export function sanitizeProfile(input, { base = {}, requireComplete = false } = {}) {
  const out = { ...base };
  for (const [key, f] of Object.entries(PROFILE_FIELDS)) {
    if (!input || !(key in input)) continue;
    if (f.options) out[key] = f.options.includes(input[key]) ? input[key] : '';
    else out[key] = clean(input[key], f.max);
  }
  if (requireComplete) {
    const missing = Object.entries(PROFILE_FIELDS).filter(([k, f]) => f.required && !out[k]).map(([, f]) => f.label);
    if (missing.length) return { error: `請填寫：${missing.join('、')}` };
  }
  return { profile: out };
}

export const isProfileComplete = (user) => Object.entries(PROFILE_FIELDS).every(([k, f]) => !f.required || Boolean(user?.profile?.[k]));
// 專用入口（/company-check）進來的陌生用戶：先讓他直接作答，公司與職稱放到「送出前」再補（企業評測送出時伺服器會檢查）。
// 只在還是試用帳號時延後；之後加入班級就恢復一般規則。
export const profileDeferred = (user) => Boolean(user?.entry) && user.trial === true && user.role === 'user';
export const needsProfile = (user) => Boolean(user) && user.role !== 'admin' && !isProfileComplete(user) && !profileDeferred(user);

/** 資料沒填完時仍可使用的路徑：看自己的帳號、填資料／同意政策、登出、下載資料、刪除帳號。 */
export const PROFILE_ALLOWED = new Set([
  '/api/auth/me', '/api/auth/onboarding', '/api/auth/profile', '/api/auth/consent', '/api/auth/logout',
  '/api/me/export', '/api/me/deletion', '/api/me/deletion/cancel',
]);
