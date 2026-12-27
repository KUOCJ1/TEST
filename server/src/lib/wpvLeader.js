// 主管處理準備度自評（wpv-leader）的情境判讀模組。題目只放在伺服器，不進前端程式包。
//
// **答案鍵與每題理由不在這個 repo**（公開）：存在資料庫 orgSurveyConfig 的 { id: 'wpv-leader', scenarioConfirmed, key }，
// 由管理員在後台輸入。scenarioConfirmed 預設 false＝鎖住：不顯示、不計分、不進報告與匯出（docs/WPV_SURVEY.md）。
// 作答存 wpvScenarioAnswers，不寫進 submissions，所以任何讀作答的端點都不會順帶送出；對錯在讀取時用目前的答案鍵計算。
import { clientMinOf, clientVisible } from './clientThreshold.js';
import { isComparable } from './comparable.js';

export const LEADER_ID = 'wpv-leader';
export const CHOICES = [{ id: 'fair', label: '合理要求' }, { id: 'grey', label: '灰色地帶，需要再了解' }, { id: 'bullying', label: '可能構成霸凌' }];
export const REASON_MAX = 500;
export const SCENARIOS = [
  { id: 'S1', text: '領班在早會上點名一位作業員說「你這種腦袋怎麼學得會」，之後三週幾乎每天都這樣講。' },
  { id: 'S2', text: '品保主管退回一批不良品，要求負責的作業員當天重新檢驗並寫下原因，語氣嚴肅，沒有人身攻擊。' },
  { id: 'S3', text: '業務主管把一位同事移出部門群組，理由是「他太吵」，之後重要通知都只在群組公布。' },
  { id: 'S4', text: '主管連續兩個月把最急、最難的單都排給同一位新人，其他人沒有。' },
  { id: 'S5', text: '經理在一對一面談時，指出課長連續三個月績效未達標，並一起訂出改善計畫與期限。' },
  { id: 'S6', text: '主管把一位曾經反映過問題的部屬調到夜班，沒有說明原因。' },
];
const IDS = SCENARIOS.map((s) => s.id);
const CHOICE_IDS = CHOICES.map((c) => c.id);

const record = (db) => (db.data.orgSurveyConfig ?? []).find((c) => c.id === LEADER_ID);
const complete = (key) => IDS.every((id) => CHOICE_IDS.includes(key?.[id]?.answer) && key[id].reason.trim());
/** 後台用（只能給管理員的端點）。 */
export const scenarioConfig = (db) => ({ scenarioConfirmed: record(db)?.scenarioConfirmed === true, key: record(db)?.key ?? {} });
/** 開放中：管理員確認過，而且 6 題的答案與理由都齊。 */
export const scenariosOn = (db) => { const c = scenarioConfig(db); return c.scenarioConfirmed && complete(c.key); };

function cleanKey(key) {
  if (!key || typeof key !== 'object' || Array.isArray(key)) return null;
  const out = {};
  for (const [id, v] of Object.entries(key)) {
    if (!IDS.includes(id) || !v || typeof v !== 'object') return null;
    if (v.answer && !CHOICE_IDS.includes(v.answer)) return null;
    if (typeof (v.reason ?? '') !== 'string' || (v.reason ?? '').length > REASON_MAX) return null;
    if (v.answer || v.reason?.trim()) out[id] = { answer: v.answer || null, reason: (v.reason ?? '').trim() };
  }
  return out;
}

