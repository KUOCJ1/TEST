import * as aiCompetency from './ai-competency.js';
import * as disc from './disc.js';
import * as archetype from './archetype.js';
import * as leadershipCompass from './leadership-compass.js';
import * as successionIntent from './succession-intent.js';
import * as wpvLeader from './wpv-leader.js';
import * as aiIndividual from './ai-individual.js';
import * as aiCoursePost from './ai-course-post.js';
import { RETIRED_ASSESSMENTS } from './retired.js';

// 提供中的題庫。已下架的不在這裡，所以題庫編輯、批次上傳、開班選單都不會列出。
export const REGISTRY = {
  [aiCompetency.ID]: aiCompetency,
  [disc.ID]: disc,
  [archetype.ID]: archetype,
  [leadershipCompass.ID]: leadershipCompass,
  [successionIntent.ID]: successionIntent,
  [wpvLeader.ID]: wpvLeader,
  [aiIndividual.ID]: aiIndividual,
  [aiCoursePost.ID]: aiCoursePost,
};

/** 題庫設定；已下架的題庫只回名稱、簡稱與 RETIRED 標記（沒有題目與構面）。 */
export function getAssessment(id) {
  return REGISTRY[id] ?? RETIRED_ASSESSMENTS[id] ?? null;
}

/** 介面上不列出、不顯示名稱的題庫（retired.js 的 HIDDEN）。 */
export const isHiddenAssessment = (id) => Boolean(getAssessment(id)?.HIDDEN);

/** 畫面上顯示的題庫名稱：隱藏的題庫只寫「已下架題庫」；沒有設定檔的退回 fallback 或 id。 */
export const displayNameOf = (id, fallback = null) => (isHiddenAssessment(id) ? '已下架題庫' : getAssessment(id)?.NAME ?? fallback ?? id);
