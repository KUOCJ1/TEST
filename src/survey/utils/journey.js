// Sprint T6：學員端「我的旅程」。階段與日期來自班級（教練端同一份 group.stages），
// 「這週要做的」與首頁 NextStepCard 同一個來源（computeNextStep）——教練端與學員端的截止日永遠一致。
// 個人狀態只用學員自己看得到的資料：自己的作答（課前、課後）、自己的目標；其他階段沒有個人狀態，只顯示日期。
import { effectiveStages, stageState, STAGE_TYPE_LABEL, toYmd } from './stages.js';
import { selfDonePhases } from './nextStep.js';

const DAY = 86400000;
export const STATUS_LABEL = {
  done: '已完成', overdue: '已過截止日，還沒完成', soon: '快到期', current: '進行中', upcoming: '還沒到', info: '',
};

/** 自己在這一站的狀態；沒有個人資料的階段回 'info'（只顯示日期）。 */
function ownDone(stage, group, { mySubmissions, goals }) {
  switch (stage.type) {
    case 'roster': return true; // 能看到這個班，就是已加入
    case 'pre': return selfDonePhases(mySubmissions, group.id).has('pre');
    case 'post': return selfDonePhases(mySubmissions, group.id).has('post');
    case 'goal': return (goals ?? []).some((g) => (g.assessmentId ?? 'ai-competency') === (group.assessmentId ?? 'ai-competency'));
    default: return null;
  }
}

export function journeyStages(group, data = {}, now = new Date()) {
  const todayYmd = toYmd(now.toISOString());
  return effectiveStages(group).map((s, index) => {
    const state = stageState(s, now);
    const done = ownDone(s, group, { mySubmissions: data.mySubmissions ?? [], goals: data.goals ?? [] });
    let status = 'info';
    if (done === true) status = 'done';
    else if (done === false) {
      if (state === 'upcoming') status = 'upcoming';
      else if (state === 'past') status = s.optional ? 'info' : 'overdue';
      else {
        const left = Math.round((Date.parse(`${s.endDate}T00:00:00+08:00`) - Date.parse(`${todayYmd}T00:00:00+08:00`)) / DAY);
        status = left <= 3 ? 'soon' : 'current';
      }
    }
    return { ...s, index, label: s.name || STAGE_TYPE_LABEL[s.type] || '階段', state, status };
  });
}

/** 目前站：進行中的第一站；沒有就下一個還沒到的；都過了就最後一站。 */
export function currentJourneyStage(stages) {
  return stages.find((s) => s.state === 'current') ?? stages.find((s) => s.state === 'upcoming') ?? stages[stages.length - 1] ?? null;
}

/** 「還有幾天截止」（今天＝0）；已過回負數。 */
export function daysLeft(stage, now = new Date()) {
  const todayYmd = toYmd(now.toISOString());
  return Math.round((Date.parse(`${stage.endDate}T00:00:00+08:00`) - Date.parse(`${todayYmd}T00:00:00+08:00`)) / DAY);
}
