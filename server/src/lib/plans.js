import { randomUUID } from 'node:crypto';
import { isArchived } from './groupArchive.js';
import { learnerSide, openAssignments } from './managers.js';
import { buildSummary } from './managerSummary.js';

// 個人發展計畫 IDP（S4，與主管角色同一個開關；規格 docs/MANAGER_ROLE.md 第 8 節）。
//
// 一份計畫有兩層內容：
//   draft   只有本人看得到、可以隨時改；
//   content 送出後的版本，主管看得到。主管只能確認或退回，不能改員工的文字。
// 目標、指標、完成日、構面有變（或增減項目）要重新確認，並把前一版收進 versions；只改行動或需要的支持不用。
export const MAX_ITEMS = 3;
export const MAX_ACTIONS = 5;
export const MAX_NOTES = 200;
const MAX_VERSIONS = 20;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const day = (v) => (typeof v === 'string' && DAY.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v ? v : null);
const taipeiToday = (now = Date.now()) => new Date(now + 8 * 3600000).toISOString().slice(0, 10);

export function defaultPeriod(now = Date.now()) {
  const startDate = taipeiToday(now);
  const [y, m, d] = startDate.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + 7, 0)).getUTCDate(); // 6 個月後那個月的最後一天（8/31 → 2/28）
  return { startDate, endDate: new Date(Date.UTC(y, m - 1 + 6, Math.min(d, last))).toISOString().slice(0, 10) };
}

/** 一律重新組裝，不沿用前端送來的物件。id 只接受這份計畫本來就有的，否則重給。 */
export function sanitizeContent(input, known = null) {
  const def = defaultPeriod();
  const knownItems = new Map((known ?? []).flatMap((c) => c?.items ?? []).map((i) => [i.id, i]));
  const items = (Array.isArray(input?.items) ? input.items : []).slice(0, MAX_ITEMS).map((raw) => {
    const prev = knownItems.get(raw?.id);
    const prevActions = new Set((prev?.actions ?? []).map((a) => a.id));
    return {
      id: prev ? prev.id : randomUUID(),
      dimensionId: text(raw?.dimensionId, 60) || null, dimensionName: text(raw?.dimensionName, 60) || null,
      goal: text(raw?.goal, 300), metric: text(raw?.metric, 200), support: text(raw?.support, 300), dueDate: day(raw?.dueDate),
      actions: (Array.isArray(raw?.actions) ? raw.actions : []).slice(0, MAX_ACTIONS)
        .map((a) => ({ id: prevActions.has(a?.id) ? a.id : randomUUID(), text: text(a?.text, 200) })).filter((a) => a.text),
    };
  });
  return { startDate: day(input?.startDate) ?? def.startDate, endDate: day(input?.endDate) ?? def.endDate, items };
}

/** 送出前的檢查；沒問題回 null。 */
export function contentProblem(c) {
  if (!c?.items?.length) return '請至少填一項發展重點';
  if (c.endDate <= c.startDate) return '計畫的結束日要晚於開始日';
  for (const [i, it] of c.items.entries()) {
    const n = `第 ${i + 1} 項`;
    if (!it.goal) return `${n}還沒寫目標`;
    if (!it.metric) return `${n}還沒寫成功指標`;
    if (!it.dueDate) return `${n}還沒選完成日`;
    if (it.dueDate < c.startDate || it.dueDate > c.endDate) return `${n}的完成日要在計畫期間內`;
    if (!it.actions.length) return `${n}至少要有一個行動`;
  }
  return null;
}

const key = (c) => JSON.stringify([c.startDate, c.endDate, [...c.items].sort((a, b) => a.id.localeCompare(b.id)).map((i) => [i.id, i.dimensionId, i.goal, i.metric, i.dueDate])]);
export const needsReconfirm = (before, after) => key(before) !== key(after);

export const currentPlan = (db, learnerId, groupId) => (db.data.developmentPlans ?? []).find((p) => p.learnerId === learnerId && p.groupId === groupId && p.status !== 'done') ?? null;
const latestSent = (db, learnerId, groupId) => (db.data.developmentPlans ?? []).filter((p) => p.learnerId === learnerId && p.groupId === groupId && p.content)
  .sort((a, b) => (a.status === 'done') - (b.status === 'done') || b.createdAt.localeCompare(a.createdAt))[0] ?? null;

