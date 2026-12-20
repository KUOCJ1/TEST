// Sprint T1：班級階段（設計說明 docs/CLASS_TIMELINE.md）。伺服器端同一份推算在 server/src/lib/stages.js，
// src/test/stages-consistency.test.js 檢查兩邊一致——改這裡就要改那裡。
export const STAGE_TYPES = ['roster', 'pre', 'rater360', 'session', 'goal', 'practice', 'post', 'followup', 'report'];
export const STAGE_TYPE_LABEL = {
  roster: '名單與報到', pre: '課前評測', rater360: '他評', session: '上課或工作坊', goal: '目標設定',
  practice: '微練習與會談', post: '課後複測', followup: '30／60 天追蹤', report: '結案報告',
};
export const MAX_STAGES = 12;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** 日期字串／ISO 時間 → 台灣當地 YYYY-MM-DD；無效回 null。 */
export function toYmd(v) {
  if (typeof v !== 'string' || !v) return null;
  if (YMD.test(v)) return Number.isNaN(Date.parse(`${v}T00:00:00+08:00`)) ? null : v;
  const t = Date.parse(v);
  if (Number.isNaN(t)) return null;
  return new Date(t + 8 * 3600000).toISOString().slice(0, 10); // 固定台灣時間（UTC+8），不看瀏覽器時區——和伺服器一致
}
export const stageStart = (s) => new Date(`${s.startDate}T00:00:00+08:00`);
export const stageEnd = (s) => new Date(`${s.endDate}T23:59:59.999+08:00`);

/** 沒有 stages 的舊班：用 startDate／endDate 推算成「課前、課後」兩個階段（只用來顯示）。 */
export function deriveLegacyStages(group) {
  const start = toYmd(group?.startDate ?? '');
  const end = toYmd(group?.endDate ?? '');
  if (!start && !end) return [];
  const a = start ?? end; const b = end ?? start;
  return [
    { id: 'legacy-pre', name: '課前評測', type: 'pre', order: 0, startDate: a, endDate: b, optional: false },
    { id: 'legacy-post', name: '課後複測', type: 'post', order: 1, startDate: a, endDate: b, optional: false },
  ];
}

export const hasCustomStages = (group) => Array.isArray(group?.stages) && group.stages.length > 0;
export const effectiveStages = (group) => (hasCustomStages(group) ? [...group.stages].sort((x, y) => x.order - y.order) : deriveLegacyStages(group));

/** 評測期間用的階段：不含結案報告與選填階段（都沒有就退回全部）。 */
export const assessmentStages = (stages) => {
  const core = stages.filter((s) => s.type !== 'report' && !s.optional);
  return core.length ? core : stages;
};

/** 階段目前的狀態：past（已過）／current（進行中）／upcoming（未到）。 */
export function stageState(stage, now = new Date()) {
  if (now < stageStart(stage)) return 'upcoming';
  if (now > stageEnd(stage)) return 'past';
  return 'current';
}

/** 個人「課後複測開放日」（毫秒）：有 post 階段 → 該階段開始日；沒有 → null（呼叫端沿用 21 天規則）。 */
export function postOpensAt(group) {
  if (!hasCustomStages(group)) return null;
  const post = effectiveStages(group).find((s) => s.type === 'post');
  return post ? stageStart(post).getTime() : null;
}
