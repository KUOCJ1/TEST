import { findClientInvite } from '../lib/clientPms.js';
import { featureOn } from '../lib/features.js';
import { findManagerInvite } from '../lib/managers.js';
import { looksLikeTest, testKeyOk } from '../lib/testData.js';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import {
  hashPassword,
  verifyPassword,
  validateRegistration,
  selfUser,
  MIN_PASSWORD_LENGTH,
  passwordProblem,
} from '../auth.js';
import { asyncHandler, auditLog, hashToken, revokeUserTokens } from '../lib/helpers.js';
import { POLICY_VERSION } from '../lib/policy.js';
import { findGroupByJoinCode, joinGroupByCode, joinRestriction } from '../lib/joinCode.js';
import { createLoginGuard } from '../lib/loginGuard.js';
import { findInviteByCode, checkInviteUsable, claimInvite, normalizeEmail, maskEmail } from '../lib/memberInvites.js';
import { refreshTrial, ENTRY_IDS } from '../lib/trial.js';
import { sendEntryLinkMail, consumeEntryLink, entryAccountState, createEntryCooldown } from '../lib/entryLink.js';
import { newSecret, verifyTotp, otpauthUrl, encryptSecret, decryptSecret, newRecoveryCodes, consumeRecoveryCode, TOTP_ROLES } from '../lib/totp.js';
import { sendVerificationMail, verifyEmailToken, RESEND_COOLDOWN_MS } from '../lib/emailVerification.js';
import { sanitizeProfile, isProfileComplete } from '../lib/profile.js';
import { requestPasswordReset, queuePasswordReset } from '../lib/passwordReset.js';
import { isMailConfigured } from '../lib/mailer.js';
import { verifyGoogleIdToken, googleClientId } from '../lib/googleAuth.js';

// register/login 回傳的「剛加入的班級」只給前端導頁需要的最小資訊，不含成員、
// 成績或其他班級設定——這支 API 在使用者剛登入的當下就會被讀到。
function joinedGroupInfo(group) {
  if (!group) return null;
  return { id: group.id, name: group.name, companyName: group.companyName || '', assessmentId: group.assessmentId };
}

/** @param {{db, requireAuth, setAuthCookie, COOKIE_NAME}} deps */
// 只收已知的偏好設定鍵：以前是整包原樣合併，任何人都能在自己的帳號塞進任意
// 鍵與大量資料。notifyAssessment／notifyComment 會決定要不要寄通知信（見
// lib/notifications.js），必須是布林值。
// remindDeadline／remindRater／remindFollowUp／remindPlan：自動提醒的細項開關（總開關是 notifyAssessment），沒設定＝開啟。
const BOOLEAN_PREFS = ['darkMode', 'notifyAssessment', 'notifyComment', 'aiAssistant', 'remindDeadline', 'remindRater', 'remindFollowUp', 'remindPlan'];
export function sanitizePreferences(input) {
  const out = {};
  for (const key of BOOLEAN_PREFS) {
    if (typeof input[key] === 'boolean') out[key] = input[key];
  }
  // 字級偏好（2026-11）：只接受固定的三個值，其他一律忽略。
  if (['normal', 'large', 'xl'].includes(input.fontScale)) out.fontScale = input.fontScale;
  if (input.defaultAssessmentId === null) out.defaultAssessmentId = null;
  else if (typeof input.defaultAssessmentId === 'string') out.defaultAssessmentId = input.defaultAssessmentId.slice(0, 64);
  return out;
}

