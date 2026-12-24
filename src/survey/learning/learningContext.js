import { createContext, useContext } from 'react';

// 「這筆結果適用哪些學習發展方式」——由外層決定，底下的結果頁、建議、按鈕一律讀這裡，不各自判斷。
// 值：{ options: { reading, practice, goals, materials }, materials: [...], submissionId }；null＝還在載入（先不顯示，也不查第二大腦）。
// 沒有外層（單獨渲染、管理後台）＝預設，和 server/src/lib/learningOptions.js 的 DEFAULT_LEARNING 一致。
export const DEFAULT_LEARNING = { reading: true, practice: true, goals: true, materials: false };
export const LEARNING_DEFAULT_VALUE = { options: DEFAULT_LEARNING, materials: [], submissionId: null };
export const LearningContext = createContext(LEARNING_DEFAULT_VALUE);
export const useLearning = () => useContext(LearningContext);

/** 教練端：直接用班級的設定（教練看到的和學員看到的一致）。 */
export function learningFromGroup(group) {
  const options = { ...DEFAULT_LEARNING, ...(group?.learningOptions ?? {}) };
  return { options, materials: options.materials ? group?.materials ?? [] : [], submissionId: null };
}
