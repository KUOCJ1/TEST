import { createOperatorRouter, createOperatorContext } from './routes/operator.js';
import { createOperatorAdminRouter } from './routes/operatorAdmin.js';
import { markTestData } from './lib/testData.js';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createAuthContext } from './lib/authContext.js';
import { createAssessmentsRouter } from './routes/assessments.js';
import { createAuthRouter } from './routes/auth.js';
import { createSubmissionsRouter } from './routes/submissions.js';
import { createAdminRouter } from './routes/admin.js';
import { createCoachRouter } from './routes/coach.js';
import { createGroupsRouter } from './routes/groups.js';
import { createInvitesRouter } from './routes/invites.js';
import { createGoalsRouter } from './routes/goals.js';
import { createPracticeRouter } from './routes/practice.js';
import { createStyleCompareRouter } from './routes/styleCompare.js';
import { createPulse360Router } from './routes/pulse360.js';
import { createMeRouter } from './routes/me.js';
import { createLineRouter } from './routes/line.js';
import { syncRetiredAssessments } from './lib/retired.js';
import { backfillTemplateStages } from './lib/projectTemplates.js';
import { createCoachingRouter } from './routes/coaching.js';
import { createChatRouter } from './routes/chat.js';
import { createCoachPrepRouter } from './routes/coachPrep.js';
import { createPlansRouter } from './routes/plans.js';
import { createClientPmRouter } from './routes/clientPm.js';
import { createClientPmManageRouter } from './routes/clientPmManage.js';
import { createTeamRouter } from './routes/team.js';
import { createAiQuota } from './lib/aiQuota.js';
import { publicFeatures } from './lib/features.js';
import { createPsysafeRouter } from './routes/psysafe.js';
import { createEngagementRouter } from './routes/engagement.js';
import { createWpvLeaderRouter, createWpvLeaderAdminRouter } from './routes/wpvLeader.js';
import { createProjectsRouter } from './routes/projects.js';
import { createPublicRouter } from './routes/public.js';
import { createCampaignPublicRouter, createCampaignAdminRouter } from './routes/campaign.js';
import { createAiIndividualRouter } from './routes/aiIndividual.js';
import { createCompanyMaturityRouter, createCompanyMaturityAdminRouter } from './routes/companyMaturity.js';
import { createFunnelAdminRouter } from './routes/funnel.js';
import { setMailObserver } from './lib/mailer.js';
import { recordMailFailure } from './lib/mailLog.js';
import { createLearningResourcesRouter } from './routes/learningResources.js';
import { createReadingListRouter } from './routes/readingList.js';
import { deepHealthCheck } from './lib/health.js';
import { getBuildInfo } from './lib/buildInfo.js';

export const CSP = "default-src 'self'; script-src 'self' https://accounts.google.com https://www.googletagmanager.com; style-src 'self' 'unsafe-inline' https://accounts.google.com; img-src 'self' data: blob: https://*.google-analytics.com https://*.googletagmanager.com; font-src 'self' data:; connect-src 'self' https://accounts.google.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com; worker-src 'self'; frame-src https://calendar.google.com https://accounts.google.com; frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'";

export {
  sanitizeFocusDimensionIds,
  sanitizeTargetHeadcount,
  sanitizeDimensionNotes,
} from './lib/helpers.js';

/**
 * 建立 Express app（不啟動監聽），方便測試直接以 supertest 注入。
 * @param {{db, jwtSecret:string, secureCookies?:boolean, trustProxy?:number, staticDir?:string}} opts
 * cspMode：只在 staticDir 模式有作用（VPS 正式站的標頭由 Nginx 加）。'report-only'（預設，只回報不擋）、
 *   'enforce'（正式啟用）、'off'。政策與 deploy/nginx/ai-assessment-behind-traefik.conf 相同。
 * staticDir：選填。有設定（且資料夾存在）時，由這支 Node 程式一併提供前端靜態檔與 SPA 回退，
 * 給「只能跑單一 Node.js 應用」的主機（如 Hostinger Node.js 託管）用；VPS 正式站由 Nginx 提供，不設定。
 */
const OPERATOR_KEY_IN_HEADER = /aiop_/i;

