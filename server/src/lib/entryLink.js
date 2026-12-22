// 專用入口（/company-check）的「Email 登入連結」：不用設密碼，點信裡的連結就進來。
//
// 給陌生用戶（中小企業主管）用：Email → 收信 → 點連結，三步就能開始作答，不用先想密碼、也不用先填公司職稱。
// 安全做法與重設密碼、Email 驗證相同：
//   - 連結裡的權杖只存雜湊，30 分鐘內有效、只能用一次；同一個 Email 重寄會讓舊連結失效。
//   - 點連結等於證明「這個 Email 是本人的」，所以新帳號直接標為已驗證。
//   - 建立帳號前一定要勾選同意隱私權政策與服務條款（請求時記下同意的時間與版本，伺服器強制）。
//   - 已經有帳號的 Email 只有「一般學員、沒開兩步驟驗證、信箱已驗證」才能用連結登入；教練、管理員、有兩步驟驗證的、
//     或用密碼註冊但信箱沒驗證的帳號一律不能（避免有人先用別人的 Email 註冊密碼帳號，再等本人點連結進去）。
//     這些情況信裡只會說「請從登入頁登入」，回應畫面與一般情況相同，不讓人探測誰有帳號。
import { randomBytes } from 'node:crypto';
import { hashToken } from './helpers.js';
import { appBaseUrl, sendMail, isMailConfigured } from './mailer.js';

export const ENTRY_LINK_TTL_MS = 30 * 60 * 1000;
export const ENTRY_LINK_COOLDOWN_MS = 60 * 1000;
export { ENTRY_IDS } from './trial.js';

/** 這個 Email 現在能不能用連結登入。'new'＝還沒有帳號；'ok'＝已有帳號且可以；'blocked'＝已有帳號但不行。 */
export function entryAccountState(db, email) {
  const user = (db.data.users ?? []).find((u) => u.email === email);
  if (!user) return 'new';
  // 申請刪除中的帳號可以用連結登入：沒有密碼的人只有這條路能在 7 天內取消（登入後只能取消或下載，authContext 強制）。
  if (user.disabled) return 'blocked';
  if (user.role !== 'user' || user.totp?.enc) return 'blocked';
  if (!user.emailVerifiedAt) return 'blocked';
  return 'ok';
}

/**
 * 同一個 Email 60 秒內不重寄。只放在記憶體、只記雜湊，而且「不管有沒有帳號、能不能用連結」都一樣記：
 * 若依資料庫裡的連結紀錄判斷，不能用連結登入的帳號（教練、管理員…）不會有紀錄、第二次也不回 429，就能被分辨出來。
 */
export function createEntryCooldown() {
  const last = new Map();
  return {
    /** 回傳還要等幾毫秒；0 表示可以寄，同時記下這一次。 */
    hit(email, now = Date.now()) {
      for (const [k, at] of last) if (now - at >= ENTRY_LINK_COOLDOWN_MS) last.delete(k);
      const key = hashToken(email);
      const at = last.get(key);
      if (at !== undefined) return ENTRY_LINK_COOLDOWN_MS - (now - at);
      last.set(key, now);
      return 0;
    },
  };
}

export function issueEntryLink(db, { email, name, entry, consent, now = Date.now() }) {
  const token = randomBytes(24).toString('hex');
  const list = (db.data.entryLinks ??= []);
  // 舊連結失效：同一個 Email 同一時間只有一條有效的。
  db.data.entryLinks = list.filter((l) => l.email !== email);
  db.data.entryLinks.push({
    id: hashToken(token).slice(0, 16),
    tokenHash: hashToken(token),
    email, name: name || '', entry,
    consent, // { version, acceptedAt }
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ENTRY_LINK_TTL_MS).toISOString(),
    usedAt: null,
  });
  db.persist();
  return token;
}

/** 用掉一條連結。無效、過期或已用過回 null。 */
export function consumeEntryLink(db, token, now = Date.now()) {
  if (typeof token !== 'string' || !token) return null;
  const h = hashToken(token);
  const rec = (db.data.entryLinks ?? []).find((l) => l.tokenHash === h);
  if (!rec || rec.usedAt || Date.parse(rec.expiresAt) < now) return null;
  rec.usedAt = new Date(now).toISOString();
  db.persist();
  return rec;
}

export const entryLinkUrl = (token, entry) => `${appBaseUrl()}/${entry}?link=${encodeURIComponent(token)}`;

const FOOTER = ['', '需要協助？請寫信到 info@rong-rise.com。'];

export function buildEntryLinkMail({ to, name, token, entry }) {
  return {
    to,
    subject: '【榕光評測】點這裡開始您的企業 AI 成熟度評測',
    text: [
      `${name ? `${name} 您好` : '您好'}：`,
      '',
      '請點下面的連結開始作答（30 分鐘內有效，只能用一次，不需要設定密碼）：',
      entryLinkUrl(token, entry),
      '',
      '評測約 9 分鐘，作答會自動儲存。這個連結只能用一次；之後要回來接著填，請到下面的網址用同一個 Email 再寄一封（或用 Google 登入）：',
      `${appBaseUrl()}/${entry}`,
      '如果不是您本人要求的，請忽略這封信，不會有任何變動。',
      ...FOOTER,
    ].join('\n'),
  };
}

export function buildEntryBlockedMail({ to, entry }) {
  return {
    to,
    subject: '【榕光評測】這個 Email 已經有帳號了',
    text: [
      '您好：',
      '',
      '我們收到這個 Email 要求登入連結。不過這個 Email 已經有一個榕光評測帳號，請直接從登入頁登入：',
      `${appBaseUrl()}/login`,
      '',
      '忘記密碼的話，可以在登入頁按「忘記密碼」寄重設連結；有用 Google 登入的話，按「使用 Google 帳號繼續」即可。',
      '如果不是您本人要求的，請忽略這封信，不會有任何變動。',
      ...FOOTER,
    ].join('\n'),
  };
}

/** 寄登入連結（或「請從登入頁登入」）。不丟例外，回傳 { ok }。 */
export async function sendEntryLinkMail(db, { email, name, entry, consent }, { send = sendMail, configured = isMailConfigured() } = {}) {
  if (!configured) return { ok: false, code: 'MAIL_NOT_CONFIGURED' };
  // 已有帳號但不能用連結登入的：只寄「請從登入頁登入」，不建立連結。
  if (entryAccountState(db, email) === 'blocked') return send(buildEntryBlockedMail({ to: email, entry }));
  const token = issueEntryLink(db, { email, name, entry, consent });
  return send(buildEntryLinkMail({ to: email, name, token, entry }));
}
