// 受評者本人讀取自己的 360° 他評時，伺服器端套用的匿名門檻（DEF-009）。
//
// 為什麼在伺服器：前端報告（utils/report360.js 的 planVisibility）本來就不會畫出人數不足的他評，
// 但 GET /submissions/ratee/:id 回傳的是每位評分者的個別結果，用瀏覽器開發者工具或直接打 API 就拿得到。
// 這裡把「人數不足」的個別結果在回應裡拿掉，規則與前端同一套（lib/raterComments.js 的 planVisibility，有測試比對）：
//  - 他評合計 < MIN_OTHERS_SHOWN（3）位：整份他評只回「有人評過」的空殼（不含分數、逐題資料與時間）。
//  - 合計夠了，但某一類 < 3 位（或被併入合計）：這幾位不回個別結果，改回「這群人的平均」，
//    每位評分者拿到同一份平均。前端對全部評分者取等權重平均，結果與原本完全相同，而個別分數無法還原
//    （planVisibility 保證這群人合計至少 3 位）。
//  - 已單獨呈現的類別（≥ 3 位）維持現況（匿名的個別項目）。
// 只用在受評者本人（非管理員）看非嚴格隱私題庫；教練與管理員的可見範圍不變，嚴格隱私題庫另有 compassPrivacy.js。
import { planVisibility, OTHER_TYPES } from './raterComments.js';

const isOther = (s) => OTHER_TYPES.includes(s.raterType);

/** 每位評分者（類型＋真實帳號）只留最新一筆；與前端 latestPerRater 同一個定義。 */
function latestPerRater(rows) {
  const map = new Map();
  for (const s of rows) {
    const key = `${s.raterType}|${s.userId}`;
    const cur = map.get(key);
    if (!cur || new Date(s.createdAt) >= new Date(cur.createdAt)) map.set(key, s);
  }
  return [...map.values()];
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const NUMERIC = ['score', 'max', 'percent', 'average'];

function averageGroup(items, extra) {
  const base = { ...items[0] };
  for (const k of NUMERIC) {
    const vals = items.map((i) => i[k]).filter((v) => typeof v === 'number' && Number.isFinite(v));
    if (vals.length) base[k] = mean(vals);
  }
  return extra ? extra(base, items) : base;
}

/** 把多位評分者的結果合成一份平均（構面與子能力用 id 對齊；其他欄位取第一位的描述文字）。 */
export function pooledResult(results) {
  const byDim = new Map();
  for (const r of results) {
    for (const d of r?.dimensions ?? []) {
      if (!byDim.has(d.id)) byDim.set(d.id, []);
      byDim.get(d.id).push(d);
    }
  }
  const dimensions = [...byDim.values()].map((ds) => averageGroup(ds, (base) => {
    const bySub = new Map();
    for (const d of ds) for (const s of d.subs ?? []) {
      if (!bySub.has(s.id)) bySub.set(s.id, []);
      bySub.get(s.id).push(s);
    }
    if (bySub.size) base.subs = [...bySub.values()].map((ss) => averageGroup(ss));
    return base;
  }));
  const totals = results.map((r) => r?.total).filter((v) => typeof v === 'number' && Number.isFinite(v));
  const { level, ...rest } = results[0] ?? {};
  void level; // 等級由前端依平均總分重算，不沿用某一位評分者的等級
  return { ...rest, total: totals.length ? Math.round(mean(totals)) : 0, dimensions };
}

/** 空殼：只留「這位受評者在這份評量有收到某類他評」，沒有分數、逐題資料與時間。 */
function stub(s) {
  return {
    id: `hidden-${s.id}`,
    assessmentId: s.assessmentId,
    rateeId: s.rateeId,
    raterType: s.raterType,
    groupId: s.groupId ?? null,
    phase: s.phase ?? null,
    userId: 'anonymous',
    userName: '匿名',
    suppressed: true,
  };
}

/**
 * @param {Array} rows 已 normalize 的作答（同一位受評者；未匿名化，userId 是真實帳號）
 * @param {(assessmentId: string) => boolean} isStrict 嚴格隱私題庫另有規則，這裡原樣放過
 * @returns 套用門檻後的作答（自評與嚴格隱私題庫原樣）
 */
export function applyRateeThreshold(rows, isStrict = () => false) {
  const byAssessment = new Map();
  for (const s of rows) {
    if (!isOther(s) || isStrict(s.assessmentId)) continue;
    if (!byAssessment.has(s.assessmentId)) byAssessment.set(s.assessmentId, []);
    byAssessment.get(s.assessmentId).push(s);
  }
  const replaced = new Map(); // 原作答 → 取代後的項目
  for (const list of byAssessment.values()) {
    const latest = latestPerRater(list);
    const counts = Object.fromEntries(OTHER_TYPES.map((t) => [t, latest.filter((s) => s.raterType === t).length]));
    const { shownTypes, othersSuppressed } = planVisibility(counts);
    if (othersSuppressed) {
      // 每位評分者只留最新一筆空殼（人數才算得準）；同一人較舊的紀錄直接拿掉。
      list.forEach((s) => replaced.set(s, latest.includes(s) ? stub(s) : null));
      continue;
    }
    const pooledFrom = latest.filter((s) => !shownTypes.includes(s.raterType));
    if (!pooledFrom.length) continue;
    const pooled = pooledResult(pooledFrom.map((s) => s.result));
    list.filter((s) => !shownTypes.includes(s.raterType)).forEach((s) => {
      replaced.set(s, { ...s, result: { ...pooled, assessmentId: s.result?.assessmentId ?? pooled.assessmentId }, pooled: true });
    });
  }
  return rows.flatMap((s) => (replaced.has(s) ? [replaced.get(s)].filter(Boolean) : [s]));
}
