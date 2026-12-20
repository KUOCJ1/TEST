// Sprint T1：班級「階段」資料模型（設計說明：docs/CLASS_TIMELINE.md）。
//
// 班級原本只有 startDate／endDate 兩個日期；階段（stages）是有順序的清單，每個階段有名稱、類型、日期、是否選填。
// 沒有 stages 的舊班一律照舊（getGroupPhase 走原本的邏輯），畫面上用 deriveLegacyStages 推算成兩個階段，不寫回資料。
// 有 stages 的班：startDate／endDate 由階段同步（最早開始日、最後一個「評測階段」的截止日），
// 這樣提醒、複測、邀請等仍讀 startDate／endDate 的程式不用全部改。
//
// 前端有一份同樣的推算（src/survey/utils/stages.js），src/test/stages-consistency.test.js 檢查兩邊一致。
import { randomUUID } from 'node:crypto';

export const STAGE_TYPES = ['roster', 'pre', 'rater360', 'session', 'goal', 'practice', 'post', 'followup', 'report'];
export const STAGE_TYPE_LABEL = {
  roster: '名單與報到', pre: '課前評測', rater360: '他評', session: '上課或工作坊', goal: '目標設定',
  practice: '微練習與會談', post: '課後複測', followup: '30／60 天追蹤', report: '結案報告',
};
// 「結案報告」是評測結束後的整理，不算評測期間；選填階段（追蹤）也不拉長評測期間。
export const MAX_STAGES = 12;
const MAX_NAME = 30;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86400000;

