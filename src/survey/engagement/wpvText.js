// 健檢畫面共用的文字與判斷（docs/WPV_SURVEY.md）。
export const LIGHT = { red: { name: '紅燈', bg: '#8a5200', fg: '#ffffff' }, yellow: { name: '黃燈', bg: '#f5e2b0', fg: '#4a3a12' }, green: { name: '綠燈', bg: '#276b42', fg: '#ffffff' } };
export const cutText = (c) => `燈號切點：低於 ${c.redBelow.toFixed(1)} 紅燈、${c.greenFrom.toFixed(1)} 以上綠燈，中間黃燈${c.provisional ? '（暫定，累積足夠場次後再校準）' : ''}。`;
export const PREVENTION_NOTE = '依這次受邀人數列出，法定級距以公司實際僱用人數為準。內容供準備時對照，不是法律意見。';

const OWN = ['X1', 'X2', 'X3', 'X4', 'X5']; // 自己的經歷；X6 是目睹，不觸發來源題
export const hasOwnExperience = (answers) => OWN.some((id) => answers[id] >= 1);
/** 還沒答的經歷題與來源題（來源題只有 X1–X5 有任一經歷才要答）。 */
export const missingExperience = (form, answers) => (form.experience ? [
  ...form.experience.filter((q) => answers[q.id] === undefined),
  ...(hasOwnExperience(answers) && !answers[form.source.id]?.length ? [form.source] : []),
] : []);
