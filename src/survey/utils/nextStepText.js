// 「下一步」的標題文字：首頁的 NextStepCard 與「我的旅程」的「這週要做的」共用同一份，兩邊永遠一致。

export const NEXT_STEP_TITLE = {
  pre: (s) => `開始「${s.assessmentName}」課前評測`,
  post: (s) => `該回來複測了：「${s.assessmentName}」課後複測`,
  'keep-going': () => '先練習，過一陣子再複測',
  'rate-others': (s) => `還有 ${s.count} 位同事等你評分`,
  'retest-reminder': (s) => `該回來複測了：「${s.assessmentName}」`,
  'view-report': (s) => `看看你在「${s.assessmentName}」的成長報告`,
  'start-any': (s) => `開始你的第一次評測：「${s.assessmentName}」`,
};

/** 「這週要做的」一句話；沒有下一步就回 null。 */
export function thisWeekLine(nextStep) {
  const fn = nextStep && NEXT_STEP_TITLE[nextStep.kind];
  return fn ? fn(nextStep) : null;
}