export function createAuthRouter({ db, requireAuth, setAuthCookie, COOKIE_NAME, currentUser, jwtSecret: jwtSecretOpt = process.env.JWT_SECRET ?? '' }) {
  // 兩步驟驗證密鑰的加密金鑰：建議獨立設定 TOTP_ENC_KEY，這樣輪替 JWT_SECRET（外洩應變）不會讓所有 2FA 密鑰解不開。
  const jwtSecret = process.env.TOTP_ENC_KEY || jwtSecretOpt;
  const router = Router();

  // Rate limit for auth endpoints — 10 attempts per 5 minutes per IP, or 100 when
  // the request carries a joinCode that actually matches an open class (QR報到情境：
  // 一整班學員很可能共用同一個 NAT/Wi-Fi 出口 IP，10 次的額度第 11 個人就會卡住)。
  // 放寬額度仍是有界的，且只有「持有教練發出、尚未撤銷的代碼」才適用，而代碼本身
  // 隨時可由教練撤銷。
  // Created fresh per router instance (not module-level) so each createApp()
  // call — notably each test's own app — gets an independent counter.
  //
  // AUTH_RATE_LIMIT 只給 E2E 測試用：Playwright 的幾支測試共用同一個後端、同一個
  // 來源 IP，照正式額度（10 次）很快就會被自己擋下。正式環境不要設。
  const baseLimit = Number(process.env.AUTH_RATE_LIMIT) || 10;
  const authLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    limit: (req) => (findGroupByJoinCode(db, req.body?.joinCode) ? Math.max(100, baseLimit) : baseLimit),
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: '請求過於頻繁，請稍後再試' },
  });

  // 猜密碼的防線有三層，彼此獨立：
  //  1) authLimiter（上面）：每個 IP 的請求量；帶有效報到代碼時為了整班同時掃碼而放寬——這個放寬
  //     只能在 IP 這一層，不能讓它變成猜密碼的額度。
  //  2) failedLoginLimiter：每個 IP「失敗」的登入次數（成功的不算），不受報到代碼放寬影響。
  //  3) loginGuard：每個帳號連續失敗 5 次就鎖定 15 分鐘（記憶體內，見 lib/loginGuard.js）。
  // E2E 為了所有測試共用同一個帳號與 IP，會透過 AUTH_RATE_LIMIT 放寬（正式環境不要設）。
  const e2e = Boolean(process.env.AUTH_RATE_LIMIT);
  const failedLoginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: e2e ? 10000 : 30,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: { code: 'RATE_LIMIT', error: '登入失敗次數過多，請稍後再試' },
  });
  // 專用入口 /company-check（登入連結、從這個入口用 Google 登入）：講座現場多人共用一個對外 IP，額度和一般登入分開。
  // 這裡沒有密碼可猜（一次性權杖、Google 簽章），亂試仍受 failedLoginLimiter 限制；同一個 Email 60 秒內也不重寄。
  // 寄信與完成登入各一份額度，一個人各用一次。ENTRY_LOGIN_LIMIT 填錯（0、負數、非整數）用預設。
  const entryLimit = () => { const v = Number(process.env.ENTRY_LOGIN_LIMIT); return Number.isInteger(v) && v > 0 ? v : 60; };
  const entryLimiter = () => rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: e2e ? 10000 : entryLimit(),
    standardHeaders: true,
    legacyHeaders: false,
    message: { code: 'RATE_LIMIT', error: '請求過於頻繁，請稍後再試' },
  });
  const entrySendLimiter = entryLimiter();
  const entryDoneLimiter = entryLimiter();
  const googleLimiter = (req, res, next) => (ENTRY_IDS.has(req.body?.entry) ? entryDoneLimiter : authLimiter)(req, res, next);
  const loginGuard = createLoginGuard({ maxFailures: e2e ? 10000 : 5 });
  const sensitiveLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: e2e ? 10000 : 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { code: 'RATE_LIMIT', error: '請求過於頻繁，請稍後再試' },
  });
  const lockedResponse = (res, ms) => res.status(429).json({
    code: 'ACCOUNT_LOCKED',
    error: `嘗試次數過多，暫時無法登入。請 ${Math.ceil(ms / 60000)} 分鐘後再試，或請管理員協助重設密碼。`,
    retryAfterSeconds: Math.ceil(ms / 1000),
  });

  /** 註冊帶的主管邀請碼：沒帶（或功能沒開）回 null；無效時直接回應並回 false；有效回 { invite, group }。 */
  // 客戶窗口邀請（lib/clientPms.js）同一套：Email 以邀請為準、不標試用，聲明登入後再同意。
  const managerInviteOf = (req, res) => {
    if (req.body?.clientInvite && featureOn('clientPm')) {
      const client = findClientInvite(db, req.body.clientInvite);
      if (client) return client;
      res.status(404).json({ code: 'INVITE_INVALID', error: '這個窗口邀請連結無效、已過期或已被收回，請向教練索取新的連結。' });
      return false;
    }
    if (!req.body?.managerInvite || !featureOn('manager')) return null;
    const found = findManagerInvite(db, req.body.managerInvite);
    if (found) return found;
    res.status(404).json({ code: 'INVITE_INVALID', error: '這個主管邀請連結無效、已過期或已被收回，請向教練索取新的連結。' });
    return false;
  };

  // Hash password BEFORE checking for duplicate email so the synchronous
  // check+push+persist block has no await (atomic under Node.js single thread).
  router.post('/auth/register', authLimiter, asyncHandler(async (req, res) => {
    const { name, email: bodyEmail, password, joinCode, acceptPolicy, inviteCode } = req.body || {};
    // 主管邀請（lib/managers.js）：Email 以邀請為準、不標試用；保密聲明登入後再同意，同意前看不到任何人。
    const mgr = managerInviteOf(req, res);
    if (mgr === false) return undefined;
    // 邀請碼註冊：Email 一律以邀請上的為準（前端會鎖定，這裡是伺服器強制，不信任請求內容），
    // 持有碼才能用這個 Email 註冊——這就是信箱驗證。邀請無效就整個擋下，免得人用錯 Email 註冊了還以為進班了。
    let invite = null;
    let inviteGroup = null;
    if (inviteCode) {
      invite = findInviteByCode(db, inviteCode);
      const usable = checkInviteUsable(db, invite);
      if (!usable.ok) return res.status(usable.status).json({ code: usable.code, error: usable.error });
      inviteGroup = usable.group;
    }
    const email = invite ? invite.email : (mgr?.invite.email ?? bodyEmail);
    try {
      validateRegistration({ name, email, password });
    } catch (e) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: e.message });
    }
    // 同意要在伺服器端強制：只靠前端勾選框，直接打 API 就能繞過。
    if (acceptPolicy !== true) {
      return res.status(400).json({ code: 'CONSENT_REQUIRED', error: '請先閱讀並同意隱私權政策與服務條款' });
    }
    const normEmail = normalizeEmail(email);
    // 掃碼報到的班級有限制（限定 Email 網域、人數上限）時，在建立帳號之前就擋下並說明原因。
    if (joinCode && !invite) {
      const target = findGroupByJoinCode(db, joinCode);
      const blocked = target ? joinRestriction(target, { email: normEmail }) : null;
      if (blocked) return res.status(blocked.status).json({ code: blocked.code, error: blocked.error });
    }
    const passwordHash = await hashPassword(password);
    if (db.data.users.some((u) => u.email === normEmail)) {
      return res.status(409).json({
        code: 'EMAIL_TAKEN',
        error: invite ? '這個 Email 已經有帳號了，請改用「登入」，登入後會自動加入班級。' : '此 Email 已被註冊',
      });
    }
    const user = {
      id: randomUUID(),
      name: name.trim(),
      email: normEmail,
      passwordHash,
      role: 'user',
      createdAt: new Date().toISOString(),
      consent: { version: POLICY_VERSION, acceptedAt: new Date().toISOString() },
    };
    if (looksLikeTest(user) || testKeyOk(req.body?.testKey)) user.isTest = true; // 測試資料隔離（lib/testData.js）
    // 會員資料（Sprint 52）：註冊表單一起填；沒帶或不完整時，第一次登入會被要求補完（伺服器強制）。
    const prof = sanitizeProfile({ ...req.body, ...(req.body?.profile ?? {}) });
    if (prof.profile && Object.keys(prof.profile).length) {
      user.profile = prof.profile;
      if (isProfileComplete(user)) user.profile.completedAt = user.createdAt;
    }
    db.data.users.push(user);
    db.persist();
    // 邀請碼優先（記錄邀請已使用）；其次是 QR 報到代碼。兩者都沒有就不會自動編進任何班級——
    // 不再依 Email 比對「待加入名單」自動入班（沒驗證信箱，會被搶先註冊）。
    let joinedGroup = null;
    if (invite) joinedGroup = claimInvite(db, invite, user, inviteGroup);
    else if (joinCode) joinedGroup = joinGroupByCode(db, user, joinCode);
    // 推廣期：沒有真的加入任何班級（沒帶邀請碼／報到碼，或帶了無效、已撤銷的碼）就是試用帳號（見 lib/trial.js）。
    // 要看「實際有沒有入班」而不是「有沒有帶碼」，否則隨便填一個報到碼就能跳過試用限制。
    if (mgr) { user.emailVerifiedAt = user.createdAt; db.persist(); }
    if (!joinedGroup && !mgr) {
      user.trial = true;
      db.persist();
    }
    // 用邀請碼註冊的人信箱已經驗證過（持有碼）；其他人寄驗證信。寄信失敗不影響註冊。
    if (!user.emailVerifiedAt) {
      sendVerificationMail(db, user).catch((err) => console.error('[verify-email] send failed', err?.message ?? err));
    }
    setAuthCookie(res, user);
    res.status(201).json({ user: selfUser(user), joinedGroup: joinedGroupInfo(joinedGroup) });
  }));

  router.post('/auth/login', authLimiter, failedLoginLimiter, asyncHandler(async (req, res) => {
    const { email, password, joinCode, inviteCode } = req.body || {};
    const normEmail = String(email || '').trim().toLowerCase();
    const lockedMs = loginGuard.lockedFor(normEmail);
    if (lockedMs > 0) return lockedResponse(res, lockedMs);
    const user = db.data.users.find((u) => u.email === normEmail);
    if (!user || !(await verifyPassword(password || '', user.passwordHash))) {
      loginGuard.fail(normEmail);
      return res.status(401).json({ code: 'INVALID_CREDENTIALS', error: 'Email 或密碼錯誤' });
    }
    // 兩步驟驗證（教練與管理員自己開啟後才有）：密碼對了還要驗證碼或備用碼。沒帶碼不算失敗（前端據此顯示輸入欄）；
    // 帶了錯的碼算失敗，會計入同一組登入鎖定。
    if (user.totp?.enc && !user.disabled) {
      const supplied = String(req.body?.totpCode ?? '').trim();
      if (!supplied) return res.status(401).json({ code: 'TOTP_REQUIRED', error: '請輸入驗證 App 上的 6 位數驗證碼（或備用碼）' });
      const secret = decryptSecret(user.totp.enc, jwtSecret);
      const step = secret ? verifyTotp(secret, supplied, Date.now(), user.totp.lastStep ?? -1) : null;
      if (step != null) user.totp.lastStep = step;
      else if (!consumeRecoveryCode(user.totp, supplied)) {
        loginGuard.fail(normEmail);
        return res.status(401).json({ code: 'INVALID_TOTP', error: '驗證碼不正確，請再試一次' });
      } else auditLog({ ...req, user }, 'login_with_recovery_code', { remaining: user.totp.recovery.length });
      db.persist();
    }
    loginGuard.success(normEmail);
    // 密碼對才告知「已停用」，避免被拿來探測哪些 Email 有註冊。
    if (user.disabled) {
      return res.status(403).json({ code: 'ACCOUNT_DISABLED', error: '此帳號已停用，請聯絡管理員' });
    }
    // 既有學員重新掃碼加入新的一梯（例如回鍋上下一期課程）同樣適用。
    let joinedGroup = null;
    let joinError = null;
    if (joinCode) {
      const target = findGroupByJoinCode(db, joinCode);
      joinError = target ? joinRestriction(target, { email: user.email, userId: user.id }) : null;
      if (!joinError) joinedGroup = joinGroupByCode(db, user, joinCode);
    }
    // 帶邀請碼登入：邀請的 Email 必須就是這個帳號的 Email 才會入班。登入本身已經成功，
    // 邀請有問題時不讓整個登入失敗，而是把原因放在 inviteError 讓前端顯示。
    let inviteError = null;
    if (inviteCode) {
      const invite = findInviteByCode(db, inviteCode);
      const usable = checkInviteUsable(db, invite);
      if (!usable.ok) inviteError = { code: usable.code, error: usable.error };
      else if (invite.email !== user.email) {
        inviteError = { code: 'INVITE_EMAIL_MISMATCH', error: `這個邀請是寄給另一個 Email（${maskEmail(invite.email)}）。請用那個 Email 登入，或向教練確認。` };
      } else joinedGroup = claimInvite(db, invite, user, usable.group);
    }
    if (joinedGroup) refreshTrial(db, user);
    setAuthCookie(res, user);
    res.json({
      user: selfUser(user),
      joinedGroup: joinedGroupInfo(joinedGroup),
      ...(inviteError && { inviteError }),
      ...(joinError && { joinError: { code: joinError.code, error: joinError.error } }),
    });
  }));

  router.post('/auth/logout', (_req, res) => {
    res.clearCookie(COOKIE_NAME);
    res.json({ ok: true });
  });

  // 前端啟動時查「目前有沒有登入」用（Sprint 8）：沒登入是正常狀態，回 200 + null，
  // 而不是 401——以前用 /auth/me，每個未登入的訪客開首頁，瀏覽器 console 都會
  // 印出紅色的 401 錯誤。/auth/me 維持原本語意（需登入）不變。
  router.get('/auth/session', (req, res) => {
    const user = currentUser(req);
    res.json({ user: user ? selfUser(user) : null });
  });

  // 既有用戶（沒有同意紀錄，或政策升版後）登入後補同意（Sprint 12）。
  router.post('/auth/consent', requireAuth, (req, res) => {
    if (req.body?.accept !== true) {
      return res.status(400).json({ code: 'CONSENT_REQUIRED', error: '請先閱讀並同意隱私權政策與服務條款' });
    }
    req.user.consent = { version: POLICY_VERSION, acceptedAt: new Date().toISOString() };
    db.persist();
    auditLog(req, 'accept_policy', { version: POLICY_VERSION });
    res.json({ user: selfUser(req.user) });
  });

  // 領導力羅盤：受評者決定「上級（主管）的評分」是否顯示在自己的報告中（預設不顯示，可撤回）。
  // 上級通常只有一位，無法匿名，所以需要受評者同意。見 server/src/lib/compassPrivacy.js。
  router.put('/auth/compass-manager-share', requireAuth, (req, res) => {
    if (typeof req.body?.granted !== 'boolean') {
      return res.status(400).json({ error: 'granted 必須是 true 或 false' });
    }
    req.user.compassManagerShare = { granted: req.body.granted, at: new Date().toISOString() };
    db.persist();
    auditLog(req, 'compass_manager_share', { granted: req.body.granted });
    res.json({ user: selfUser(req.user) });
  });

  // ── Email 驗證（推廣期，見 lib/emailVerification.js）──────────────
  // 重寄驗證信：已驗證就不寄；同一帳號 1 分鐘內只寄一次；沒有設定寄信服務回 503。
  router.post('/auth/verify-email/send', requireAuth, sensitiveLimiter, asyncHandler(async (req, res) => {
    const user = req.user;
    if (user.emailVerifiedAt) return res.json({ ok: true, alreadyVerified: true });
    const last = user.emailVerifySentAt ? new Date(user.emailVerifySentAt).getTime() : 0;
    if (Date.now() - last < RESEND_COOLDOWN_MS) {
      return res.status(429).json({ code: 'VERIFY_COOLDOWN', error: '驗證信剛寄出，請稍候一分鐘再試，也請檢查垃圾信件匣。' });
    }
    const result = await sendVerificationMail(db, user);
    if (result.code === 'MAIL_NOT_CONFIGURED') return res.status(503).json({ code: 'MAIL_NOT_CONFIGURED', error: '系統目前無法寄信，請稍後再試。' });
    if (!result.sent) return res.status(502).json({ code: 'MAIL_SEND_FAILED', error: '驗證信寄送失敗，請稍後再試。' });
    res.json({ ok: true });
  }));

  // 點驗證信的連結：不需要登入（可能在別的裝置開信）。驗證成功時，寄到這個 Email 的入班邀請會自動兌換。
  router.post('/auth/verify-email', sensitiveLimiter, (req, res) => {
    const out = verifyEmailToken(db, req.body?.token);
    if (!out) return res.status(400).json({ code: 'INVALID_VERIFY_TOKEN', error: '驗證連結無效或已過期，請登入後重新寄送驗證信。' });
    refreshTrial(db, out.user);
    auditLog(req, 'verify_email', { userId: out.user.id, joinedGroupIds: out.joinedGroups.map((g) => g.id) });
    res.json({ ok: true, joinedGroups: out.joinedGroups.map(joinedGroupInfo) });
  });

  // 第一次登入（含 Google 登入）：一頁填完會員資料，政策沒同意或版本落後時同一頁一起同意（Sprint 52）。
  router.post('/auth/onboarding', requireAuth, (req, res) => {
    const body = req.body ?? {};
    const needsConsent = req.user.consent?.version !== POLICY_VERSION;
    if (needsConsent && body.acceptPolicy !== true) {
      return res.status(400).json({ code: 'CONSENT_REQUIRED', error: '請先閱讀並同意隱私權政策與服務條款' });
    }
    if (typeof body.name === 'string') {
      if (!body.name.trim()) return res.status(400).json({ code: 'VALIDATION_ERROR', error: '請輸入姓名' });
      req.user.name = body.name.trim().slice(0, 40);
    }
    const out = sanitizeProfile(body.profile ?? {}, { base: req.user.profile ?? {}, requireComplete: req.user.role !== 'admin' });
    if (out.error) return res.status(400).json({ code: 'PROFILE_INCOMPLETE', error: out.error });
    req.user.profile = { ...out.profile, completedAt: req.user.profile?.completedAt ?? new Date().toISOString() };
    if (needsConsent) {
      req.user.consent = { version: POLICY_VERSION, acceptedAt: new Date().toISOString() };
      auditLog(req, 'accept_policy', { version: POLICY_VERSION });
    }
    db.persist();
    res.json({ user: selfUser(req.user) });
  });

  // Google 登入是否啟用（前端決定要不要顯示按鈕）。Client ID 是公開值。
  router.get('/auth/providers', (_req, res) => {
    res.json({ googleClientId: googleClientId() || null });
  });

  // 用 Google 帳號登入或註冊（Sprint 52）。
  // - 先用 Google 的 sub 找帳號，找不到再用 Email 找。用 Email 找到的既有帳號，只有「信箱已驗證」的才自動連結；
  //   沒驗證過的不連結（避免有人先用別人的 Email 註冊密碼帳號，等本人用 Google 登入時被接管——或反過來），
  //   請對方先用密碼登入，再到「個人設定」連結 Google（/auth/google/link）。
  // - 沒有帳號時，**先不建立**：回 signupRequired，前端顯示同意政策（＋會員資料）的畫面，勾選同意後帶 acceptPolicy 再送一次才建立，
  //   同意紀錄與 Email 註冊相同（user.consent）。
  // - 只取 sub、email、name；不存任何 Google 權杖。
  // - 教練與管理員有開兩步驟驗證時，一樣要輸入驗證碼（前端用同一個 credential 再送一次）。
  // - 邀請碼的 Email 必須和 Google 帳號相同；不同時不建立帳號，請對方改用邀請上的帳號（不自動合併，避免冒用邀請）。
  router.post('/auth/google', googleLimiter, failedLoginLimiter, asyncHandler(async (req, res) => {
    const { credential, joinCode, inviteCode, acceptPolicy } = req.body || {};
    const v = await verifyGoogleIdToken(credential);
    if (!v.ok) {
      const msg = {
        GOOGLE_NOT_CONFIGURED: '目前沒有開放 Google 登入，請改用 Email 登入。',
        GOOGLE_UNAVAILABLE: '暫時無法連線到 Google，請稍後再試或改用 Email 登入。',
        EMAIL_NOT_VERIFIED: '這個 Google 帳號的 Email 尚未驗證，請改用 Email 註冊。',
        TOKEN_EXPIRED: 'Google 登入已逾時，請再按一次。',
      }[v.code] ?? 'Google 登入失敗，請再試一次。';
      return res.status(v.code === 'GOOGLE_NOT_CONFIGURED' ? 404 : v.code === 'GOOGLE_UNAVAILABLE' ? 503 : 401).json({ code: v.code, error: msg });
    }
    const { sub, email, name } = v.claims;
    let user = db.data.users.find((u) => u.googleSub === sub) ?? db.data.users.find((u) => u.email === email);
    if (user && !user.googleSub && !user.emailVerifiedAt && !user.disabled) {
      return res.status(409).json({
        code: 'LINK_REQUIRES_VERIFIED_EMAIL',
        // 這是呼叫者自己 Google 帳號的 Email（已通過 Google 驗證），回傳讓前端帶入登入表單。
        email,
        error: '這個 Email 已經用密碼註冊過了。請先用 Email 和密碼登入（忘記密碼可以寄重設連結），登入後到「個人設定」按「連結 Google 帳號」，之後就能直接用 Google 登入。',
      });
    }
    let invite = null; let inviteGroup = null; let inviteError = null;
    if (inviteCode) {
      invite = findInviteByCode(db, inviteCode);
      const usable = checkInviteUsable(db, invite);
      if (!usable.ok) {
        // 新的 Google 使用者帶著不可用的邀請（已使用、過期、已撤銷、不存在）：與 Email 註冊一樣直接擋下、不建帳號，
        // 免得人以為進班了其實變成試用帳號。已有帳號的人照常登入，原因放在 inviteError（與 Email 登入相同）。
        if (!user) return res.status(usable.status).json({ code: usable.code, error: usable.error });
        inviteError = { code: usable.code, error: usable.error };
      } else if (invite.email !== email && invite.email !== user?.email) {
        const msg = `這個邀請是寄給 ${maskEmail(invite.email)}。請用那個 Google 帳號登入，或改用 Email 註冊。`;
        if (!user) return res.status(409).json({ code: 'INVITE_EMAIL_MISMATCH', error: msg });
        inviteError = { code: 'INVITE_EMAIL_MISMATCH', error: msg };
      } else inviteGroup = usable.group;
    }
    let created = false;
    let linkedExisting = false;
    let mgr = null;
    if (!user) {
      mgr = managerInviteOf(req, res);
      if (mgr === false) return undefined;
      if (mgr && mgr.invite.email !== email) return res.status(409).json({ code: 'INVITE_EMAIL_MISMATCH', error: `這個邀請是寄給 ${maskEmail(mgr.invite.email)}。請用那個 Google 帳號登入，或改用 Email 註冊。` });
    }
    if (user) {
      if (user.disabled) return res.status(403).json({ code: 'ACCOUNT_DISABLED', error: '此帳號已停用，請聯絡管理員' });
      if (user.googleSub && user.googleSub !== sub) return res.status(409).json({ code: 'GOOGLE_ACCOUNT_MISMATCH', error: '這個 Email 已連結另一個 Google 帳號，請改用 Email 登入。' });
      const lockedMs = loginGuard.lockedFor(user.email);
      if (lockedMs > 0) return lockedResponse(res, lockedMs);
      if (user.totp?.enc) {
        const supplied = String(req.body?.totpCode ?? '').trim();
        if (!supplied) return res.status(401).json({ code: 'TOTP_REQUIRED', error: '請輸入驗證 App 上的 6 位數驗證碼（或備用碼）' });
        const secret = decryptSecret(user.totp.enc, jwtSecret);
        const step = secret ? verifyTotp(secret, supplied, Date.now(), user.totp.lastStep ?? -1) : null;
        if (step != null) user.totp.lastStep = step;
        else if (!consumeRecoveryCode(user.totp, supplied)) {
          loginGuard.fail(user.email);
          return res.status(401).json({ code: 'INVALID_TOTP', error: '驗證碼不正確，請再試一次' });
        }
      }
      loginGuard.success(user.email);
      if (!user.googleSub) {
        linkedExisting = true;
        user.googleSub = sub;
        user.googleLinkedAt = new Date().toISOString();
        auditLog({ ...req, user }, 'link_google_account', {});
      }
      if (!user.emailVerifiedAt) user.emailVerifiedAt = new Date().toISOString();
    } else {
      if (joinCode && !invite) {
        const target = findGroupByJoinCode(db, joinCode);
        const blocked = target ? joinRestriction(target, { email }) : null;
        if (blocked) return res.status(blocked.status).json({ code: blocked.code, error: blocked.error });
      }
      // 建立帳號前一定要先同意政策（與 Email 註冊相同，伺服器強制）。還沒同意就只回 Google 帶來的姓名與 Email，不建帳號、不給登入。
      if (acceptPolicy !== true) {
        return res.json({ signupRequired: true, email, name: name || email.split('@')[0] });
      }
      const prof = sanitizeProfile(req.body?.profile ?? {});
      user = {
        id: randomUUID(), name: (name || email.split('@')[0]).slice(0, 40), email, passwordHash: null, role: 'user',
        createdAt: new Date().toISOString(), googleSub: sub, googleLinkedAt: new Date().toISOString(), emailVerifiedAt: new Date().toISOString(),
        consent: { version: POLICY_VERSION, acceptedAt: new Date().toISOString() },
      };
      if (typeof req.body?.name === 'string' && req.body.name.trim()) user.name = req.body.name.trim().slice(0, 40);
      if (prof.profile && Object.keys(prof.profile).length) {
        user.profile = prof.profile;
        if (isProfileComplete(user)) user.profile.completedAt = user.createdAt;
      }
      if (looksLikeTest(user)) user.isTest = true;
      db.data.users.push(user);
      created = true;
    }
    let joinedGroup = null; let joinError = null;
    if (invite && inviteGroup) joinedGroup = claimInvite(db, invite, user, inviteGroup);
    else if (joinCode) {
      const target = findGroupByJoinCode(db, joinCode);
      joinError = target && !created ? joinRestriction(target, { email: user.email, userId: user.id }) : null;
      if (!joinError) joinedGroup = joinGroupByCode(db, user, joinCode);
    }
    if (created && !joinedGroup && !mgr) {
      user.trial = true;
      // 專用入口（/company-check）進來的新帳號：只開放企業 AI 成熟度評測（見 lib/trial.js）。
      if (ENTRY_IDS.has(req.body?.entry)) user.entry = req.body.entry;
    }
    if (joinedGroup) refreshTrial(db, user);
    db.persist();
    setAuthCookie(res, user);
    res.status(created ? 201 : 200).json({
      user: selfUser(user), created, ...(linkedExisting && { linkedExisting: true }), joinedGroup: joinedGroupInfo(joinedGroup),
      ...(inviteError && { inviteError }),
      ...(joinError && { joinError: { code: joinError.code, error: joinError.error } }),
    });
  }));

  // 專用入口的 Email 登入連結（lib/entryLink.js）：不用設密碼。這裡只負責「寄信」，一律回同樣的成功畫面，
  // 不讓人探測哪些 Email 有帳號；真正建帳號、登入在 verify（點了信裡的連結才做）。
  const entryCooldown = createEntryCooldown();
  router.post('/auth/entry-link', entrySendLimiter, asyncHandler(async (req, res) => {
    const { email: bodyEmail, name, entry, acceptPolicy } = req.body || {};
    if (!ENTRY_IDS.has(entry)) return res.status(400).json({ code: 'VALIDATION_ERROR', error: '入口不正確' });
    const email = normalizeEmail(bodyEmail);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Email 格式不正確' });
    }
    if (acceptPolicy !== true) {
      return res.status(400).json({ code: 'CONSENT_REQUIRED', error: '請先閱讀並同意隱私權政策與服務條款' });
    }
    if (!isMailConfigured()) {
      return res.status(503).json({ code: 'MAIL_NOT_CONFIGURED', error: '目前無法寄送登入連結，請改用 Google 帳號繼續，或寫信到 info@rong-rise.com。' });
    }
    const wait = entryCooldown.hit(email);
    if (wait > 0) {
      return res.status(429).json({ code: 'ENTRY_LINK_COOLDOWN', error: `剛寄過了，請查看信箱（含垃圾信件匣），或 ${Math.ceil(wait / 1000)} 秒後再試。`, retryAfterSeconds: Math.ceil(wait / 1000) });
    }
    const cleanName = typeof name === 'string' ? name.trim().slice(0, 40) : '';
    // 背景寄信：回應時間不因「有沒有帳號」而不同。寄失敗只記日誌（mailer 的觀察者會記到管理員工作台）。
    sendEntryLinkMail(db, { email, name: cleanName, entry, consent: { version: POLICY_VERSION, acceptedAt: new Date().toISOString() } })
      .catch((err) => console.error('[entry-link] send failed', err?.message ?? err));
    res.json({ ok: true });
  }));

  router.post('/auth/entry-link/verify', entryDoneLimiter, failedLoginLimiter, asyncHandler(async (req, res) => {
    const rec = consumeEntryLink(db, req.body?.token);
    if (!rec || !ENTRY_IDS.has(rec.entry)) {
      return res.status(400).json({ code: 'LINK_INVALID', error: '這個連結已經失效或用過了，請回到頁面重新寄一封。' });
    }
    const state = entryAccountState(db, rec.email);
    if (state === 'blocked') {
      return res.status(403).json({ code: 'LINK_NOT_ALLOWED', error: '這個 Email 已經有帳號，請從登入頁登入。' });
    }
    let user = db.data.users.find((u) => u.email === rec.email);
    let created = false;
    if (!user) {
      user = {
        id: randomUUID(), name: (rec.name || rec.email.split('@')[0]).slice(0, 40), email: rec.email, passwordHash: null, role: 'user',
        createdAt: new Date().toISOString(), emailVerifiedAt: new Date().toISOString(),
        consent: { version: rec.consent?.version ?? POLICY_VERSION, acceptedAt: rec.consent?.acceptedAt ?? new Date().toISOString() },
        trial: true, entry: rec.entry,
      };
      if (looksLikeTest(user)) user.isTest = true;
      db.data.users.push(user);
      created = true;
    }
    refreshTrial(db, user);
    db.persist();
    setAuthCookie(res, user);
    res.status(created ? 201 : 200).json({ user: selfUser(user), created });
  }));

  // 已登入（用密碼）的人把 Google 帳號連到自己的平台帳號：Google 帳號的 Email 必須和平台帳號相同。
  // 這是未驗證信箱的舊帳號改用 Google 登入的路：本人已用密碼證明身分，Google 再證明擁有這個信箱。
  router.post('/auth/google/link', requireAuth, sensitiveLimiter, asyncHandler(async (req, res) => {
    const v = await verifyGoogleIdToken(req.body?.credential);
    if (!v.ok) return res.status(v.code === 'GOOGLE_NOT_CONFIGURED' ? 404 : 401).json({ code: v.code, error: 'Google 驗證失敗，請再試一次。' });
    const { sub, email } = v.claims;
    const owner = db.data.users.find((u) => u.googleSub === sub);
    if (owner && owner.id !== req.user.id) return res.status(409).json({ code: 'GOOGLE_ALREADY_LINKED', error: '這個 Google 帳號已經連結到另一個平台帳號。' });
    if (req.user.googleSub && req.user.googleSub !== sub) return res.status(409).json({ code: 'GOOGLE_ACCOUNT_MISMATCH', error: '你的帳號已連結另一個 Google 帳號。' });
    if (email !== req.user.email) {
      return res.status(409).json({ code: 'GOOGLE_EMAIL_MISMATCH', error: `請用 Email 是 ${maskEmail(req.user.email)} 的 Google 帳號連結。` });
    }
    req.user.googleSub = sub;
    req.user.googleLinkedAt = req.user.googleLinkedAt ?? new Date().toISOString();
    if (!req.user.emailVerifiedAt) req.user.emailVerifiedAt = new Date().toISOString();
    db.persist();
    auditLog(req, 'link_google_account', {});
    res.json({ user: selfUser(req.user) });
  }));

  router.get('/auth/me', requireAuth, (req, res) => {
    res.json({ user: selfUser(req.user) });
  });

  router.patch('/auth/profile', requireAuth, (req, res) => {
    const { name, preferences } = req.body ?? {};
    if (name !== undefined) {
      if (!name.trim()) return res.status(400).json({ error: '姓名不可為空' });
      req.user.name = name.trim();
    }
    if (preferences !== undefined && preferences && typeof preferences === 'object') {
      req.user.preferences = { ...(req.user.preferences ?? {}), ...sanitizePreferences(preferences) };
    }
    // 會員資料修改（個人設定）：已填完的必填欄位不能清空。
    if (req.body?.profile && typeof req.body.profile === 'object') {
      const wasComplete = isProfileComplete(req.user);
      const out = sanitizeProfile(req.body.profile, { base: req.user.profile ?? {}, requireComplete: wasComplete });
      if (out.error) return res.status(400).json({ code: 'PROFILE_INCOMPLETE', error: out.error });
      req.user.profile = out.profile;
      if (!wasComplete && isProfileComplete(req.user)) req.user.profile.completedAt = new Date().toISOString();
    }
    db.persist();
    res.json({ user: selfUser(req.user) });
  });

  router.post('/auth/password', requireAuth, sensitiveLimiter, asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body ?? {};
    if ((newPassword || '').length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ error: `新密碼至少需 ${MIN_PASSWORD_LENGTH} 碼` });
    }
    const weakNew = passwordProblem(newPassword, req.user.email);
    if (weakNew) return res.status(400).json({ code: 'WEAK_PASSWORD', error: weakNew });
    // 改密碼要輸入目前密碼：被偷走的 session 不能拿這個端點無限次猜，同樣套用帳號鎖定。
    if (!req.user.passwordHash) {
      return res.status(400).json({ code: 'NO_PASSWORD', error: '你是用 Google 登入，還沒有設定密碼。要設定密碼，請到「個人設定 → 變更密碼」按「設定密碼」，我們會寄一封信給你。' });
    }
    const guardKey = `pw:${req.user.id}`;
    const lockedMs = loginGuard.lockedFor(guardKey);
    if (lockedMs > 0) return lockedResponse(res, lockedMs);
    if (!(await verifyPassword(currentPassword || '', req.user.passwordHash))) {
      loginGuard.fail(guardKey);
      return res.status(401).json({ error: '目前密碼不正確' });
    }
    loginGuard.success(guardKey);
    req.user.passwordHash = await hashPassword(newPassword);
    // 撤銷這個帳號目前所有已簽發的登入 token（例如外流的舊 cookie），
    // 再馬上為「這次請求本身」重發一份新 cookie，使用者不會被自己的操作登出。
    revokeUserTokens(req.user);
    db.persist();
    setAuthCookie(res, req.user);
    res.json({ ok: true });
  }));

  // ── 兩步驟驗證（教練、管理員）──────────────────────────
  router.get('/auth/2fa', requireAuth, (req, res) => {
    res.json({ available: TOTP_ROLES.has(req.user.role), enabled: Boolean(req.user.totp?.enc), recoveryRemaining: req.user.totp?.recovery?.length ?? 0 });
  });

  router.post('/auth/2fa/setup', requireAuth, sensitiveLimiter, (req, res) => {
    if (!TOTP_ROLES.has(req.user.role)) return res.status(403).json({ code: 'FORBIDDEN', error: '兩步驟驗證目前只提供教練與管理員' });
    if (req.user.totp?.enc) return res.status(409).json({ code: 'ALREADY_ENABLED', error: '已經啟用，要重新設定請先停用' });
    const secret = newSecret();
    req.user.totpPending = encryptSecret(secret, jwtSecret);
    db.persist();
    res.json({ secret, otpauthUrl: otpauthUrl(secret, req.user.email) });
  });

  router.post('/auth/2fa/enable', requireAuth, sensitiveLimiter, (req, res) => {
    const secret = req.user.totpPending ? decryptSecret(req.user.totpPending, jwtSecret) : null;
    if (!secret) return res.status(400).json({ code: 'NO_PENDING', error: '請先按「開始設定」取得密鑰' });
    const step = verifyTotp(secret, req.body?.code);
    if (step == null) return res.status(400).json({ code: 'INVALID_TOTP', error: '驗證碼不正確，請確認手機時間正確後再試' });
    const { codes, hashes } = newRecoveryCodes();
    req.user.totp = { enc: req.user.totpPending, enabledAt: new Date().toISOString(), lastStep: step, recovery: hashes };
    delete req.user.totpPending;
    revokeUserTokens(req.user); // 其他裝置的登入全部失效，這次的裝置重發
    db.persist();
    setAuthCookie(res, req.user);
    auditLog(req, 'enable_2fa');
    res.json({ ok: true, recoveryCodes: codes });
  });

  router.post('/auth/2fa/disable', requireAuth, sensitiveLimiter, asyncHandler(async (req, res) => {
    if (!req.user.totp?.enc) return res.json({ ok: true });
    const guardKey = `2fa:${req.user.id}`;
    const lockedMs = loginGuard.lockedFor(guardKey);
    if (lockedMs > 0) return lockedResponse(res, lockedMs);
    const secret = decryptSecret(req.user.totp.enc, jwtSecret);
    const okCode = secret && (verifyTotp(secret, req.body?.code, Date.now(), req.user.totp.lastStep ?? -1) != null || consumeRecoveryCode(req.user.totp, String(req.body?.code ?? '')));
    if (!(await verifyPassword(req.body?.password || '', req.user.passwordHash)) || !okCode) {
      loginGuard.fail(guardKey);
      return res.status(401).json({ code: 'INVALID_CREDENTIALS', error: '密碼或驗證碼不正確' });
    }
    loginGuard.success(guardKey);
    delete req.user.totp;
    db.persist();
    auditLog(req, 'disable_2fa');
    res.json({ ok: true });
  }));

  // 登出所有裝置：撤銷這個帳號已簽發的全部 token（含外流或忘了登出的），並讓「這次請求的裝置」保持登入。
  router.post('/auth/logout-all', requireAuth, sensitiveLimiter, (req, res) => {
    revokeUserTokens(req.user);
    db.persist();
    setAuthCookie(res, req.user);
    auditLog(req, 'logout_all_devices');
    res.json({ ok: true });
  });

  // 忘記密碼：寄重設連結到 Email（見 lib/passwordReset.js）。對外回應與回應時間都不透露有沒有這個帳號；
  // 沒有設定寄信服務時回 503，前端改顯示聯絡信箱。
  router.post('/auth/forgot-password', sensitiveLimiter, asyncHandler(async (req, res) => {
    const email = String(req.body?.email ?? '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Email 格式不正確' });
    // 沒設定寄信：對所有人一樣（不是帳號相關的資訊）。
    if (!isMailConfigured()) return res.status(503).json({ code: 'MAIL_NOT_CONFIGURED', error: '系統目前無法寄信，請寫信到 info@rong-rise.com 請我們協助重設。' });
    // 先回應、寄信放背景：回應時間與有沒有這個帳號無關（B4）。
    queuePasswordReset(db, email);
    res.json({ ok: true });
  }));

  // Google 登入、還沒有密碼的人，在個人設定按「設定密碼」：寄帶連結的信到自己的 Email，點連結後自己設定（不必管理員幫忙）。
  router.post('/auth/password/set-request', requireAuth, sensitiveLimiter, asyncHandler(async (req, res) => {
    if (req.user.passwordHash) return res.status(400).json({ code: 'HAS_PASSWORD', error: '你已經有密碼了，要修改請用「變更密碼」。' });
    const out = await requestPasswordReset(db, req.user.email, { purpose: 'set-password' });
    if (out.status === 'mail_not_configured') return res.status(503).json({ code: 'MAIL_NOT_CONFIGURED', error: '系統目前無法寄信，請寫信到 info@rong-rise.com 請我們協助設定密碼。' });
    if (out.status === 'send_failed') return res.status(502).json({ code: 'MAIL_SEND_FAILED', error: '寄信失敗，請稍後再試，或寫信到 info@rong-rise.com。' });
    if (out.status === 'skipped') return res.status(429).json({ code: 'RESET_COOLDOWN', error: '剛寄出一封，請 1 分鐘後再試，也請檢查垃圾信件匣。' });
    auditLog(req, 'request_set_password', {});
    res.json({ ok: true });
  }));

  router.post('/auth/reset-password', sensitiveLimiter, asyncHandler(async (req, res) => {
    const { token, newPassword } = req.body ?? {};
    if (!token || (newPassword || '').length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: `重設連結或新密碼不正確（密碼至少 ${MIN_PASSWORD_LENGTH} 碼）` });
    }
    const h = hashToken(token);
    const user = db.data.users.find(
      (u) => u.resetTokenHash === h && (u.resetTokenExpires || 0) > Date.now(),
    );
    if (!user || user.disabled) return res.status(400).json({ code: 'INVALID_RESET_TOKEN', error: '重設連結無效或已過期，請回到登入頁按「忘記密碼」重新寄送' });
    const weakReset = passwordProblem(newPassword, user.email);
    if (weakReset) return res.status(400).json({ code: 'WEAK_PASSWORD', error: weakReset });
    user.passwordHash = await hashPassword(newPassword);
    delete user.resetTokenHash;
    delete user.resetTokenExpires;
    // 重設密碼代表原密碼可能已外洩，順便撤銷這個帳號現有的所有登入 session。
    revokeUserTokens(user);
    db.persist();
    res.json({ ok: true });
  }));

  return router;
}
