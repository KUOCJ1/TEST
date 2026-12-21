// 學員作答到一半離開時，答案會留在這台裝置的 localStorage（SurveyApp、CoursePostSurvey 的草稿）。
// 這裡把草稿找出來，讓首頁能顯示「你有一份作答進行中」並一鍵繼續。
// 草稿只存在這台裝置、不進伺服器，所以也只能在同一台裝置上續答。
//
// key 格式要與 SurveyApp.jsx、course/CoursePostSurvey.jsx 的 draftKey 一致：
//   自評：aiassess_draft_<userId>_<assessmentId>_v3
//   他評：aiassess_draft_<userId>_<assessmentId>_<raterType>_<rateeId>_v3
//   課後問卷：aiassess_draft_<userId>_<assessmentId>_v1
import { readJSON } from './storage.js';

const OTHER_TYPES = ['manager', 'peer', 'subordinate'];

const filled = (v) => v !== undefined && v !== null && String(v).trim() !== '';
const countAnswered = (obj) => (obj && typeof obj === 'object' ? Object.values(obj).filter(filled).length : 0);

/**
 * @param {string} userId
 * @param {Array<{id:string,name?:string}>} assessments 目前可用的評量（草稿屬於已下架或停用評量時不顯示）
 * @param {Storage} [storage]
 * @returns {Array<{key:string, assessmentId:string, assessmentName:string, raterType:string, rateeId:string|null, answered:number}>}
 */
export function findDrafts(userId, assessments, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  if (!userId || !storage) return [];
  const prefix = `aiassess_draft_${userId}_`;
  const names = new Map((assessments ?? []).map((a) => [a.id, a.name]));
  const out = [];
  let keys = [];
  try {
    for (let i = 0; i < storage.length; i += 1) keys.push(storage.key(i));
  } catch { keys = []; }
  keys.filter((k) => k && k.startsWith(prefix)).forEach((key) => {
    const m = key.slice(prefix.length).match(/^(.+?)(?:_(manager|peer|subordinate)_(.+))?_v[13]$/);
    if (!m) return;
    const [, assessmentId, raterType, rateeId] = m;
    if (!names.has(assessmentId)) return;
    if (raterType && !OTHER_TYPES.includes(raterType)) return;
    const answered = countAnswered(readJSON(key, {}));
    if (answered === 0) return;
    out.push({ key, assessmentId, assessmentName: names.get(assessmentId) || assessmentId, raterType: raterType || 'self', rateeId: rateeId || null, answered });
  });
  // 自評排前面，其次答得多的。
  return out.sort((a, b) => (a.raterType === 'self' ? 0 : 1) - (b.raterType === 'self' ? 0 : 1) || b.answered - a.answered);
}