/** 主管看得到的那一份：送出過的才算；只有草稿時視同還沒有。 */
export const planForManager = latestSent;

/** 主管清單上的 IDP 狀態。草稿不透露，一律是「尚未送出」。 */
export const planStatus = (db, learnerId, groupId) => latestSent(db, learnerId, groupId)?.status ?? 'none';

/**
 * 主管清單上的進度：只有數字與日期，不含內容。確認過、還沒完成的計畫才有；一律看送出的版本，不看草稿。
 * 逾期＝完成日已過，而且那一項還有行動沒做。
 */
export function planProgress(p, now = Date.now()) {
  if (!p?.content || !p.confirmedAt || p.status === 'done') return null;
  const items = p.content.items.map((i) => ({ dueDate: i.dueDate, total: i.actions.length, done: p.progress[i.id] ? i.actions.length : i.actions.filter((a) => p.progress[a.id]).length }));
  const total = items.reduce((a, i) => a + i.total, 0);
  if (!total) return null;
  const nextDue = items.filter((i) => i.done < i.total).map((i) => i.dueDate).sort()[0] ?? null;
  const last = Math.max(Date.parse(p.confirmedAt), Date.parse(p.lastProgressAt ?? 0) || 0);
  return { done: items.reduce((a, i) => a + i.done, 0), total, nextDue, overdue: Boolean(nextDue) && nextDue < taipeiToday(now), stale: Boolean(nextDue) && now - last >= 30 * 86400000 };
}

/** 學員能不能寫：有生效中的主管、班級沒封存、還在班上。 */
export function writeGate(db, learnerId, groupId) {
  const group = (db.data.groups ?? []).find((g) => g.id === groupId);
  if (group && isArchived(group)) return { archived: true };
  const a = openAssignments(db).find((x) => x.learnerId === learnerId && x.groupId === groupId && x.status === 'active');
  return a && learnerSide(db, a) ? { assignment: a, group } : { none: true };
}

export function saveDraft(db, { learnerId, groupId, assessmentId }, input) {
  const now = new Date().toISOString();
  let p = currentPlan(db, learnerId, groupId);
  if (!p) {
    p = { id: randomUUID(), learnerId, groupId, assessmentId, status: 'draft', rev: 0, draft: null, content: null, progress: {}, versions: [], notes: [], returnNote: null, submittedAt: null, confirmedAt: null, completedAt: null, createdAt: now, updatedAt: now, lastProgressAt: null };
    (db.data.developmentPlans ??= []).push(p);
  }
  p.draft = sanitizeContent(input, [p.draft, p.content]);
  p.updatedAt = now;
  return p;
}

/** 送出草稿。回傳 'submitted'（要主管確認）或 'updated'（只改行動／支持，不用重新確認）。 */
export function submitDraft(p) {
  const now = new Date().toISOString();
  const minor = p.status === 'confirmed' && !needsReconfirm(p.content, p.draft);
  if (!minor && p.confirmedContent && p.status === 'confirmed') p.versions = [...p.versions, { ...p.confirmedContent, confirmedAt: p.confirmedAt, replacedAt: now }].slice(-MAX_VERSIONS);
  p.content = p.draft;
  p.draft = null;
  p.rev += 1;
  p.updatedAt = now;
  if (minor) { p.confirmedContent = p.content; return 'updated'; }
  p.status = 'submitted'; p.submittedAt = now; p.returnNote = null;
  return 'submitted';
}

export function decide(p, decision, note) {
  const now = new Date().toISOString();
  p.status = decision; p.updatedAt = now; p.decidedAt = now;
  if (decision === 'confirmed') { p.confirmedAt = now; p.confirmedContent = p.content; p.returnNote = null; } else p.returnNote = note;
}

