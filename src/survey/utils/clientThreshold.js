// 「客戶端」看班級彙總的門檻（客戶版報告、課堂投影）。與 server/src/lib/clientThreshold.js 同一份規則，測試會檢查一致。
// 這幾份評量完成 5 人以上才給彙總，不給個人分數與個人作答；教練版（本班教練、管理員）照現行規則。
import { MIN_GROUP } from './privacyThreshold.js';

export const CLIENT_MIN = { 'wpv-leader': 5, 'ai-individual': 5 };

/** 總分只給本人與教練的評量：客戶端連平均總分、達成率、落點人數都不給。 */
export const TOTAL_PRIVATE = ['wpv-leader'];
export const clientMinOf = (assessmentId) => Math.max(MIN_GROUP, CLIENT_MIN[assessmentId] ?? 0);
export const belowMinNote = (min) => `完成人數少於 ${min} 位，為保護個人資料不顯示分數。`;
