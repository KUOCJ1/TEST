// 備課草稿 → 一份可以編輯、可以存成教練筆記的純文字。
export const PREP_NOTICE = 'AI 草稿，請依現場判斷';
export const PREP_TOPIC_MAX = 100;

export function prepToText(d, topic = '') {
  return [
    `【備課】${PREP_NOTICE}${topic.trim() ? `\n主題：${topic.trim()}` : ''}`,
    `一、發展重點\n${d.focus.map((f) => `・${f.dimension}：${f.advice}`).join('\n')}`,
    `二、15 分鐘對話流程（GROW）\n${d.grow.map((g) => `・${g.step} ${g.name}（${g.minutes} 分）：${g.guide}`).join('\n')}`,
    `三、建議問句\n${d.questions.map((q) => `・${q}`).join('\n')}`,
    `四、要避免的說法\n${d.avoid.map((q) => `・${q}`).join('\n')}`,
  ].join('\n\n');
}
