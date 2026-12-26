/** 不計分的題目（config.BACKGROUND）裡還沒填的題號。 */
export const missingBackground = (config, answers) => (config?.BACKGROUND ?? []).filter((q) => (q.type === 'multi' ? !(answers[q.id]?.length > 0) : !answers[q.id])).map((q) => q.id);
