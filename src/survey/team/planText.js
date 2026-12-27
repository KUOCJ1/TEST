export const PLAN_STATUS = { none: '尚未送出', draft: '草稿', submitted: '等主管確認', returned: '主管退回，請修改', confirmed: '執行中', done: '已完成' };
/** 主管端用的說法（「您」；不提草稿）。 */
export const PLAN_STATUS_MANAGER = { none: '尚未送出', submitted: '等您確認', returned: '已退回，等成員修改', confirmed: '執行中', done: '已完成' };

/** 從既有發展目標帶入：只帶目標文字、構面與行動，不帶追蹤筆記、分數與是否完成。 */
export const itemFromGoal = (goal) => ({
  dimensionId: goal.dimensionId ?? '', dimensionName: goal.dimensionName ?? '', goal: goal.text ?? '', metric: '', support: '', dueDate: '',
  actions: (goal.actions ?? []).slice(0, 5).map((a) => ({ text: a.text })),
});
export const MAX_PLAN_ITEMS = 3;
export const blankItem = () => ({ dimensionId: '', dimensionName: '', goal: '', metric: '', support: '', dueDate: '', actions: [{ text: '' }] });

/** 評語和追蹤紀錄存在同一份 notes：有 itemId 的是寫給單一目標的評語。 */
export const generalNotes = (notes) => (notes ?? []).filter((n) => !n.itemId);
export const removedGoalNotes = (content, notes) => { const ids = new Set((content?.items ?? []).map((i) => i.id)); return (notes ?? []).filter((n) => n.itemId && !ids.has(n.itemId)); };
