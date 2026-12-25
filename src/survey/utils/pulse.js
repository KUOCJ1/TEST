// 追蹤 360°（Sprint 51）的前端小工具。規則在伺服器 server/src/lib/pulse360.js。
import { getAssessment } from '../data/assessments/index.js';
import { MIN_GROUP } from './privacyThreshold.js';

// 目前支援的兩份都已下架，伺服器會擋發起，畫面不會出現；其他題庫要用時加在這裡（前後端各一份）。
export const PULSE_ASSESSMENTS = new Set(['leadership-9d', 'leadership-360-70']);
export const MIN_PULSE_RATERS = MIN_GROUP;
export const MAX_PULSE_RATERS = 15;

export const CHANGE_LABELS = {
  better: '明顯進步', slightly: '有些進步', same: '差不多', worse: '退步了',
};

/** 構面的題目（題號、反向題、文字），依題庫設定。 */
export function pulseQuestions(assessmentId, dimensionId) {
  const dim = getAssessment(assessmentId)?.DIMENSIONS?.find((d) => d.id === dimensionId);
  return (dim?.questions ?? []).map((q) => ({ id: q.id, reversed: Boolean(q.reversed), text: q.text }));
}

/** 發起時送給伺服器的題目（只有題號與反向題）。 */
export const pulseItems = (assessmentId, dimensionId) => pulseQuestions(assessmentId, dimensionId).map(({ id, reversed }) => ({ id, reversed }));

export const formatDelta = (d) => (d == null ? '' : d > 0 ? `+${d.toFixed(2)}` : d.toFixed(2));
