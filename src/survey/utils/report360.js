// 360° 完整報告的資料整理（純函式）。輸入是某位受評者的全部作答（自評＋各類評分者），
// 輸出報告各頁要用的數字與文字；畫面與列印版面在 components/ThreeSixtyReport.jsx。
//
// 名詞：
// - 自評：受評者本人（raterType self）最新一筆。
// - 他評：主管／同儕／部屬。每位評分者（同一類、同一個填答者）只取最新一筆；各類平均＝該類評分者的平均，
//   「他評合計」＝所有他評評分者平均（每位評分者等權重，不因某類人數多而偏重）。
// - 構面與子能力分數用 1–5 的平均（result.dimensions[].average、subs[].average）。
// - 差距＝自評 − 他評合計；≥ 0.5 視為「自評高於他評（可能的盲點）」，≤ −0.5 視為「他評高於自評（被低估的優勢）」。
import { buildNarrative, buildOverallSummary, buildDevelopmentPlan, dimensionText, bandOf } from './narrative.js';
import { buildInsights } from './dimensionInsights.js';
import { MIN_GROUP } from './privacyThreshold.js';
import { isSelf } from './ownSubmissions.js';

export const GAP_THRESHOLD = 0.5;
// 穩定展現區間（參考帶）：3.5 ≤ 分數 < 4.5，就是子能力語句的「中」段（bandOf）；圖上畫成底色帶。
export const REF_BAND = { min: 3.5, max: 4.5 };
// 評分者群組之間（自評、主管、同儕、部屬）的分數落差：構面 ≥ 1.0、子能力 ≥ 1.5 時，圖上標出落差箭頭。
export const GROUP_GAP_DIM = 1.0;
export const GROUP_GAP_SUB = 1.5;
const OTHER_TYPES = ['manager', 'peer', 'subordinate'];
// 匿名門檻（所有評分者類別一視同仁，主管也一樣）：
// 1. 單獨呈現某一類（主管／同儕／部屬）的分數，該類至少要有 MIN_GROUP_SHOWN 位；
// 2. 剩下「不單獨呈現」的評分者合計若只有 1–2 位，會被「他評合計減掉各類分數」還原出來，
//    所以要把人數最少的已呈現類別也併進去，直到剩下的合計有 3 位以上（或沒有）；
// 3. 全部他評合計少於 MIN_OTHERS_SHOWN 位時，整份他評都不顯示（只剩自評），避免把 1–2 位的評分看成「他評平均」。
// 與領導力羅盤的規則一致（server/src/lib/compassPrivacy.js）。
export const MIN_GROUP_SHOWN = MIN_GROUP;
export const MIN_OTHERS_SHOWN = MIN_GROUP;
export function planVisibility(counts) {
  const total = OTHER_TYPES.reduce((n, t) => n + (counts[t] ?? 0), 0);
  if (total < MIN_OTHERS_SHOWN) return { shownTypes: [], hiddenTypes: OTHER_TYPES.filter((t) => counts[t] > 0), othersSuppressed: total > 0 };
  let shown = OTHER_TYPES.filter((t) => counts[t] >= MIN_GROUP_SHOWN);
  const remainder = () => total - shown.reduce((n, t) => n + counts[t], 0);
  while (shown.length > 0 && remainder() > 0 && remainder() < MIN_OTHERS_SHOWN) {
    // 人數最少的先併入合計；同樣多時，部屬 → 同儕 → 主管的順序先併入（保留較能代表團隊的類別）。
    const drop = [...shown].sort((x, y) => counts[x] - counts[y] || OTHER_TYPES.indexOf(y) - OTHER_TYPES.indexOf(x))[0];
    shown = shown.filter((t) => t !== drop);
  }
  return { shownTypes: shown, hiddenTypes: OTHER_TYPES.filter((t) => counts[t] > 0 && !shown.includes(t)), othersSuppressed: false };
}
const round2 = (n) => Math.round(n * 100) / 100;
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/** 每位評分者（類型＋填答者）只留最新一筆。 */
function latestPerRater(subs) {
  const map = new Map();
  for (const s of subs) {
    const key = `${s.raterType}|${s.userId}`;
    const cur = map.get(key);
    if (!cur || new Date(s.createdAt) >= new Date(cur.createdAt)) map.set(key, s);
  }
  return [...map.values()];
}

