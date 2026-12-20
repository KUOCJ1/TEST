// Sprint T3：「學員 × 階段」狀態矩陣（班級工作區總覽）。
//
// 隱私（伺服器端處理，不是前端藏）：
//   - 目標設定、30／60 天追蹤、嚴格隱私題庫（羅盤）的他評：個人格一律 'class-only'（僅班級人數），
//     不回傳個人是否完成；欄頭只給人數，受測者少於 MIN_GROUP 位時連人數也不給（stageProgressForGroup 的 hidden）。
//   - 教練本來就看得到作答進度名單（課程行政），所以「課前、課後、一般他評、微練習」仍是個人格。
//   - 上課（session）沒有出席資料：個人格一律 'unrecorded'（未記錄），不判定缺席。
import { learnerIdsOf } from './learners.js';
import { stagesOf, stageState, stageEnd } from './stages.js';
import { buildStageContext, personStageDone, isCountOnlyStage, stageProgressForGroup } from './stageStatus.js';

const DAY = 86400000;
export const SOON_DAYS = 3;

/** 一格的狀態。done：完成｜overdue：逾期｜soon：3 天內到期｜current：進行中｜upcoming：未開始｜
 *  class-only：僅班級人數｜unrecorded：未記錄｜none：不適用（沒被指派、選填已過）。 */
export function cellState(stage, done, now) {
  if (stage.type === 'session') return 'unrecorded';
  if (done === null) return 'none';
  if (done) return 'done';
  const state = stageState(stage, now);
  if (state === 'upcoming') return 'upcoming';
  if (state === 'past') return stage.optional ? 'none' : 'overdue';
  const daysLeft = Math.round((Date.parse(`${stage.endDate}T00:00:00+08:00`) - Date.parse(`${new Date(now).toISOString().slice(0, 10)}T00:00:00+08:00`)) / DAY);
  return daysLeft <= SOON_DAYS ? 'soon' : 'current';
}

/** 個人燈號：2 項以上逾期紅、1 項逾期或有快到期黃、其他綠。（只算個人可見的格子） */
export function rowLight(cells) {
  const v = Object.values(cells);
  const overdue = v.filter((c) => c === 'overdue').length;
  if (overdue >= 2) return 'red';
  if (overdue === 1 || v.includes('soon')) return 'yellow';
  return 'green';
}

export function stageMatrixForGroup(db, group, now = new Date()) {
  const ctx = buildStageContext(db, group);
  const stages = stagesOf(group);
  const progress = new Map(stageProgressForGroup(db, group, now.getTime()).map((p) => [p.id, p]));
  const columns = stages.map((stage) => {
    const p = progress.get(stage.id);
    const countOnly = isCountOnlyStage(group, stage);
    const overduePeople = !countOnly && p && !p.hidden && p.total !== null && p.done !== null && p.overdue ? p.total - p.done : null;
    const daysOverdue = p?.overdue ? Math.max(1, Math.floor((now.getTime() - stageEnd(stage).getTime()) / DAY) + 1) : null;
    return {
      id: stage.id, name: stage.name, type: stage.type, optional: Boolean(stage.optional), startDate: stage.startDate, endDate: stage.endDate,
      state: stageState(stage, now), countOnly, available: p?.available !== false,
      hidden: Boolean(p?.hidden), done: p?.hidden ? null : p?.done ?? null, total: p?.hidden ? null : p?.total ?? null,
      overduePeople, daysOverdue,
    };
  });
  const rows = learnerIdsOf(db, group).map((userId) => {
    const u = db.data.users.find((x) => x.id === userId);
    const cells = {};
    for (const stage of stages) {
      cells[stage.id] = isCountOnlyStage(group, stage) ? 'class-only' : cellState(stage, personStageDone(ctx, userId, stage), now);
    }
    const visible = Object.fromEntries(Object.entries(cells).filter(([, c]) => c !== 'class-only'));
    const light = rowLight(visible);
    const overdueCount = Object.values(visible).filter((c) => c === 'overdue').length;
    return { userId, name: u?.name ?? '', lastActiveDay: u?.activeDays?.at(-1) ?? null, cells, light, overdueCount };
  });
  const rank = { red: 0, yellow: 1, green: 2 };
  rows.sort((a, b) => rank[a.light] - rank[b.light] || b.overdueCount - a.overdueCount || a.name.localeCompare(b.name, 'zh-Hant'));
  return { columns, rows };
}

/** 這個人「已逾期、而且個人可見」的階段：個人提醒信只寫這些。 */
export function overdueStagesOf(db, group, userId, now = new Date()) {
  const ctx = buildStageContext(db, group);
  return stagesOf(group).filter((stage) => {
    if (isCountOnlyStage(group, stage) || stage.type === 'session' || stage.type === 'report' || stage.type === 'roster') return false;
    return cellState(stage, personStageDone(ctx, userId, stage), now) === 'overdue';
  });
}
