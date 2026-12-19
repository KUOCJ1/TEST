// 360° 開放題回饋（Sprint 46）。
//
// 他評者可以選填兩題：「他做得好、希望他繼續的一件事」(keep)、「希望他開始或調整的一件事」(change)。
// 文字比分數更容易洩漏身分，所以：
// - 存在獨立的集合 raterComments，不跟著每筆他評回傳（任何回傳作答的 API 都看不到）。
// - 只透過 GET /submissions/ratee/:id/comments 取得，回傳前由伺服器套用和 360° 報告同一套匿名門檻
//   （前端 src/survey/utils/report360.js 的 planVisibility；有測試確認兩邊一致）：
//   每類 ≥3 位才標出類別；人數不足的類別只標「他評」；他評合計 < 3 位時整份不回傳。
// - 同一位評分者重複作答只取最新一次；依文字排序，不依提交時間（避免從順序猜出是誰）。
// - 嚴格隱私的題庫（領導力羅盤）不收開放題。
import { MIN_GROUP } from './privacyThreshold.js';
import { randomUUID } from 'node:crypto';

export const MAX_COMMENT_LENGTH = 300;
export const OTHER_TYPES = ['manager', 'peer', 'subordinate'];
export const MIN_GROUP_SHOWN = MIN_GROUP;
export const MIN_OTHERS_SHOWN = MIN_GROUP;

/** 與前端 utils/report360.js 的 planVisibility 相同的規則（改一邊要改另一邊，有測試檢查）。 */
export function planVisibility(counts) {
  const total = OTHER_TYPES.reduce((n, t) => n + (counts[t] ?? 0), 0);
  if (total < MIN_OTHERS_SHOWN) return { shownTypes: [], hiddenTypes: OTHER_TYPES.filter((t) => counts[t] > 0), othersSuppressed: total > 0 };
  let shown = OTHER_TYPES.filter((t) => counts[t] >= MIN_GROUP_SHOWN);
  const remainder = () => total - shown.reduce((n, t) => n + counts[t], 0);
  while (shown.length > 0 && remainder() > 0 && remainder() < MIN_OTHERS_SHOWN) {
    const drop = [...shown].sort((x, y) => counts[x] - counts[y] || OTHER_TYPES.indexOf(y) - OTHER_TYPES.indexOf(x))[0];
    shown = shown.filter((t) => t !== drop);
  }
  return { shownTypes: shown, hiddenTypes: OTHER_TYPES.filter((t) => counts[t] > 0 && !shown.includes(t)), othersSuppressed: false };
}

const clean = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_COMMENT_LENGTH) : '');

/** 清洗前端送來的開放題；兩題都空回 null。 */
export function sanitizeOpenComments(input) {
  if (!input || typeof input !== 'object') return null;
  const keep = clean(input.keep);
  const change = clean(input.change);
  return keep || change ? { keep, change } : null;
}

export function recordRaterComments(db, submission, openComments) {
  const c = sanitizeOpenComments(openComments);
  if (!c || (submission.raterType ?? 'self') === 'self') return null;
  const row = {
    id: randomUUID(), submissionId: submission.id, assessmentId: submission.assessmentId,
    rateeId: submission.rateeId, raterUserId: submission.userId, raterType: submission.raterType,
    groupId: submission.groupId ?? null, createdAt: submission.createdAt, ...c,
  };
  (db.data.raterComments ??= []).push(row);
  return row;
}

/** 每位評分者（類型＋帳號）只留最新一筆。 */
function latestPerRater(rows, userKey) {
  const map = new Map();
  for (const r of rows) {
    const key = `${r.raterType}|${r[userKey]}`;
    const cur = map.get(key);
    if (!cur || new Date(r.createdAt) >= new Date(cur.createdAt)) map.set(key, r);
  }
  return [...map.values()];
}

/**
 * 受評者某份評量、套用匿名規則之後的開放題。
 * @returns {{ comments: Array<{ type: string|null, field: 'keep'|'change', text: string }>, suppressed: boolean }}
 */
export function visibleRaterComments(db, rateeId, assessmentId) {
  const subs = latestPerRater(
    (db.data.submissions ?? []).filter((s) => (s.rateeId ?? s.userId) === rateeId && s.assessmentId === assessmentId && OTHER_TYPES.includes(s.raterType)),
    'userId',
  );
  const counts = Object.fromEntries(OTHER_TYPES.map((t) => [t, subs.filter((s) => s.raterType === t).length]));
  const { shownTypes, othersSuppressed } = planVisibility(counts);
  if (othersSuppressed || subs.length === 0) return { comments: [], suppressed: othersSuppressed };
  const rows = latestPerRater(
    (db.data.raterComments ?? []).filter((c) => c.rateeId === rateeId && c.assessmentId === assessmentId),
    'raterUserId',
  );
  const comments = [];
  for (const r of rows) {
    const type = shownTypes.includes(r.raterType) ? r.raterType : null;
    if (r.keep) comments.push({ type, field: 'keep', text: r.keep });
    if (r.change) comments.push({ type, field: 'change', text: r.change });
  }
  comments.sort((a, b) => a.field.localeCompare(b.field) || a.text.localeCompare(b.text, 'zh-Hant'));
  return { comments, suppressed: false };
}