/** 把多份結果的構面（含子能力）取平均。 */
function averageDimensions(results) {
  const byDim = new Map();
  for (const r of results) {
    for (const d of r.dimensions ?? []) {
      // 沒有作答的構面（量表是 1–5，平均 0 只可能是「這份問卷沒有這個構面的題目」）視為未評量，不是低分。
      if (!(d.average > 0)) continue;
      const e = byDim.get(d.id) ?? { id: d.id, name: d.name, subtitle: d.subtitle, color: d.color, avgs: [], subs: new Map() };
      e.avgs.push(d.average);
      for (const sub of d.subs ?? []) {
        if (!(sub.average > 0)) continue;
        const se = e.subs.get(sub.id) ?? { id: sub.id, name: sub.name, avgs: [] };
        se.avgs.push(sub.average);
        e.subs.set(sub.id, se);
      }
      byDim.set(d.id, e);
    }
  }
  return new Map([...byDim.entries()].map(([id, e]) => [id, {
    id, name: e.name, subtitle: e.subtitle, color: e.color,
    average: mean(e.avgs),
    subs: [...e.subs.values()].map((s) => ({ id: s.id, name: s.name, average: mean(s.avgs) })),
  }]));
}

function levelOfTotal(config, total) {
  return (config.LEVELS ?? []).find((l) => total >= l.min && total <= l.max) ?? null;
}

/** 各群組分數的最大差（少於 2 個群組有分數時回 null）。 */
function spreadOf(values) {
  const xs = values.filter((v) => typeof v === 'number');
  return xs.length >= 2 ? round2(Math.max(...xs) - Math.min(...xs)) : null;
}

const kindOf = (gap) => (gap == null ? 'unknown' : gap >= GAP_THRESHOLD ? 'blind' : gap <= -GAP_THRESHOLD ? 'hidden' : 'aligned');

/**
 * 報告最前面的「評量項目與定義、評估方式」：全部從題庫設定算出，不另外手寫數字。
 * 只列這份報告實際有資料的構面（沒有題目的構面不是「零分」，而是沒有評量）。
 */
function buildFramework(config, dimensions) {
  const present = new Set(dimensions.map((d) => d.id));
  const dims = (config.DIMENSIONS ?? []).filter((d) => present.has(d.id)).map((d) => ({
    id: d.id, name: d.name, subtitle: d.subtitle, color: d.color,
    definition: config.DIMENSION_DEFINITIONS?.[d.id] ?? '',
    subs: (d.subDimensions ?? []).map((s) => s.name),
    subDefs: (d.subDimensions ?? []).map((s) => ({ name: s.name, definition: config.SUB_DEFINITIONS?.[s.id] ?? '' })),
    items: d.questions.length,
  }));
  return {
    itemCount: dims.reduce((s, d) => s + d.items, 0),
    scale: { min: config.SCALE_MIN, max: config.SCALE_MAX, labels: (config.SCALE_LABELS ?? []).map((l) => l.label) },
    dimensions: dims,
    levels: (config.LEVELS ?? []).map((l) => ({ badge: l.badge, min: l.min, max: l.max, color: l.color })),
    gapThreshold: GAP_THRESHOLD,
  };
}

/**
 * @param {Array} submissions 受評者的全部作答（GET /submissions/ratee/:id 的結果）
 * @param {object} config 題庫設定（getAssessment）
 * @returns {null | object} 沒有任何作答時回 null
 */
