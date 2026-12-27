// 「客戶端」看班級彙總的門檻（WO-05、WO-07 的新規則，集中在這裡）。
// 客戶端＝主管角色、客戶版報告、AI 營運員的彙總。這幾份評量完成 5 人以上才給彙總，任何情況都不給個人分數與個人作答；
// 主管角色另由 lib/managerSummary.js 的白名單擋住（這幾份不在名單上）。
// 前端同一份規則：src/survey/utils/clientThreshold.js（測試會檢查兩邊一致）。
import { MIN_GROUP } from './privacyThreshold.js';

export const CLIENT_MIN = { 'wpv-leader': 5, 'ai-individual': 5 };
export const clientMinOf = (assessmentId) => Math.max(MIN_GROUP, CLIENT_MIN[assessmentId] ?? 0);
export const clientVisible = (assessmentId, completed) => completed >= clientMinOf(assessmentId);
