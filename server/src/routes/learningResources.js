import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { asyncHandler } from '../lib/helpers.js';
import { getTopicKeyword } from '../lib/learningResourceTopics.js';
import { toPlainExcerpt } from '../lib/plainText.js';
import { learningForUser } from '../lib/learningOptions.js';

// 可用環境變數覆寫，主要供本機測試指向假的第二大腦服務；正式站不設定時預設
// 打真正的 brain.rong-rise.com。
const BRAIN_BASE_URL = process.env.BRAIN_API_BASE_URL || 'https://brain.rong-rise.com';
const FETCH_TIMEOUT_MS = 5000;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 小時：外部內容變動不快，避免每次開報告都打第二大腦。
const MAX_RESULTS_PER_DIMENSION = 2;
const MAX_DIMENSIONS_PER_REQUEST = 5; // 防呆：避免一次帶一長串 dimensionId 打爆第二大腦。

// 只曝光這幾個分類給受測者——「國際視野」「政策與法規」「顧問專案」等偏內部
// 研究筆記或未必適合直接給學員看的分類會被過濾掉，即使 ?q= 關鍵字剛好命中。
// 「人資與組織發展」是實測 ?q=溝通 時才發現的分類（範例文章「人才培訓體系設計
// 框架」跟人才發展構面直接對應），原本不在畫面上看到的 15 個分類名單裡，一併
// 收進允許清單——若不想曝光這個分類，把它從這裡移除即可。
const ALLOWED_CATEGORIES = new Set(['技術深讀', '管理心理學', '人才策略', '人資與組織發展']);

// keyword -> { articles, expiresAt }。記憶體快取，比照 assessments.js 的
// benchmark 快取寫法；伺服器重啟即清空，可接受（外部內容本來就沒有「一定
// 要最新」的急迫性）。
const cache = new Map();

// 實測 GET /api/articles?q=<關鍵字> 的回應形狀：
// { articles: [{ slug, title, category, categoryIcon, tags, date, excerpt, url }] }
// 一開始沒有 url 欄位，兩次猜測（/api/articles/{slug}、/brain/{slug}/）都不對——
// 中文標題的 slug 是雜湊過的亂碼（如 a-sr7kgx），不是從標題可逆推導出來，猜網址
// 這條路本來就走不通。API 提供方後來直接在回應加了 url 欄位，改用它，不再自己組。
function normalizeArticle(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!raw.title || !raw.url) return null;
  if (raw.category && !ALLOWED_CATEGORIES.has(raw.category)) return null;
  return {
    title: raw.title,
    url: raw.url,
    excerpt: toPlainExcerpt(raw.excerpt),
    category: raw.category ?? null,
  };
}

async function fetchArticles(keyword) {
  const cached = cache.get(keyword);
  if (cached && cached.expiresAt > Date.now()) return cached.articles;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${BRAIN_BASE_URL}/api/articles?q=${encodeURIComponent(keyword)}`, {
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`brain.rong-rise.com 回應 ${res.status}`);
    const payload = await res.json();
    const articles = (Array.isArray(payload?.articles) ? payload.articles : [])
      .map(normalizeArticle)
      .filter(Boolean)
      .slice(0, MAX_RESULTS_PER_DIMENSION);
    cache.set(keyword, { articles, expiresAt: Date.now() + CACHE_TTL_MS });
    return articles;
  } catch (err) {
    // 第二大腦掛了、逾時、或回應格式不如預期：報告頁面不能被這個非必要的
    // 附加功能卡住或壞掉，記一筆 log 方便事後排查，回空陣列讓前端自然不顯示
    // 該構面的「延伸閱讀」子區塊即可。
    console.error('[learning-resources] fetch failed', keyword, err.message ?? err);
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function normalizeDimensionIds(raw) {
  const list = Array.isArray(raw) ? raw : [raw];
  return [...new Set(list.filter((id) => typeof id === 'string' && id))].slice(0, MAX_DIMENSIONS_PER_REQUEST);
}

/** @param {{db, requireAuth}} deps */
export function createLearningResourcesRouter({ db, requireAuth }) {
  const router = Router();

  // 這筆結果適用的學習發展方式（依結果所屬班級的設定；見 lib/learningOptions.js）。
  const scopeOf = (req) => ({
    assessmentId: typeof req.query.assessmentId === 'string' ? req.query.assessmentId : null,
    submissionId: typeof req.query.submissionId === 'string' && req.query.submissionId ? req.query.submissionId : null,
  });
  router.get('/learning-options', requireAuth, (req, res) => {
    res.json(learningForUser(db, req.user.id, scopeOf(req)));
  });

  // 支援帶多個 dimensionId（?dimensionId=a&dimensionId=b&...），一次評測結果
  // 常常不只一個值得延伸的構面（如「優先強化」的最多 3 個構面，或 PROFILE_MODE
  // 的主／次要風格），一次查完、伺服器端平行呼叫第二大腦，不必前端發多次請求。
  router.get('/learning-resources', requireAuth, asyncHandler(async (req, res) => {
    const { assessmentId } = req.query;
    const dimensionIds = normalizeDimensionIds(req.query.dimensionId);
    if (typeof assessmentId !== 'string' || dimensionIds.length === 0) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: '缺少 assessmentId 或 dimensionId' });
    }

    // 班級沒勾「延伸閱讀」：不呼叫第二大腦。
    if (!learningForUser(db, req.user.id, scopeOf(req)).options.reading) return res.json({ byDimension: [] });

    const byDimension = await Promise.all(dimensionIds.map(async (dimensionId) => {
      const keyword = getTopicKeyword(assessmentId, dimensionId);
      const articles = keyword ? await fetchArticles(keyword) : [];
      return { dimensionId, articles };
    }));

    res.json({ byDimension });
  }));

  // 點擊延伸閱讀文章連結時，前端會 fire-and-forget 呼叫這支記一筆，供管理後台
  // 「延伸閱讀使用情形」彙總（見 routes/admin.js 的 /learning-resources/stats）。
  // 不影響使用者體驗：失敗也不擋文章開啟，前端不等待這支的回應。
  router.post('/learning-resources/track-click', requireAuth, (req, res) => {
    const { assessmentId, dimensionId, url } = req.body ?? {};
    if (typeof assessmentId !== 'string' || typeof dimensionId !== 'string' || !assessmentId || !dimensionId) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: '缺少 assessmentId 或 dimensionId' });
    }
    db.data.learningResourceClicks ??= [];
    db.data.learningResourceClicks.push({
      id: randomUUID(),
      userId: req.user.id,
      assessmentId,
      dimensionId,
      url: typeof url === 'string' ? url.slice(0, 500) : null,
      at: new Date().toISOString(),
    });
    db.persist();
    res.status(204).end();
  });

  return router;
}
