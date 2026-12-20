// Sprint T2：班級狀態（燈號、目前第幾站、本階段完成率 vs 時間進度、下一個截止）。
// 資料來源：group.stageProgress（伺服器依完成條件算好的每階段彙總，隱私門檻已在伺服器處理）＋ effectiveStages(group)。
// 燈號規則（需求單）：任何階段有逾期未完成＝落後（紅）；3 天內有截止、且完成率低於時間進度＝注意（黃）；其他＝正常（綠）。
import { effectiveStages, stageStart, stageEnd, stageState, toYmd, STAGE_TYPE_LABEL } from './stages.js';

const DAY = 86400000;
export const SOON_DAYS = 3;
export const LIGHT_LABEL = { red: '落後', yellow: '注意', green: '正常' };

/** 把階段與伺服器彙總合在一起（以 id 對應；沒有彙總的階段視為「沒有資料來源」）。 */
export function stagesWithProgress(group, now = new Date()) {
  const progress = new Map((group?.stageProgress ?? []).map((p) => [p.id, p]));
  return effectiveStages(group).map((stage, index) => {
    const p = progress.get(stage.id) ?? null;
    return {
      ...stage, index, label: stage.name || STAGE_TYPE_LABEL[stage.type] || '階段',
      state: stageState(stage, now),
      progress: p,
      // 逾期以伺服器為準（含隱私隱藏）；沒有彙總時不判斷
      overdue: Boolean(p?.overdue),
    };
  });
}

/** 時間進度（0–100）：這個階段已經走過幾 %。 */
export function timeProgress(stage, now = new Date()) {
  const a = stageStart(stage).getTime();
  const b = stageEnd(stage).getTime();
  if (b <= a) return 100;
  return Math.max(0, Math.min(100, Math.round(((now.getTime() - a) / (b - a)) * 100)));
}

// 「還有幾天」＝截止日與今天（台灣日期）相差幾個日曆天：今天截止＝0、明天＝1
const daysUntil = (stage, now) => Math.round((Date.parse(`${stage.endDate}T00:00:00+08:00`) - Date.parse(`${toYmd(now.toISOString())}T00:00:00+08:00`)) / DAY);

/** 目前階段：進行中的第一站；沒有就下一個未到的；都過了就最後一站。 */
export function currentStageOf(stages) {
  return stages.find((s) => s.state === 'current') ?? stages.find((s) => s.state === 'upcoming') ?? stages[stages.length - 1] ?? null;
}

/**
 * 班級狀態總結。
 * - light：red／yellow／green（未開始的班固定 green，原因「尚未開始」）。
 * - reason：燈號旁的一句文字（不只靠顏色）。
 */
export function classStatus(group, now = new Date()) {
  const stages = stagesWithProgress(group, now);
  if (!stages.length) return { stages, light: 'green', lightLabel: LIGHT_LABEL.green, reason: '尚未設定時程', current: null, currentNo: 0, total: 0, next: null };
  const overdue = stages.filter((s) => s.overdue);
  const current = currentStageOf(stages);
  const timePct = current ? timeProgress(current, now) : 0;
  const cp = current?.progress;
  const rate = cp && !cp.hidden && cp.rate !== null && cp.rate !== undefined ? cp.rate : null;

  // 下一個截止：還沒結束、非選填、有資料的階段裡，截止日最近的
  const upcomingEnds = stages
    .filter((s) => s.state !== 'past' && !s.optional)
    .sort((a, b) => stageEnd(a).getTime() - stageEnd(b).getTime());
  const nx = upcomingEnds[0] ?? null;
  const np = nx?.progress;
  const next = nx ? {
    stage: nx, date: nx.endDate, days: daysUntil(nx, now),
    missing: np && !np.hidden && np.total !== null && np.done !== null ? np.total - np.done : null,
  } : null;

  let light = 'green'; let reason = '進度正常';
  if (overdue.length) {
    light = 'red';
    reason = `${overdue.map((s) => s.label).join('、')} 已逾期未完成`;
  } else if (next && next.days <= SOON_DAYS && next.days >= 0 && np && !np.hidden && np.rate !== null && np.rate < timeProgress(nx, now)) {
    light = 'yellow';
    reason = `${nx.label} 將於 ${next.days === 0 ? '今天' : `${next.days} 天內`}截止，完成率低於時間進度`;
  } else if (stages.every((s) => s.state === 'upcoming')) {
    reason = '尚未開始';
  }
  return {
    stages, light, lightLabel: LIGHT_LABEL[light], reason,
    current, currentNo: current ? current.index + 1 : 0, total: stages.length,
    currentRate: rate, currentTimePct: timePct, next, overdueCount: overdue.length,
  };
}
