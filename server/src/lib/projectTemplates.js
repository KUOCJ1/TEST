// 專案範本（Sprint 21-C）：客戶專案開班用的固定組合——評量、附加問卷、是否專屬班級。
// 起因：開班時自己挑評量，容易選錯（客戶甲 360 的班級開在 L9D）。範本由管理員維護；教練開班選範本，
// 評量就鎖定，不能另選、也不能事後改成別份。

import { STAGE_PRESETS, sanitizeTemplateStages } from './stages.js';

const MAX_NAME = 80;
const MAX_NOTES = 500;

/**
 * 清洗並驗證範本欄位。
 * @returns {{template: object} | {error: string}}
 */
export function sanitizeTemplate(body, data) {
  const b = body ?? {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name || name.length > MAX_NAME) return { error: `請輸入範本名稱（最多 ${MAX_NAME} 字）` };
  const clientName = typeof b.clientName === 'string' ? b.clientName.trim().slice(0, MAX_NAME) : '';
  const notes = typeof b.notes === 'string' ? b.notes.trim().slice(0, MAX_NOTES) : '';
  const assessments = data.assessments ?? [];
  const main = assessments.find((a) => a.id === b.assessmentId);
  if (!main || main.classOnly) return { error: '評量不存在，或這份評量只能附加、不能當班級的主要評量' };
  if (!main.enabled) return { error: '這份評量目前未開放，請先在「題庫啟用狀態」啟用' };
  const extra = Array.isArray(b.extraAssessmentIds)
    ? [...new Set(b.extraAssessmentIds)].filter((id) => assessments.some((a) => a.id === id && a.enabled && a.classOnly)).slice(0, 5)
    : [];
  // 預設階段（Sprint T1）：選一組預設（stagePreset），或直接給相對天數的清單（stages）；都沒給＝沒有階段。
  let stages; // 沒給＝不動（編輯範本時不會把原有的階段洗掉）
  if (Array.isArray(b.stages)) {
    const r = sanitizeTemplateStages(b.stages);
    if (r.error) return { error: r.error };
    stages = r.stages;
  } else if (typeof b.stagePreset === 'string' && b.stagePreset) {
    const preset = STAGE_PRESETS[b.stagePreset];
    if (!preset) return { error: '不認得的階段預設' };
    stages = preset.stages.map((s) => ({ ...s }));
  }
  return { template: { name, clientName, assessmentId: main.id, extraAssessmentIds: extra, exclusive: b.exclusive === true, notes, ...(stages !== undefined && { stages }) } };
}

/** 教練端看到的欄位（不含備註以外的內部資訊）。 */
export const publicTemplate = (t) => ({
  id: t.id, name: t.name, clientName: t.clientName ?? '', assessmentId: t.assessmentId,
  extraAssessmentIds: t.extraAssessmentIds ?? [], exclusive: t.exclusive === true, notes: t.notes ?? '', stages: t.stages ?? [],
});

/**
 * 一次性補齊：還沒設定階段的既有範本，依名稱帶入對應的預設（AI 職能→工作坊、羅盤／領導力→羅盤專案、DISC→DISC）。
 * 名稱對不上的不動（管理員在範本頁自己選預設）。只補沒有 stages 欄位的範本，已設定過的絕不覆蓋。
 * @returns {number} 補了幾個
 */
export function backfillTemplateStages(data) {
  let n = 0;
  for (const t of data.projectTemplates ?? []) {
    if (Array.isArray(t.stages)) continue;
    const key = /DISC/i.test(t.name) ? 'disc' : /羅盤|領導力/.test(t.name) ? 'compass' : /AI|職能/i.test(t.name) ? 'workshop' : null;
    if (!key) continue;
    t.stages = STAGE_PRESETS[key].stages.map((s) => ({ ...s }));
    n += 1;
  }
  return n;
}
