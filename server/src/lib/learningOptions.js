import { randomUUID } from 'node:crypto';
import { isGroupArchived } from './groupArchive.js';
import { getGroupPhase } from './helpers.js';

// 班級的「學習發展方式」（2026-12-24 S1）：教練勾選學員看得到哪些——
//   reading 延伸閱讀（第二大腦）、practice 四週微練習、goals 發展目標（含發展活動建議與「選一件事」）、materials 教練自備教材。
// 沒設定過的班（既有班級）與沒有班級的作答：前三項開、自備教材關，和以前一樣。
// 關閉只是「不再推薦」：學員已建立的目標、練習、清單照常看得到。
export const LEARNING_KEYS = ['reading', 'practice', 'goals', 'materials'];
export const DEFAULT_LEARNING = Object.freeze({ reading: true, practice: true, goals: true, materials: false });
export const MAX_MATERIALS = 20;
const MAX = { title: 80, url: 500, note: 120, dimensionId: 60 };

export function learningOptionsOf(group) {
  const o = group?.learningOptions ?? {};
  return Object.fromEntries(LEARNING_KEYS.map((k) => [k, typeof o[k] === 'boolean' ? o[k] : DEFAULT_LEARNING[k]]));
}

/** 只收認得的鍵與布林值；沒帶的沿用目前設定。格式不對回 null。 */
export function sanitizeLearningOptions(raw, group) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const next = learningOptionsOf(group);
  for (const k of LEARNING_KEYS) {
    if (raw[k] === undefined) continue;
    if (typeof raw[k] !== 'boolean') return null;
    next[k] = raw[k];
  }
  return next;
}

const text = (v) => (typeof v === 'string' ? v.trim() : '');

/** 自備教材：整份取代；只收 https 連結，不收帶帳密的網址。回傳 { materials } 或 { error }。 */
export function sanitizeMaterials(raw) {
  if (!Array.isArray(raw)) return { error: '教材格式不正確' };
  if (raw.length > MAX_MATERIALS) return { error: `每班最多 ${MAX_MATERIALS} 筆教材` };
  const materials = [];
  for (const [i, m] of raw.entries()) {
    const at = `第 ${i + 1} 筆教材`;
    const title = text(m?.title); const url = text(m?.url); const note = text(m?.note);
    if (!title) return { error: `${at}：請填標題` };
    if (title.length > MAX.title) return { error: `${at}：標題最多 ${MAX.title} 字` };
    if (note.length > MAX.note) return { error: `${at}：說明最多 ${MAX.note} 字` };
    let u;
    try { u = new URL(url); } catch { return { error: `${at}：連結格式不正確` }; }
    if (u.protocol !== 'https:' || u.username || u.password || url.length > MAX.url) return { error: `${at}：連結要以 https:// 開頭` };
    const dimensionId = text(m?.dimensionId).slice(0, MAX.dimensionId) || null;
    materials.push({ id: typeof m?.id === 'string' && /^[\w-]{1,64}$/.test(m.id) ? m.id : randomUUID(), title, url: u.href, note, dimensionId });
  }
  return { materials };
}

/** 沒有班級的作答：沿用目前進行中的班級；多班時任一班開放就開放。沒有進行中的班級＝預設。 */
function learningFromActiveGroups(db, userId) {
  const groups = (db.data.groups ?? []).filter((g) => (g.memberIds ?? []).includes(userId) && !isGroupArchived(db, g.id) && getGroupPhase(g) === 'in_progress');
  if (!groups.length) return { options: { ...DEFAULT_LEARNING }, materials: [] };
  const all = groups.map(learningOptionsOf);
  return {
    options: Object.fromEntries(LEARNING_KEYS.map((k) => [k, all.some((o) => o[k])])),
    materials: groups.flatMap((g, i) => (all[i].materials ? g.materials ?? [] : [])),
  };
}

/** 這筆結果適用的設定：指定 submissionId（只認本人的自評），否則取該評量（或全部）最新一筆自評。 */
export function learningForUser(db, userId, { assessmentId = null, submissionId = null } = {}) {
  const own = (db.data.submissions ?? []).filter((s) => s.userId === userId && (s.raterType ?? 'self') === 'self' && !s.surveyGroupId);
  const sub = submissionId
    ? own.find((s) => s.id === submissionId)
    : own.filter((s) => !assessmentId || (s.assessmentId ?? 'ai-competency') === assessmentId)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
  if (sub ? !sub.groupId : !submissionId) return learningFromActiveGroups(db, userId);
  const group = sub?.groupId ? (db.data.groups ?? []).find((g) => g.id === sub.groupId) : null;
  const options = learningOptionsOf(group);
  // 教材是班級內容：封存班與已離開班級的人不再提供。
  const canSee = group && options.materials && !isGroupArchived(db, group.id) && (group.memberIds ?? []).includes(userId);
  return { options, materials: canSee ? (group.materials ?? []) : [] };
}