export function createApp({ db, jwtSecret, secureCookies = false, trustProxy = 0, staticDir = '', cspMode = 'report-only', enforceProfile = false }) {
  if (!jwtSecret) throw new Error('createApp 需要 jwtSecret');

  // 題庫下架（lib/retired.js）：依 RETIRED_ASSESSMENT_IDS 標記並停用，資料保留。
  syncRetiredAssessments(db);
  if (backfillTemplateStages(db.data) > 0) db.persist(); // Sprint T1：既有範本依名稱補預設階段（只補沒有 stages 的）
  // 寄信失敗紀錄（只記時間與錯誤，不記收件人）：給管理後台工作台看「寄信最近有沒有壞」。
  setMailObserver((r) => recordMailFailure(db, r));
  // 測試資料隔離（lib/testData.js）：舊資料依規則回填 isTest 標記（只補沒有標記的，不刪任何資料）。
  markTestData(db);
  const app = express();

  // 本站架構為 Traefik → Nginx → 這支 Express（VPS 上兩層反向代理，皆走 loopback，
  // Nginx 用 $proxy_add_x_forwarded_for 把自己的位址「附加」在 X-Forwarded-For 後面）。
  // Express 預設完全不信任代理標頭，req.ip 會固定拿到 Nginx 自己的位址（127.0.0.1），
  // 讓所有請求在 rate limiter 眼中都是「同一個 IP」——註冊/登入的限流因此形同全站
  // 共用一份額度，而非每人一份。設成正確的信任層數，req.ip 才會是真實使用者位址。
  // 本機開發／測試沒有代理，預設 0（完全不信任，維持 Express 內建安全預設值）；
  // VPS 部署務必用 TRUST_PROXY 環境變數明確設定，且部署後要從外部網路實際驗證
  // 讀到的是使用者真實 IP——設太高會讓偽造的 X-Forwarded-For 被當真、形同繞過限流，
  // 設太低則限流仍然全站共用，兩者都不能單憑猜測層數就上線。
  app.set('trust proxy', trustProxy);

  app.disable('x-powered-by');
  // API 回應都跟身分有關：不讓瀏覽器或中間的代理快取。其餘安全標頭（CSP、nosniff…）由 Nginx 統一加，
  // 見 deploy/nginx/*.conf——這裡不重複加，免得同一個標頭出現兩次。
  app.use('/api', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

  // LINE webhook 要用「原始 body」驗簽，所以順手保留一份（只有這條路徑，其他請求不多存）。
  app.use(express.json({ limit: '512kb', verify: (req, _res, buf) => { if (req.originalUrl.startsWith('/api/line/webhook')) req.rawBody = buf; } }));
  app.use(cookieParser());
  // 稽核紀錄要寫進資料庫（見 lib/helpers.js 的 auditLog）：讓各路由只拿 req 就能寫，不必每個都傳 db。
  app.use((req, _res, next) => { req.auditDb = db; next(); });

  const { requireAuth, requireAdmin, requireCoach, setAuthCookie, COOKIE_NAME, currentUser } =
    createAuthContext({ db, jwtSecret, secureCookies, enforceProfile });

  // AI 營運員金鑰（aiop_）只能用在 /api/operator/*；其他所有端點（管理員、教練、學員、公開）看到這種標頭一律 401，
  // 兩邊的認證互不通用。放在所有路由之前。
  app.use((req, res, next) => {
    if (OPERATOR_KEY_IN_HEADER.test(String(req.headers.authorization ?? '')) && !/^\/api\/operator(\/|$)/.test(req.path)) {
      return res.status(401).json({ code: 'OPERATOR_KEY_NOT_ACCEPTED', error: '營運員金鑰不能用在這個端點' });
    }
    return next();
  });
  const operatorCtx = createOperatorContext({ db });

  // ?deep=1：額外回報第二大腦／OpenRouter 這兩個外部依賴的狀態（見
  // lib/health.js），供外部監控服務輪詢；平常（無此參數）維持原本輕量、
  // 不打外部網路的健康檢查，避免監控頻率太高時反而一直打外部 API。
  // version：deploy.sh 寫入的 commit／建置時間（本機開發為 null），部署後用來確認
  // 正式站跑的就是剛推上去的那一版。commit SHA 本身不含敏感資訊，公開無妨。
  let deepCache = null;
  const DEEP_HEALTH_TTL_MS = 30 * 1000;
  app.get('/api/health', (req, res, next) => {
    const version = getBuildInfo();
    if (req.query.deep !== '1') return res.json({ ok: true, version });
    // 這個端點免登入，每次都會對外發請求：短暫快取結果，避免被拿來放大流量或打爆外部服務。
    // 外部監控本來就是每幾分鐘輪詢一次，30 秒的快取不影響偵測。
    if (deepCache && Date.now() - deepCache.at < DEEP_HEALTH_TTL_MS) return res.json({ ok: true, version, deps: deepCache.deps });
    deepHealthCheck()
      .then((deps) => {
        deepCache = { at: Date.now(), deps };
        res.json({ ok: true, version, deps });
      })
      .catch(next);
  });

  // 完全公開、不需登入的查詢端點（QR 報到連結的落地頁要用）。掛在自己的前綴下，
  // 原因與 admin/coach 相同：避免路由順序意外影響其他 /api 路徑。
  app.use('/api/public', createPublicRouter({ db }));
  app.use('/api/public', createCampaignPublicRouter({ db }));

  app.use('/api/engagement', createEngagementRouter({ db, requireAuth, requireCoach })); // 作答端點不登入，放在其他 /api 路由前面
  app.use('/api', createAssessmentsRouter({ db, requireAuth }));
  app.use('/api', createAuthRouter({ db, requireAuth, setAuthCookie, COOKIE_NAME, currentUser, jwtSecret }));
  app.use('/api', createSubmissionsRouter({ db, requireAuth, requireCoach, jwtSecret }));
  app.use('/api', createInvitesRouter({ db, requireAuth }));
  app.use('/api', createGroupsRouter({ db, requireAuth }));
  app.use('/api', createGoalsRouter({ db, requireAuth }));
  app.use('/api', createPracticeRouter({ db, requireAuth }));
  app.use('/api/ai-individual', createAiIndividualRouter({ db, requireAuth }));
  app.use('/api', createCompanyMaturityRouter({ db, requireAuth }));
  app.use('/api', createStyleCompareRouter({ db, requireAuth }));
  app.use('/api', createPulse360Router({ db, requireAuth }));
  app.use('/api', createMeRouter({ db, requireAuth }));
  app.use('/api', createLineRouter({ db, requireAuth }));
  const takeQuota = createAiQuota(); // 小幫手與備課助手共用每日額度
  app.use('/api', createChatRouter({ requireAuth, db, takeQuota }));
  app.use('/api', createCoachPrepRouter({ db, requireAuth, requireCoach, takeQuota }));
  app.use('/api', createPlansRouter({ db, requireAuth })); // 要在 createTeamRouter 前面（/team/my-plans）
  app.use('/api/psysafe', createPsysafeRouter({ db, requireAuth }));
  app.use('/api/wpv-leader', createWpvLeaderRouter({ db, requireAuth }));
  app.use('/api', createTeamRouter({ db, requireAuth, requireCoach, requireAdmin }));
  app.get('/api/features', requireAuth, (_req, res) => res.json({ features: publicFeatures() }));
  app.use('/api', createClientPmRouter({ db, requireAuth, requireCoach, requireAdmin })); // 客戶窗口（docs/CLIENT_PM_ROLE.md）
  app.use('/api', createClientPmManageRouter({ db, requireAuth, requireCoach }));
  app.use('/api', createLearningResourcesRouter({ db, requireAuth }));
  app.use('/api', createReadingListRouter({ db, requireAuth }));
  // admin/coach 各自的 router 用 router.use() 統一掛驗證中介層，故須掛在專屬前綴下，
  // 否則會攔截同樣掛在 /api 的其他路由（例如非 admin 使用者呼叫 /api/coach/* 會先被
  // admin router 的 requireAdmin 擋下）。
  app.use('/api', createCoachingRouter({ db, requireAuth, requireCoach }));
  // AI 營運員：金鑰管理與核准（管理員 cookie）、營運員本身的端點（只認 Bearer 金鑰）。見 docs/AI_OPERATOR_API.md。
  app.use('/api/admin/ai-operator', createOperatorAdminRouter({ db, requireAuth, requireAdmin, jwtSecret, ctx: operatorCtx }));
  app.use('/api/operator', createOperatorRouter({ db, ctx: operatorCtx }));
  app.use('/api/admin', createWpvLeaderAdminRouter({ db, requireAuth, requireAdmin }));
  app.use('/api/admin', createCampaignAdminRouter({ db, requireAuth, requireAdmin }));
  app.use('/api/admin', createCompanyMaturityAdminRouter({ db, requireAuth, requireAdmin }));
  app.use('/api/admin', createFunnelAdminRouter({ db, requireAuth, requireAdmin }));
  app.use('/api/admin', createAdminRouter({ db, requireAuth, requireAdmin }));
  app.use('/api/coach/projects', createProjectsRouter({ db, requireAuth, requireCoach }));
  app.use('/api/coach', createCoachRouter({ db, requireAuth, requireCoach }));

  // ── 前端靜態檔（選用）──────────────────────────────────────
  if (staticDir && fs.existsSync(path.join(staticDir, 'index.html'))) {
    const root = path.resolve(staticDir);
    // 安全標頭（與 Nginx 設定同一組）。CSP 預設只回報不擋，確認瀏覽器主控台沒有違規後再設 CSP_MODE=enforce。
    app.use((_req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
      res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
      if (secureCookies) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
      if (cspMode === 'enforce') res.setHeader('Content-Security-Policy', CSP);
      else if (cspMode !== 'off') res.setHeader('Content-Security-Policy-Report-Only', CSP);
      next();
    });
    app.use(express.static(root, {
      index: false,
      setHeaders: (res, file) => {
        // 入口頁與 service worker 不快取，其餘（檔名含雜湊）可長期快取。
        if (/(index\.html|sw\.js|registerSW\.js|manifest\.webmanifest)$/.test(file)) res.setHeader('Cache-Control', 'no-cache');
        else if (/[\\/]assets[\\/]/.test(file)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      },
    }));
    app.get(/^\/(?!api(\/|$)).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(root, 'index.html'));
    });
  }

  // ── 全域錯誤處理 ───────────────────────────────────────────
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error('[error]', err.stack ?? err.message ?? err);
    const status = err.status || err.statusCode || 500;
    // 5xx 不回傳內部訊息與錯誤碼（可能含程式細節或資料庫錯誤碼），細節只寫在上面的日誌；
    // 4xx（例如 body 解析失敗）才把訊息回給呼叫端。
    if (status >= 500) return res.status(status).json({ code: 'SERVER_ERROR', error: '伺服器發生錯誤，請稍後再試' });
    res.status(status).json({ code: err.code || 'BAD_REQUEST', error: err.message || '請求有誤' });
  });

  return app;
}
