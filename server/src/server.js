import { randomUUID } from 'node:crypto';
import { createApp } from './app.js';
import { createDb } from './db.js';
import { hashPassword } from './auth.js';
import { checkAndAlert } from './lib/health.js';
import { isMailConfigured } from './lib/mailer.js';
import { sendPulseRaterReminders, sendPulseNudges } from './lib/pulse360.js';
import { sendDueRetestReminders, sendGoalNudges, sendPracticeNudges, sendReflectionReminders } from './lib/notifications.js';
import { purgeDueDeletions } from './lib/accountDeletion.js';
import { sweepStaleRecords, runInactiveAccounts, DEFAULT_AUDIT_RETENTION_DAYS } from './lib/retention.js';
import { sendDueCourseFollowUps, sendFollowUpNudges } from './lib/courseFollowUp.js';
import { senderFactory, pruneReminderLog } from './lib/reminders.js';
import { sendClientDigests } from './lib/clientPmMail.js';
import { sendPlanReminders } from './lib/planReminders.js';
import { sendGroupDeadlineReminders, sendNoGoalNudges, sendRaterNudges } from './lib/autoReminders.js';

const PORT = Number(process.env.PORT) || 3001;
const JWT_SECRET = process.env.JWT_SECRET;
const DB_PATH = process.env.DB_PATH || './data/db.json';
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'admin@demo.tw').trim().toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin1234';

if (!JWT_SECRET) {
  console.error('✗ 缺少必要環境變數 JWT_SECRET（請設定一段夠長的隨機字串）');
  process.exit(1);
}
if (JWT_SECRET.length < 32) {
  console.error('✗ JWT_SECRET 長度不足（至少需 32 個字元）');
  process.exit(1);
}

const db = createDb(DB_PATH);

// 首次啟動建立管理員種子帳號。
if (!db.data.users.some((u) => u.role === 'admin')) {
  // 正式環境不允許用預設管理員密碼「建立」管理員：資料庫檔案路徑設錯或被刪掉時，會走到這裡
  // 以空庫啟動，只印警告太容易被忽略。（已經有管理員的既有資料庫不受影響，不會因此起不來。）
  if (process.env.NODE_ENV === 'production' && (!process.env.ADMIN_PASSWORD || ADMIN_PASSWORD === 'admin1234')) {
    console.error('✗ 資料庫裡沒有管理員，且正式環境未設定 ADMIN_PASSWORD（不可使用預設值）。' +
      '請確認 DB_PATH 指向正確的資料庫檔案；若是全新安裝，請在 .env 設定 ADMIN_EMAIL 與 ADMIN_PASSWORD。');
    process.exit(1);
  }
  db.data.users.push({
    id: randomUUID(),
    name: '系統管理員',
    email: ADMIN_EMAIL,
    passwordHash: await hashPassword(ADMIN_PASSWORD),
    role: 'admin',
    createdAt: new Date().toISOString(),
  });
  db.persist();
  console.log(`✓ 已建立管理員帳號：${ADMIN_EMAIL}`);
  if (!process.env.ADMIN_PASSWORD) {
    console.warn('⚠️  正在使用預設管理員密碼 admin1234，正式環境請設定 ADMIN_PASSWORD！');
  }
}

const TRUST_PROXY = Number(process.env.TRUST_PROXY) || 0;

const app = createApp({
  db,
  jwtSecret: JWT_SECRET,
  secureCookies: process.env.NODE_ENV === 'production',
  trustProxy: TRUST_PROXY,
  staticDir: process.env.STATIC_DIR || '',
  cspMode: process.env.CSP_MODE || 'report-only',
  // 會員資料沒填完不能使用（Sprint 52）。PROFILE_GATE=off 可暫時關閉（例如緊急維運），正式環境不要關。
  enforceProfile: process.env.PROFILE_GATE !== 'off',
});

// 自助刪除帳號（Sprint 39）：7 天等待期到了就永久刪除。跟寄信無關，啟動時與每小時各檢查一次。
const runAccountPurge = () => {
  try {
    const n = purgeDueDeletions(db);
    if (n) console.log(`[account] 已永久刪除 ${n} 個到期的帳號`);
  } catch (err) { console.error('[account] 刪除到期帳號失敗', err?.message ?? err); }
};
runAccountPurge();
setInterval(runAccountPurge, 60 * 60 * 1000).unref();

// 保存期限（lib/retention.js）：清過期紀錄；閒置帳號生命週期預設關閉（INACTIVE_ACCOUNT_MONTHS=0）。
// 稽核紀錄預設保留 365 天（AUDIT_RETENTION_DAYS，0＝永久）。
const runRetention = async () => {
  try {
    const removed = sweepStaleRecords(db, { auditRetentionDays: process.env.AUDIT_RETENTION_DAYS !== undefined ? Number(process.env.AUDIT_RETENTION_DAYS) : DEFAULT_AUDIT_RETENTION_DAYS });
    if (Object.keys(removed).length) console.log('[retention] 已清理過期紀錄', JSON.stringify(removed));
    const r = await runInactiveAccounts(db);
    if (r.noticed || r.scheduled) console.log(`[retention] 閒置帳號：通知 ${r.noticed}、排定刪除 ${r.scheduled}、因登入而保留 ${r.cleared}`);
  } catch (err) { console.error('[retention] 清理失敗', err?.message ?? err); }
};
runRetention();
setInterval(runRetention, 60 * 60 * 1000).unref();

