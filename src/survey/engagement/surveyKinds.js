// 匿名組織調查各種類在畫面上的文字（docs/ORG_SURVEY.md）。規則都在伺服器，這裡只有文字。
export const GROUP_BY = { unit: '分單位', level: '分層級' };
export const GROUP_NAME = { unit: '單位', level: '層級' };
export const SURVEY_KINDS = {
  engagement: {
    label: '敬業度調查', intro: '員工匿名填答，依單位或層級看合計。少於 5 人一律不顯示。', excel: '敬業度調查彙總',
    answer: { title: '匿名工作意見調查', how: '依你最近三個月的感受作答。' },
  },
  wpv: {
    label: '職場不法侵害風險健檢', intro: '員工匿名填答，看職場互動與預防準備的整體狀況。受邀要滿 10 人；少於 5 人的單位不顯示；經歷題只看全公司。', excel: '職場健檢彙總',
    answer: { title: '匿名職場互動問卷', how: '依你在目前單位看到的實際情況作答。' },
  },
  psysafe: {
    label: '團隊心理安全感盤點', intro: '成員匿名填答，依團隊看合計；每個團隊可以設一位負責人填主管版，對照看法落差。少於 5 人的團隊只計入全公司。', excel: '心理安全感盤點彙總',
    teamOnly: true,
    answer: { title: '匿名團隊互動問卷', how: '依你在目前團隊看到的實際情況作答。', tipsTitle: '你也可以這樣做' },
  },
};
/** 這一場怎麼分、分組叫什麼：只分團隊的種類一律叫「團隊」。 */
export const groupLabelOf = (s) => (kindOf(s.surveyType).teamOnly ? '分團隊' : GROUP_BY[s.groupBy]);
export const groupWordOf = (r) => (kindOf(r.surveyType).teamOnly ? '團隊' : GROUP_NAME[r.groupBy]);
export const kindOf = (type) => SURVEY_KINDS[type] ?? SURVEY_KINDS.engagement;
export const answerTextOf = (type) => kindOf(type).answer;
/** 目前開放的種類（依功能開關）。 */
export const enabledKinds = (features) => Object.keys(SURVEY_KINDS).filter((k) => features[k]);
