// 匿名組織調查的種類（docs/ORG_SURVEY.md）。匿名機制共用 lib/engagement.js，這裡只放「每一種不一樣的地方」：
// 題庫、功能開關、受邀人數下限、開放題規則、信件文字。場次沒有 surveyType（舊資料）一律是敬業度。
import { currentBank as engagementBank } from './engagementBank.js';
import { currentBank as wpvBank } from './wpvBank.js';
import { currentBank as psysafeBank } from './psysafeBank.js';
import { featureOn } from './features.js';
import { MIN_OPEN_INVITED, MIN_WPV_INVITED } from './wpv.js';
import { LEADER_NOTE, MEMBER_TIPS } from './psysafe.js';

export const MIN_ENGAGEMENT = 5;
export const SURVEY_TYPES = {
  engagement: {
    label: '敬業度調查', feature: 'engagement', bank: engagementBank, minInvited: MIN_ENGAGEMENT, commentMax: 500,
    mail: { subject: '匿名工作意見調查', body: '匿名的工作意見調查', minutes: 5 },
  },
  wpv: {
    label: '職場不法侵害風險健檢', feature: 'wpv', bank: wpvBank, minInvited: MIN_WPV_INVITED, commentMax: 100,
    openOptional: true, minOpenInvited: MIN_OPEN_INVITED, needsContact: true, experience: true,
    // 主旨會出現在信箱列表與通知上，不寫「霸凌」「不法侵害」。
    mail: { subject: '匿名職場互動問卷', body: '匿名的職場互動問卷', minutes: 7 },
  },
  psysafe: {
    label: '團隊心理安全感盤點', feature: 'psysafe', bank: psysafeBank, minInvited: MIN_ENGAGEMENT, commentMax: 100,
    // 只分團隊（名單的部門欄當作團隊），每隊可以設一位負責人（lib/psysafeLeaders.js）。
    teamOnly: true, leaders: true, tips: MEMBER_TIPS, leaderNote: LEADER_NOTE,
    mail: { subject: '匿名團隊互動問卷', body: '匿名的團隊互動問卷', minutes: 5 },
  },
};
export const isSurveyType = (t) => typeof t === 'string' && Object.hasOwn(SURVEY_TYPES, t);
export const surveyTypeOf = (s) => (isSurveyType(s?.surveyType) ? s.surveyType : 'engagement');
export const specOf = (s) => SURVEY_TYPES[surveyTypeOf(s)];
/** 這一場實際會問的開放題：可選的種類要場次開啟才問。 */
export const openQuestionsOf = (s) => (specOf(s).openOptional && !s.openEnabled ? [] : s.bank.open);
/** 這一場所屬的種類目前有沒有開放；清單、待辦與專案都只列有開的種類。 */
export const surveyOn = (s) => featureOn(specOf(s).feature);