/** 勾選行動或標記項目完成。進度和內容分開存，改計畫文字時不會弄丟。 */
export function setProgress(p, { itemId, actionId, done }) {
  const item = p.content?.items.find((i) => i.id === itemId);
  if (!item || typeof done !== 'boolean') return false;
  const now = new Date().toISOString();
  const target = actionId ? item.actions.find((a) => a.id === actionId)?.id : item.id;
  if (!target) return false;
  if (done) p.progress[target] ??= now; else delete p.progress[target];
  p.lastProgressAt = now; p.updatedAt = now;
  return true;
}

/**
 * 追蹤紀錄；帶 item 就是寫給那個目標的評語。
 * 評語同時記下當時的目標文字：之後目標改寫或移除，評語不刪也不改，仍看得出是針對哪一句話。
 */
export function addNote(p, user, by, body, item = null) {
  const note = { id: randomUUID(), by, authorId: user.id, authorName: user.name, text: text(body, 1000), at: new Date().toISOString(), ...(item && { itemId: item.id, goal: item.goal }) };
  if (!note.text || p.notes.length >= MAX_NOTES) return null;
  p.notes.push(note);
  p.updatedAt = note.at; if (by === 'learner') p.lastProgressAt = note.at;
  return note;
}

const withProgress = (p, c) => c && ({
  startDate: c.startDate, endDate: c.endDate,
  items: c.items.map((i) => ({ ...i, doneAt: p.progress[i.id] ?? null, actions: i.actions.map((a) => ({ ...a, doneAt: p.progress[a.id] ?? null })) })),
});
const shared = (p) => ({
  id: p.id, status: p.status, rev: p.rev, content: withProgress(p, p.content), returnNote: p.returnNote,
  submittedAt: p.submittedAt, confirmedAt: p.confirmedAt, completedAt: p.completedAt, lastProgressAt: p.lastProgressAt,
  versions: p.versions.map((v) => ({ startDate: v.startDate, endDate: v.endDate, confirmedAt: v.confirmedAt, items: v.items.map(({ id, dimensionName, goal, metric, dueDate }) => ({ id, dimensionName, goal, metric, dueDate })) })),
  notes: p.notes.map(({ id, by, authorName, text: t, at, itemId = null, goal = null }) => ({ id, by, authorName, text: t, at, itemId, goal })),
});
export const learnerView = (p, readOnly) => ({ ...shared(p), groupId: p.groupId, assessmentId: p.assessmentId, draft: withProgress(p, p.draft), readOnly: readOnly || p.status === 'done' });

/** 教練版：本班唯讀。不含草稿、退回意見與追蹤紀錄（那是員工和主管之間的內容），也沒有任何分數。 */
export function coachPlanView(p) {
  if (!p?.content) return null;
  const { status, content, submittedAt, confirmedAt, completedAt, lastProgressAt } = shared(p);
  return { status, content, submittedAt, confirmedAt, completedAt, lastProgressAt };
}

/** 教練看的彙總：只有人數。 */
export function planSummary(db, groupId, now = Date.now()) {
  const open = openAssignments(db).filter((a) => a.groupId === groupId);
  const plans = open.map((a) => latestSent(db, a.learnerId, groupId)).filter((p) => p && ['confirmed', 'done'].includes(p.status));
  return { assigned: open.length, confirmed: plans.length, updated30: plans.filter((p) => p.lastProgressAt && now - Date.parse(p.lastProgressAt) < 30 * 86400000).length };
}

/** 主管版：不含草稿，也不說「正在改」。基準分數只在學員目前有分享這份評測時附上，不存進計畫。 */
export function managerPlanView(db, p, { shares }) {
  if (!p) return null;
  const v = shared(p);
  const s = shares?.[p.assessmentId] ? buildSummary(db, { learnerId: p.learnerId, groupId: p.groupId, assessmentId: p.assessmentId }) : null;
  const base = new Map((s?.dimensions ?? []).map((d) => [d.id, d.percent]));
  if (v.content) v.content.items = v.content.items.map((i) => (i.dimensionId && base.get(i.dimensionId) != null ? { ...i, baseline: base.get(i.dimensionId) } : i));
  return v;
}