export function build360Report(submissions, config) {
  const subs = (submissions ?? []).filter((s) => s.result?.dimensions?.length);
  if (!config || subs.length === 0) return null;

  const selfSub = subs.filter((s) => isSelf(s))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] ?? null;
  const allOtherSubs = latestPerRater(subs.filter((s) => OTHER_TYPES.includes(s.raterType)));

  // 伺服器對「他評不足」的學員本人只回空殼（suppressed：沒有分數，一位評分者一筆），仍要算進人數，
  // 才能顯示「他評共 N 位，少於 3 位不顯示」。有空殼時代表整份他評都被隱藏，所以不會和上面的實際作答重複計算。
  const hiddenStubs = (submissions ?? []).filter((s) => s.suppressed && OTHER_TYPES.includes(s.raterType));
  const counts = Object.fromEntries(OTHER_TYPES.map((t) => [t, allOtherSubs.filter((s) => s.raterType === t).length + hiddenStubs.filter((s) => s.raterType === t).length]));
  const { shownTypes, hiddenTypes, othersSuppressed } = planVisibility(counts);
  // 他評不足門檻時，整份報告當作沒有他評來算（counts 仍照實回報人數，給「評分者組成」用）。
  const otherSubs = othersSuppressed ? [] : allOtherSubs;
  const othersCount = otherSubs.length;

  const selfDims = selfSub ? averageDimensions([selfSub.result]) : new Map();
  // 不單獨呈現的類別：不算各類平均（欄位留空），但仍計入「他評合計」。
  const typeDims = Object.fromEntries(OTHER_TYPES.map((t) => [t, shownTypes.includes(t) ? averageDimensions(otherSubs.filter((s) => s.raterType === t).map((s) => s.result)) : new Map()]));
  const othersDims = averageDimensions(otherSubs.map((s) => s.result));

  // 這份問卷沒有題目（沒有任何作答）的構面不列入報告：不是「零分的弱項」，而是沒有評量。
  const dimensions = (config.DIMENSIONS ?? []).filter((cd) => selfDims.has(cd.id) || othersDims.has(cd.id)).map((cd) => {
    const self = selfDims.get(cd.id) ?? null;
    const others = othersDims.get(cd.id) ?? null;
    const selfAvg = self?.average ?? null;
    const othersAvg = others?.average ?? null;
    const gap = selfAvg != null && othersAvg != null ? round2(selfAvg - othersAvg) : null;
    const subDefs = (self ?? others)?.subs ?? [];
    return {
      id: cd.id, name: cd.name, subtitle: cd.subtitle, color: cd.color,
      self: selfAvg, others: othersAvg,
      manager: typeDims.manager.get(cd.id)?.average ?? null,
      peer: typeDims.peer.get(cd.id)?.average ?? null,
      subordinate: typeDims.subordinate.get(cd.id)?.average ?? null,
      gap,
      kind: kindOf(gap),
      spread: spreadOf([selfAvg, typeDims.manager.get(cd.id)?.average, typeDims.peer.get(cd.id)?.average, typeDims.subordinate.get(cd.id)?.average]),
      subs: subDefs.map((sd) => {
        const s = self?.subs.find((x) => x.id === sd.id)?.average ?? null;
        const o = others?.subs.find((x) => x.id === sd.id)?.average ?? null;
        const byType = Object.fromEntries(OTHER_TYPES.map((t) => [t, typeDims[t].get(cd.id)?.subs.find((x) => x.id === sd.id)?.average ?? null]));
        const spread = spreadOf([s, byType.manager, byType.peer, byType.subordinate]);
        return {
          id: sd.id, name: sd.name, definition: config.SUB_DEFINITIONS?.[sd.id] ?? '', self: s, others: o, gap: s != null && o != null ? round2(s - o) : null,
          manager: byType.manager, peer: byType.peer, subordinate: byType.subordinate,
          spread, wideSpread: spread != null && spread >= GROUP_GAP_SUB,
        };
      }),
    };
  }).map((d) => ({ ...d, wideSpread: d.spread != null && d.spread >= GROUP_GAP_DIM }));

  // 子能力排名：依「他人眼中」的分數（沒有他評時用自評）由高到低；分成穩定展現以上（≥ 3.5）與有發展機會（< 3.5）。
  const rankValue = (s) => (othersCount ? s.others : s.self);
  const subRanking = dimensions
    .flatMap((d) => d.subs.map((s) => ({ ...s, dimId: d.id, dimName: d.name, color: d.color, value: rankValue(s) })))
    .filter((s) => typeof s.value === 'number')
    .map((s) => ({ ...s, band: bandOf(s.value) }))
    .sort((a, b) => b.value - a.value);
  const rankedStrengths = subRanking.filter((s) => s.value >= REF_BAND.min);
  const rankedOpportunities = subRanking.filter((s) => s.value < REF_BAND.min);

  const selfTotal = selfSub?.result?.total ?? null;
  const othersTotal = othersCount ? Math.round(mean(otherSubs.map((s) => s.result.total))) : null;
  const othersLevel = othersTotal != null ? levelOfTotal(config, othersTotal) : null;

  // 他人眼中的整體樣貌（沒有他評時退回自評，報告仍可產出）。
  const viewDims = othersCount ? dimensions.filter((d) => d.others != null) : dimensions.filter((d) => d.self != null);
  const valueOf = (d) => (othersCount ? d.others : d.self);
  const ranked = [...viewDims].sort((a, b) => valueOf(b) - valueOf(a));
  const strengths = ranked.slice(0, 3);
  const develop = [...ranked].reverse().slice(0, 3);
  const blind = dimensions.filter((d) => d.kind === 'blind').sort((a, b) => b.gap - a.gap).slice(0, 3);
  const hidden = dimensions.filter((d) => d.kind === 'hidden').sort((a, b) => a.gap - b.gap).slice(0, 3);

  // 供敘事與發展建議使用的「他人眼中的結果」。
  const composite = {
    total: othersCount ? othersTotal : selfTotal,
    level: (othersCount ? othersLevel : selfSub?.result?.level) ?? { badge: '' },
    dimensions: viewDims.map((d) => {
      const src = (othersCount ? othersDims : selfDims).get(d.id);
      return { id: d.id, name: d.name, subtitle: d.subtitle, color: d.color, average: valueOf(d), subs: src?.subs ?? [] };
    }),
  };
  const seed = composite.total ?? 0;
  const narratives = Object.fromEntries(composite.dimensions.map((d) => [d.id, buildNarrative(d, config, seed)]));
  // 構面專屬說明（依他人眼中的分數；無他評時用自評）。
  const dimTexts = Object.fromEntries(composite.dimensions.map((d) => [d.id, dimensionText(d.id, d.average, config)]));

  return {
    assessmentName: (selfSub ?? otherSubs[0])?.result?.assessmentName ?? config.NAME,
    hasSelf: !!selfSub,
    hasOthers: othersCount > 0,
    counts,
    shownTypes,
    hiddenTypes,
    othersSuppressed,
    othersCount,
    self: selfSub ? { total: selfTotal, level: selfSub.result.level, createdAt: selfSub.createdAt } : null,
    // 主管／同儕／部屬各自的整體分數與落點（不混在一起）；沒有該類評分者的不列。
    groupSummaries: Object.fromEntries(shownTypes.map((t) => {
      const total = Math.round(mean(otherSubs.filter((x) => x.raterType === t).map((x) => x.result.total)));
      return [t, { total, level: levelOfTotal(config, total), count: counts[t] }];
    })),
    othersSummary: othersCount ? { total: othersTotal, level: othersLevel } : null,
    dimensions,
    strengths, develop, blind, hidden,
    summaryText: buildOverallSummary(composite, config, seed),
    framework: buildFramework(config, dimensions),
    subRanking: { all: subRanking, strengths: rankedStrengths, opportunities: rankedOpportunities, band: REF_BAND },
    narratives,
    dimTexts,
    insights: buildInsights(composite.dimensions),
    plan: buildDevelopmentPlan(composite, config),
    basis: othersCount ? 'others' : 'self',
  };
}
