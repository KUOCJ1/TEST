import { randomUUID } from 'node:crypto';
import { MIN_GROUP } from './privacyThreshold.js';
import { inScope, isSelf, pct } from './managerSummary.js';

// 主管看到的羅盤他評平均（docs/MANAGER_ROLE.md 第 4 節）。
// 平均固定在學員同意分享的當下，之後新增或重評都不改變。要公開一個新的平均之前，先和這位學員「歷來公開過的每一次」
// （不分主管、不分班級）比對：任何幾個平均相減都不能推出 1–2 位評分者，否則沿用舊數字，沒有可沿用的就不顯示。
// submissionIds 是「這次用了哪幾筆評分」，只供比對，不對任何人回傳；評分者的帳號不存在這裡。
const list = (db) => (db.data.managerOthersSnapshots ??= []);

/**
 * 把所有評分依「出現在哪幾次公開裡」分組：能由相減得到的最小單位就是這些組，每一組都要至少 MIN_GROUP 筆。
 * 以「評分紀錄」而不是「評分者」為單位，所以同一位重評也算少一筆、多一筆。
 */
export function canRelease(previous, ids) {
  const seen = new Map();
  [...previous, ids].forEach((set, i) => { for (const id of new Set(set)) seen.set(id, `${seen.get(id) ?? ''}${i},`); });
  const size = new Map();
  for (const key of seen.values()) size.set(key, (size.get(key) ?? 0) + 1);
  return ids.length > 0 && [...size.values()].every((n) => n >= MIN_GROUP);
}

/** 目前算得進去的他評：同儕與部屬、同一階段、不含檢視者本人，每位取最新一筆。 */
function currentRatings(db, { learnerId, groupId, assessmentId, viewerId }) {
  const rows = (db.data.submissions ?? []).filter((s) => (s.rateeId ?? s.userId) === learnerId && inScope(s, groupId, assessmentId));
  const time = (s) => Date.parse(s.createdAt) || 0;
  const self = rows.filter((s) => isSelf(s) && s.userId === learnerId && s.result).sort((a, b) => time(b) - time(a))[0];
  const latest = new Map();
  for (const s of rows) {
    if (!['peer', 'subordinate'].includes(s.raterType) || s.userId === viewerId || (s.phase ?? null) !== (self?.phase ?? null)) continue;
    const cur = latest.get(s.userId);
    if (!cur || time(s) >= time(cur)) latest.set(s.userId, s);
  }
  return [...latest.values()];
}

/** 各構面平均。只要有一位缺某個構面，那個構面就不給：否則各構面的人數不同，比對名單時會失準。 */
function averages(subs) {
  const by = new Map();
  for (const s of subs) for (const d of s.result?.dimensions ?? []) {
    if (pct(d) == null) continue;
    if (!by.has(d.id)) by.set(d.id, { id: d.id, name: d.name, all: [] });
    by.get(d.id).all.push(pct(d));
  }
  return [...by.values()].filter((d) => d.all.length === subs.length)
    .map(({ id, name, all }) => ({ id, name, percent: Math.round(all.reduce((x, y) => x + y, 0) / all.length) }));
}

const intact = (snap, byId) => snap.submissionIds.every((id) => byId.has(id));
const index = (db) => new Map((db.data.submissions ?? []).map((s) => [s.id, s]));

/** 學員同意的當下呼叫一次。回傳要給主管看的那一筆的 id；不能給就回 null（不說原因）。 */
export function takeSnapshot(db, ctx) {
  const subs = currentRatings(db, ctx);
  if (subs.length < MIN_GROUP) return null;
  const ids = subs.map((s) => s.id).sort();
  const past = list(db).filter((x) => x.learnerId === ctx.learnerId && x.assessmentId === ctx.assessmentId);
  const byId = index(db);
  const reusable = past.filter((x) => x.dims && x.groupId === ctx.groupId && intact(x, byId) && !x.submissionIds.some((id) => byId.get(id).userId === ctx.viewerId));
  const same = reusable.find((x) => x.submissionIds.join() === ids.join());
  if (same) return same.id;
  if (!canRelease(past.map((x) => x.submissionIds), ids)) return reusable.at(-1)?.id ?? null;
  const dims = averages(subs);
  if (!dims.length) return null;
  const snap = { id: randomUUID(), learnerId: ctx.learnerId, assessmentId: ctx.assessmentId, groupId: ctx.groupId, submissionIds: ids, dims, takenAt: new Date().toISOString() };
  list(db).push(snap);
  return snap.id;
}

/** 主管查看時：只讀同意當下存的那一筆。用到的評分有任何一筆不在了，就不給。 */
export function readSnapshot(db, id, viewerId) {
  const snap = id ? list(db).find((x) => x.id === id) : null;
  if (!snap?.dims) return null;
  const byId = index(db);
  return intact(snap, byId) && !snap.submissionIds.some((s) => byId.get(s).userId === viewerId) ? snap.dims : null;
}

const shareCtx = (a, assessmentId) => ({ learnerId: a.learnerId, groupId: a.groupId, assessmentId, viewerId: a.managerId });

/** 分享設定改變時同步：同意就固定平均，撤回就拿掉連結（舊紀錄留著供之後比對）。 */
export function syncShare(db, a, assessmentId, shared) {
  if (assessmentId !== 'leadership-compass') return;
  a.othersSnapshots ??= {};
  if (shared) a.othersSnapshots[assessmentId] = takeSnapshot(db, shareCtx(a, assessmentId));
  else delete a.othersSnapshots[assessmentId];
}

/** 評分資料被刪除之後：用到它的平均作廢，仍在分享中的重算一次（同樣要通過 canRelease）；評分全都不在的紀錄整筆刪除。 */
export function settleSnapshots(db) {
  const byId = index(db);
  const voided = new Set();
  for (const x of list(db)) if (x.dims && !intact(x, byId)) { x.dims = null; voided.add(x.id); }
  db.data.managerOthersSnapshots = list(db).filter((x) => x.submissionIds.some((id) => byId.has(id)));
  for (const a of db.data.managerAssignments ?? []) for (const [assessmentId, id] of Object.entries(a.othersSnapshots ?? {})) {
    if (voided.has(id)) a.othersSnapshots[assessmentId] = a.status === 'active' ? takeSnapshot(db, shareCtx(a, assessmentId)) : null;
  }
}

/** 定期清理：這位學員已經沒有任何主管關係紀錄（結束滿 1 年）時刪掉平均，只留比對用的名單。回傳處理筆數。 */
export function sweepSnapshots(db) {
  const before = list(db).length;
  settleSnapshots(db);
  const related = new Set((db.data.managerAssignments ?? []).map((a) => a.learnerId));
  let cleared = before - list(db).length;
  for (const x of list(db)) if (x.dims && !related.has(x.learnerId)) { x.dims = null; cleared += 1; }
  return cleared;
}