/** 任何日期字串／ISO 時間 → 台灣當地的 YYYY-MM-DD；無效回 null。 */
export function toYmd(v) {
  if (typeof v !== 'string' || !v) return null;
  if (YMD.test(v)) return Number.isNaN(Date.parse(`${v}T00:00:00+08:00`)) ? null : v;
  const t = Date.parse(v);
  if (Number.isNaN(t)) return null;
  return new Date(t + 8 * 3600000).toISOString().slice(0, 10);
}
const ymdAdd = (ymd, days) => new Date(Date.parse(`${ymd}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
export const stageStart = (s) => new Date(`${s.startDate}T00:00:00+08:00`);
export const stageEnd = (s) => new Date(`${s.endDate}T23:59:59.999+08:00`);

/** 清洗教練送來的階段清單。 @returns {{stages: object[]} | {error: string}} */
export function sanitizeStages(input) {
  if (!Array.isArray(input)) return { error: '階段格式不正確' };
  if (input.length > MAX_STAGES) return { error: `階段最多 ${MAX_STAGES} 個` };
  const seen = new Set();
  const stages = [];
  for (const [i, raw] of input.entries()) {
    const s = raw ?? {};
    const name = typeof s.name === 'string' ? s.name.trim() : '';
    if (!name || name.length > MAX_NAME) return { error: `第 ${i + 1} 個階段請輸入名稱（最多 ${MAX_NAME} 字）` };
    if (!STAGE_TYPES.includes(s.type)) return { error: `第 ${i + 1} 個階段的類型不正確` };
    const startDate = toYmd(s.startDate);
    const endDate = toYmd(s.endDate);
    if (!startDate || !endDate) return { error: `「${name}」的開始日與截止日都要填` };
    if (endDate < startDate) return { error: `「${name}」的截止日不能早於開始日` };
    let id = typeof s.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(s.id) ? s.id : randomUUID();
    if (seen.has(id)) id = randomUUID();
    seen.add(id);
    stages.push({ id, name, type: s.type, order: i, startDate, endDate, optional: s.optional === true });
  }
  return { stages };
}

// ── 專案範本的預設階段（天數都是「相對上課日 D」）──────────────────
const st = (name, type, startOffset, endOffset, optional = false) => ({ name, type, startOffset, endOffset, optional });
export const STAGE_PRESETS = {
  workshop: { label: 'AI 職能工作坊', stages: [
    st('名單與報到', 'roster', -14, -10), st('課前評測', 'pre', -10, -2), st('上課', 'session', 0, 0),
    st('目標設定', 'goal', 0, 7), st('微練習與會談', 'practice', 1, 20), st('課後複測', 'post', 21, 33),
    st('30／60 天追蹤', 'followup', 30, 67, true), st('結案報告', 'report', 33, 40),
  ] },
  compass: { label: '領導力羅盤專案', stages: [
    st('名單與報到', 'roster', -14, -10), st('課前評測', 'pre', -10, -2), st('他評', 'rater360', -10, -2),
    st('上課', 'session', 0, 0), st('課後複測', 'post', 21, 33), st('結案報告', 'report', 33, 40),
  ] },
  disc: { label: 'DISC 團隊工作坊', stages: [
    st('名單與報到', 'roster', -14, -10), st('課前評測', 'pre', -10, -2), st('上課', 'session', 0, 0), st('結案報告', 'report', 2, 9),
  ] },
};

/** 範本的階段清單（相對天數）清洗；offset 是整數、結束不早於開始。 */
export function sanitizeTemplateStages(input) {
  if (!Array.isArray(input)) return { error: '範本階段格式不正確' };
  if (input.length > MAX_STAGES) return { error: `階段最多 ${MAX_STAGES} 個` };
  const out = [];
  for (const [i, raw] of input.entries()) {
    const s = raw ?? {};
    const name = typeof s.name === 'string' ? s.name.trim() : '';
    if (!name || name.length > MAX_NAME) return { error: `範本第 ${i + 1} 個階段請輸入名稱` };
    if (!STAGE_TYPES.includes(s.type)) return { error: `範本第 ${i + 1} 個階段的類型不正確` };
    const a = Number(s.startOffset); const b = Number(s.endOffset);
    if (!Number.isInteger(a) || !Number.isInteger(b) || Math.abs(a) > 365 || Math.abs(b) > 365 || b < a) return { error: `範本「${name}」的相對天數不正確` };
    out.push({ name, type: s.type, startOffset: a, endOffset: b, optional: s.optional === true });
  }
  return { stages: out };
}

/** 範本階段 + 上課日 → 絕對日期的階段（存下來之後不再受範本影響）。 */
export function generateStages(templateStages, eventDate) {
  const d = toYmd(eventDate);
  if (!d || !Array.isArray(templateStages)) return [];
  return templateStages.map((t, i) => ({
    id: randomUUID(), name: t.name, type: t.type, order: i,
    startDate: ymdAdd(d, t.startOffset), endDate: ymdAdd(d, t.endOffset), optional: t.optional === true,
  }));
}

/** 沒有 stages 的舊班：用 startDate／endDate 推算成「課前、課後」兩個階段（只用來顯示，不寫回）。 */
export function deriveLegacyStages(group) {
  const start = toYmd(group.startDate ?? '');
  const end = toYmd(group.endDate ?? '');
  if (!start && !end) return [];
  const a = start ?? end; const b = end ?? start;
  return [
    { id: 'legacy-pre', name: '課前評測', type: 'pre', order: 0, startDate: a, endDate: b, optional: false },
    { id: 'legacy-post', name: '課後複測', type: 'post', order: 1, startDate: a, endDate: b, optional: false },
  ];
}

export const hasCustomStages = (group) => Array.isArray(group?.stages) && group.stages.length > 0;
export const stagesOf = (group) => (hasCustomStages(group) ? [...group.stages].sort((x, y) => x.order - y.order) : deriveLegacyStages(group));

/** 評測期間用的階段：不含結案報告與選填階段（都沒有就退回全部）。 */
const assessmentStages = (stages) => {
  const core = stages.filter((s) => s.type !== 'report' && !s.optional);
  return core.length ? core : stages;
};

/** 階段 → startDate／endDate（YYYY-MM-DD）：最早開始日、評測階段的最晚截止日。 */
export function datesFromStages(stages) {
  if (!stages.length) return { startDate: null, endDate: null };
  const core = assessmentStages(stages);
  return {
    startDate: stages.map((s) => s.startDate).sort()[0],
    endDate: core.map((s) => s.endDate).sort().at(-1),
  };
}

/** 有 stages 的班：now → not_started／in_progress／closed／published。沒有 stages 時呼叫端走原本的邏輯。 */
export function phaseFromStages(group, now = new Date()) {
  const stages = stagesOf(group);
  const first = new Date(Math.min(...stages.map((s) => stageStart(s).getTime())));
  if (now < first) return 'not_started';
  const lastEnd = new Date(Math.max(...assessmentStages(stages).map((s) => stageEnd(s).getTime())));
  if (now <= lastEnd) return 'in_progress';
  return group.publishedAt ? 'published' : 'closed';
}

/** 同步 startDate／endDate（有 stages 時）。就地修改並回傳 group。 */
export function syncDatesFromStages(group) {
  if (!hasCustomStages(group)) return group;
  const d = datesFromStages(group.stages);
  group.startDate = d.startDate;
  group.endDate = d.endDate;
  return group;
}

/** 階段目前的狀態：past（已過）／current（進行中）／upcoming（未到）。 */
export function stageState(stage, now = new Date()) {
  if (now < stageStart(stage)) return 'upcoming';
  if (now > stageEnd(stage)) return 'past';
  return 'current';
}