app.listen(PORT, () => {
  console.log(`✓ AI 評測 API 已啟動，監聽 :${PORT}（資料檔：${DB_PATH}）`);
  if (TRUST_PROXY === 0) {
    console.warn('⚠️  TRUST_PROXY 未設定（目前為 0，不信任任何代理標頭）。若部署在 Nginx/Traefik 等反向代理' +
      '之後，registration/login 的 rate limit 會把所有使用者算成同一個來源 IP。請在 .env 設定 TRUST_PROXY' +
      '（本站 Traefik→Nginx 兩層皆走 loopback，經確認應為 2），並於部署後從外部網路實測 req.ip 確為使用者真實位址。');
  }
});

// ── 外部依賴主動告警（Sprint 6 驗收條件 6.1、6.2）─────────────────
// 排程放在這裡而不是 createApp()：createApp() 同時給測試用，每個測試檔都會建一個
// app，排程放進去會在測試裡到處留下 setInterval。設成 0 可以關閉。
const HEALTH_CHECK_INTERVAL_MINUTES = Number(process.env.HEALTH_CHECK_INTERVAL_MINUTES ?? 5);
if (HEALTH_CHECK_INTERVAL_MINUTES > 0) {
  const runHealthWatch = () => {
    checkAndAlert(db, { adminEmail: ADMIN_EMAIL })
      .then(({ baseline, changes }) => {
        if (baseline) console.log('✓ 健康檢查：已記錄基準狀態');
        for (const c of changes) console.log(`[health-watch] ${c.label} → ${c.ok ? '恢復' : '異常'}`);
      })
      .catch((err) => console.error('[health-watch] 檢查失敗', err?.message ?? err));
  };
  runHealthWatch(); // 開機先跑一次，不必等第一個間隔
  setInterval(runHealthWatch, HEALTH_CHECK_INTERVAL_MINUTES * 60 * 1000).unref();
}
// ── 自動提醒（Sprint 7、25、37、2026-12「學員互動機制」）────────────────
// 全部依「優先順序」依序執行，並共用 lib/reminders.js 的規則：每位學員每 7 天最多 1 則（Email 或 LINE），
// 超過就延後到下次排程（不記已寄）；順序越前面的越先用掉本週額度。預設每小時檢查一次，設成 0 可以關閉。
// 會後反思提醒（教練會談的交件期限）屬交易型通知，不受每週上限影響。
const NOTIFY_INTERVAL_MINUTES = Number(process.env.NOTIFY_INTERVAL_MINUTES ?? 60);
if (NOTIFY_INTERVAL_MINUTES > 0) {
  let running = false;
  const runAllReminders = async () => {
    if (running) return; // 上一輪還沒跑完（寄信很慢）就跳過，避免重疊
    running = true;
    const createSender = senderFactory(db);
    const steps = [
      ['班級作答期限提醒', () => sendGroupDeadlineReminders(db, { createSender })],
      ['複測提醒', () => sendDueRetestReminders(db, { send: createSender('retest') })],
      ['課後追蹤信', () => sendDueCourseFollowUps(db, { send: createSender('course-follow-up') })],
      ['課後追蹤再提醒', () => sendFollowUpNudges(db, { send: createSender('course-follow-up-nudge') })],
      ['360° 評分者提醒', () => sendRaterNudges(db, { createSender })],
      ['追蹤 360° 評分者提醒', () => sendPulseRaterReminders(db, { createSender })],
      ['選目標提醒', () => sendNoGoalNudges(db, { createSender })],
      ['目標回報提醒', () => sendGoalNudges(db, { send: createSender('goal-nudge') })],
      ['微練習提醒', () => sendPracticeNudges(db, { send: createSender('practice-nudge') })],
      ['追蹤 360° 可以發起的提醒', () => sendPulseNudges(db, { createSender })],
      ['發展計畫提醒', () => sendPlanReminders(db, { createSender })],
      ['客戶窗口每週摘要', () => sendClientDigests(db, { createSender })],
      ['會後反思提醒', () => sendReflectionReminders(db)],
    ];
    for (const [label, run] of steps) {
      try {
        const { sent = 0, failed = 0, deferred = 0 } = await run();
        if (sent || failed || deferred) console.log(`[notify] ${label}：寄出 ${sent}、失敗 ${failed}、因每週上限延後 ${deferred}`);
      } catch (err) {
        console.error(`[notify] ${label}失敗`, err?.message ?? err);
      }
    }
    try { pruneReminderLog(db); } catch (err) { console.error('[notify] 清理提醒紀錄失敗', err?.message ?? err); }
    running = false;
  };
  runAllReminders();
  setInterval(runAllReminders, NOTIFY_INTERVAL_MINUTES * 60 * 1000).unref();
}

if (!isMailConfigured()) {
  console.warn('⚠️  未設定 SMTP（SMTP_HOST／SMTP_USER／SMTP_PASS）：異常告警信、教練「寄送提醒信」、' +
    '學員的複測提醒與評語通知都會停用（其他功能不受影響）。');
}