/** 管理員儲存。回 { ok } 或 { status, error }。錯誤訊息不帶答案內容。 */
export function saveScenarioConfig(db, body = {}, now = new Date().toISOString()) {
  const cur = scenarioConfig(db);
  const key = body.key === undefined ? cur.key : cleanKey(body.key);
  if (!key) return { status: 400, error: '答案格式不正確：每題選一個答案，理由最多 500 字。' };
  if (body.scenarioConfirmed !== undefined && typeof body.scenarioConfirmed !== 'boolean') return { status: 400, error: '開關只能是開或關。' };
  const scenarioConfirmed = body.scenarioConfirmed ?? cur.scenarioConfirmed;
  if (scenarioConfirmed && !complete(key)) return { status: 409, error: '6 題的答案與理由都填齊，才能開放情境判讀。' };
  db.data.orgSurveyConfig = (db.data.orgSurveyConfig ?? []).filter((c) => c.id !== LEADER_ID).concat({ id: LEADER_ID, scenarioConfirmed, key, updatedAt: now });
  return { ok: true };
}

export const validAnswers = (a) => (a && typeof a === 'object' && IDS.every((id) => CHOICE_IDS.includes(a[id])) ? Object.fromEntries(IDS.map((id) => [id, a[id]])) : null);

/** 選灰色地帶對灰色題算對；對明確題記為「保守」（不算錯也不算對）。 */
const outcomeOf = (choice, answer) => (choice === answer ? 'correct' : choice === 'grey' ? 'conservative' : 'wrong');
const correctOf = (row, key) => IDS.filter((id) => outcomeOf(row.answers[id], key[id].answer) === 'correct').length;
export const answersOf = (db, submissionId) => (db.data.wpvScenarioAnswers ?? []).find((r) => r.submissionId === submissionId);

/** 作答送出之後的判讀（含正解與理由）。呼叫前要先確認 scenariosOn。 */
export function reviewOf(db, submission) {
  const { key } = scenarioConfig(db); const row = answersOf(db, submission.id);
  const previous = (db.data.submissions ?? [])
    .filter((s) => s.userId === submission.userId && s.assessmentId === LEADER_ID && s.createdAt < submission.createdAt && isComparable(s, submission) && answersOf(db, s.id))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const items = SCENARIOS.map((s) => ({ ...s, choice: row.answers[s.id], answer: key[s.id].answer, reason: key[s.id].reason, outcome: outcomeOf(row.answers[s.id], key[s.id].answer) }));
  return {
    enabled: true, answered: true, total: IDS.length, choices: CHOICES, items,
    correct: items.filter((i) => i.outcome === 'correct').length, conservative: items.filter((i) => i.outcome === 'conservative').length,
    ...(previous ? { previousCorrect: correctOf(answersOf(db, previous.id), key) } : {}),
  };
}

/** 班級彙總（客戶版報告用）：完成 5 人以上才給平均答對題數；不給逐題，避免全對或全錯時推回個人。 */
export function groupScenarioSummary(db, g) {
  if (!scenariosOn(db)) return { enabled: false };
  const { key } = scenarioConfig(db); const latest = new Map();
  for (const s of db.data.submissions ?? []) {
    // 以本班名義送出（主要評量或附加問卷），或沒有班級歸屬、但和本班主要評量相同的（同 coachScope）
    const own = s.surveyGroupId ? s.surveyGroupId === g.id : s.groupId ? s.groupId === g.id : g.assessmentId === LEADER_ID;
    if (s.assessmentId !== LEADER_ID || !own || !(g.memberIds ?? []).includes(s.userId) || !answersOf(db, s.id)) continue;
    if (!latest.has(s.userId) || latest.get(s.userId).createdAt < s.createdAt) latest.set(s.userId, s);
  }
  const n = latest.size;
  if (!clientVisible(LEADER_ID, n)) return { enabled: true, hidden: true, min: clientMinOf(LEADER_ID) };
  const sum = [...latest.values()].reduce((t, s) => t + correctOf(answersOf(db, s.id), key), 0);
  return { enabled: true, n, total: IDS.length, averageCorrect: Math.round((sum / n) * 10) / 10 };
}

/** 個人資料副本：鎖住時不帶。只有本人選了什麼，不含答案鍵。 */
export const exportScenarioAnswers = (db, rows) => (scenariosOn(db) ? rows.map((r) => ({ submissionId: r.submissionId, answers: r.answers, at: r.at })) : []);
