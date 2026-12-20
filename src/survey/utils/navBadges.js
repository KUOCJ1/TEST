import { getAssessment } from '../data/assessments/index.js';
import { retestDueAt, selfDonePhases } from './nextStep.js';
import { practiceDueThisWeek } from './practice.js';
import { isSelf } from './ownSubmissions.js';

// 導覽列的待辦數字（手機底部導覽、桌機側欄）：告訴學員「哪一頁有事要做、有幾件」。
// 規則和首頁的「下一步」「這週你的小步」同一套（nextStep.js、thisWeek.js），數字只算真的要去處理的事，
// 不算「進行中的目標」這種長期狀態，免得數字永遠不會歸零而被忽略。純函式，方便測試。

export const BADGE_CAP = 9; // 顯示成「9+」

/**
 * @returns {{ home: number, '360': number, learning: number }}
 */
export function computeNavBadges({
  assessments = [], mySubmissions = [], myGroups = [], groupMembers = [], goals = [],
  groupInvites = [], practice = null, reflectionsPending = 0, pulsesToRate = 0, now = Date.now(),
} = {}) {
  // 評量：待接受的班級邀請＋進行中的班級還沒做的課前評測、已到期的課後複測。
  let home = groupInvites.length;
  for (const g of myGroups) {
    if (g.phase !== 'in_progress') continue;
    const done = selfDonePhases(mySubmissions, g.id);
    if (!done.has('pre')) home += 1;
    else if (!done.has('post') && now >= retestDueAt(mySubmissions, g)) home += 1;
  }

  // 360°：同學裡還沒評過的人數（和首頁「還有 N 位同事等你評分」同一個算法）。
  let threeSixty = 0;
  const has360 = assessments.some((a) => getAssessment(a.id)?.SUPPORTS_360);
  if (has360 && groupMembers.length > 0) {
    const rated = new Set(mySubmissions.filter((s) => !isSelf(s)).map((s) => s.rateeId));
    threeSixty = groupMembers.filter((m) => !rated.has(m.id)).length;
  }

  // 追蹤 360° 的評分請求：每一份都是要處理的事。
  threeSixty += pulsesToRate;

  // 學習：本週微練習還沒做、待填的會後反思、檢視日已到的目標。
  const overdueGoals = goals.filter((g) => !g.achievedAt && g.reviewDate && new Date(g.reviewDate).getTime() <= now).length;
  const learning = (practiceDueThisWeek(practice) ? 1 : 0) + reflectionsPending + overdueGoals;

  return { home, '360': threeSixty, learning };
}

export const badgeText = (n) => (n > BADGE_CAP ? `${BADGE_CAP}+` : String(n));

/** 導覽按鈕的可及名稱：「360° 評測，3 項待辦」。 */
export const navLabel = (label, count) => (count ? `${label}，${count} 項待辦` : label);
