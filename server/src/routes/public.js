import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { getGroupPhase } from '../lib/helpers.js';
import { findGroupByJoinCode } from '../lib/joinCode.js';
import { findInviteByCode, checkInviteUsable } from '../lib/memberInvites.js';
import { findActiveLinkByCode } from '../lib/styleCompare.js';

/**
 * 完全不需要登入的公開查詢端點。QR 報到連結在使用者登入/註冊前就要先顯示
 * 「您正在加入哪個班級」，所以必須存在一個 requireAuth 之外的查詢路徑——
 * 但也因此格外要小心絕對不能洩漏成員名單、成績或任何非公開資訊，只回傳
 * 班級與評量的顯示用資訊。
 *
 * @param {{db}} deps
 */
export function createPublicRouter({ db }) {
  const router = Router();

  // 防止暴力枚舉報到代碼。每個 createApp() 各自建立一份，維持與其他 limiter
  // 一致的慣例（測試互不干擾）。
  const joinLookupLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    skipSuccessfulRequests: true, // 只算查不到的：全班同一個 Wi-Fi 一起掃 QR 時，成功的也算會把第 31 人擋掉
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: '請求過於頻繁，請稍後再試' },
  });

  // DISC 風格對照連結的落地頁：只回邀請人的姓名（對方分享連結就是要讓你知道是誰），不含風格或任何結果。
  router.get('/style-compare/:code', joinLookupLimiter, (req, res) => {
    const link = findActiveLinkByCode(db, req.params.code);
    const owner = link && db.data.users.find((u) => u.id === link.ownerId && !u.disabled && !u.deletionScheduledFor);
    if (!owner) return res.status(404).json({ code: 'INVALID_COMPARE_LINK', error: '這個對照連結無效、已過期或已被收回。' });
    res.json({ ownerName: owner.name, expiresAt: link.expiresAt });
  });

  router.get('/join/:code', joinLookupLimiter, (req, res) => {
    const group = findGroupByJoinCode(db, req.params.code);
    if (!group) return res.status(404).json({ code: 'INVALID_CODE', error: '報到連結無效或已失效，請向講師確認' });
    const assessment = (db.data.assessments ?? []).find((a) => a.id === group.assessmentId);
    res.json({
      groupName: group.name,
      companyName: group.companyName || '',
      assessmentId: group.assessmentId,
      assessmentName: assessment?.name ?? group.assessmentId,
      phase: getGroupPhase(group),
      // 報到限制：讓註冊頁事先說明「要用哪種 Email」與「名額是否已滿」，不必等註冊失敗才知道。
      emailDomains: group.joinEmailDomains ?? [],
      full: Boolean(group.maxMembers && (group.memberIds ?? []).length >= group.maxMembers),
    });
  });

  // 邀請連結落地頁：註冊前先顯示「誰邀請你加入哪個班」，並預填被邀請的 Email 與姓名。
  // 持有邀請碼才查得到；有限流，且只回顯示用資訊（不含成員、成績、其他邀請）。
  router.get('/invite/:code', joinLookupLimiter, (req, res) => {
    const invite = findInviteByCode(db, req.params.code);
    const usable = checkInviteUsable(db, invite);
    if (!usable.ok) return res.status(usable.status).json({ code: usable.code, error: usable.error });
    const group = usable.group;
    const assessment = (db.data.assessments ?? []).find((a) => a.id === group.assessmentId);
    const accountExists = db.data.users.some((u) => u.email === invite.email);
    res.json({
      groupName: group.name,
      companyName: group.companyName || '',
      coachName: group.coachName || '',
      assessmentName: assessment?.name ?? group.assessmentId,
      email: invite.email,
      name: invite.name,
      expiresAt: invite.expiresAt,
      accountExists,
    });
  });

  return router;
}
