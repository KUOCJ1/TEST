// 職場不法侵害風險健檢（surveyType 'wpv'）的計分與判讀。純邏輯，不讀資料庫；切點由呼叫端從設定帶入（docs/WPV_SURVEY.md）。
// 經歷題的規則：只有全公司一份累計；全場回覆滿 MIN_EXPERIENCE 人才顯示；比例只給 5% 一級的區間，不給人數。
export const MIN_WPV_INVITED = 10;
export const MIN_EXPERIENCE = 10;
export const MIN_OPEN_INVITED = 30;
const MIN_SOURCE = 5;
const EXPERIENCED = ['X1', 'X2', 'X3', 'X4', 'X5']; // 自己的經歷；X6 是目睹，分開列
const SEVERE = ['X1', 'X2', 'X3', 'X4'];

/** 切點全部是參考值，累積 150 份以上再校準。管理員可以在後台調整。 */
export const DEFAULT_WPV_SETTINGS = { provisional: true, redBelow: 3, greenFrom: 3.8, priorityRate: 0.1, watchRate: 0.2 };
export function validateWpvSettings(v) {
  const num = (k, lo, hi) => typeof v?.[k] === 'number' && Number.isFinite(v[k]) && v[k] >= lo && v[k] <= hi;
  const errors = [];
  if (!num('redBelow', 1, 5) || !num('greenFrom', 1, 5) || v.redBelow >= v.greenFrom) errors.push('燈號切點要在 1 到 5 之間，而且紅燈切點要小於綠燈切點。');
  if (!num('priorityRate', 0.05, 1) || !num('watchRate', 0.05, 1)) errors.push('比例門檻要在 5% 到 100% 之間。');
  if (errors.length) return { ok: false, errors };
  const { redBelow, greenFrom, priorityRate, watchRate } = v;
  return { ok: true, settings: { provisional: v.provisional !== false, redBelow, greenFrom, priorityRate, watchRate } };
}

export const lightOf = (avg, c) => (avg < c.redBelow ? 'red' : avg >= c.greenFrom ? 'green' : 'yellow');
/** 比例 → 5% 一級的區間文字。 */
export function band5(rate) {
  if (rate >= 1) return '100%';
  const lo = Math.floor(rate * 20 + 1e-9) * 5;
  return `${lo}%–${lo + 4}%`;
}

const OVERALL = {
  priority: { id: 'priority', label: '需優先處理' },
  watch: { id: 'watch', label: '需要留意' },
  stable: { id: 'stable', label: '大致穩定' },
};
/** 整體判讀。比例是 null 代表沒有顯示（人數不足），就不拿來判讀。 */
export function overallOf({ lights, anyRate, severeRate }, c) {
  if (lights.includes('red') || (severeRate != null && severeRate >= c.priorityRate)) return OVERALL.priority;
  if (lights.includes('yellow') || (anyRate != null && anyRate >= c.watchRate)) return OVERALL.watch;
  return OVERALL.stable;
}

// ── 作答檢查與累計 ──
/** 檢查經歷題與來源題。回傳缺漏題數，或可以累計的次數。 */
export function readExperience(bank, answers) {
  const has = (id) => Object.hasOwn(answers, id);
  const missing = bank.experience.filter((q) => !has(q.id) || !(answers[q.id] === 'skip' || [0, 1, 2, 3, 4].includes(answers[q.id])));
  if (missing.length) return { missing: missing.length };
  const max = (ids) => ids.map((id) => answers[id]).filter((v) => v !== 'skip').reduce((a, b) => Math.max(a, b), -1);
  const own = max(EXPERIENCED);
  const severe = max(SEVERE);
  const flag = (top, from) => (top < 0 ? [0, 0] : top >= from ? [1, 0] : [0, 1]);
  const counts = {
    ...Object.fromEntries(bank.experience.map((q) => [q.id, [0, 1, 2, 3, 4, 'skip'].map((v) => Number(answers[q.id] === v))])),
    anyOnce: flag(own, 1), anyMonthly: flag(own, 2), severeMonthly: flag(severe, 2),
  };
  if (own < 1) return { counts }; // 沒有經歷就沒有來源題，送了也不存
  const ids = bank.source.options.map((o) => o.id);
  const picked = has(bank.source.id) && Array.isArray(answers[bank.source.id]) ? [...new Set(answers[bank.source.id])] : [];
  if (!picked.length || picked.some((x) => !ids.includes(x)) || (picked.includes('skip') && picked.length > 1)) return { missing: 1 };
  return { counts: { ...counts, [bank.source.id]: ids.map((id) => Number(picked.includes(id))), sourceAnswered: [Number(!picked.includes('skip'))] } };
}

const sum = (a) => (a ?? []).reduce((x, y) => x + y, 0);
const answeredOf = (counts, id) => sum((counts[id] ?? []).slice(0, 5));
/** 截止收斂：看不到的次數不留。回覆不到 10 人整份刪除（回傳 null）。 */
export function pruneExperience(bank, row) {
  if (!row || row.n < MIN_EXPERIENCE) return null;
  const counts = { ...row.counts };
  for (const q of bank.experience) if (answeredOf(counts, q.id) < MIN_EXPERIENCE) delete counts[q.id];
  for (const k of ['anyOnce', 'anyMonthly', 'severeMonthly']) if (sum(counts[k]) < MIN_EXPERIENCE) delete counts[k];
  if (sum(counts.sourceAnswered) < MIN_SOURCE) { delete counts[bank.source.id]; delete counts.sourceAnswered; }
  return { ...row, counts };
}
/** 對外的經歷摘要（只有區間）＋整體判讀用的精確比例（不外傳）。 */
export function experienceReport(bank, raw) {
  const row = pruneExperience(bank, raw);
  if (!row) return { view: { hidden: true, min: MIN_EXPERIENCE }, anyRate: null, severeRate: null };
  const { counts, n } = row;
  const rate = (k) => (counts[k] ? counts[k][0] / sum(counts[k]) : null);
  const band = (v) => (v == null ? null : band5(v));
  const from = (id, lo) => sum(counts[id].slice(lo, 5)) / answeredOf(counts, id);
  return {
    anyRate: rate('anyOnce'), severeRate: rate('severeMonthly'),
    view: {
      any: band(rate('anyOnce')), monthly: band(rate('anyMonthly')),
      items: bank.experience.map((q) => (counts[q.id] ? { id: q.id, any: band5(from(q.id, 1)), monthly: band5(from(q.id, 2)) } : { id: q.id, hidden: true })),
      // 來源用全體填答者當分母：有經歷的人可能很少，用他們當分母等於報出人數。
      sources: counts.sourceAnswered ? bank.source.options.map((o, i) => ({ id: o.id, label: o.label, share: band5(counts[bank.source.id][i] / n) })).filter((o) => o.id !== 'skip') : null,
    },
  };
}

// ── 報告與填答頁的固定文字 ──
const PREVENTION = [
  { min: 10, title: '10 人以上', items: ['設置申訴管道，並讓每位同仁知道在哪裡、找誰。'] },
  { min: 30, title: '30 人以上', items: ['訂定並公告防治規範。', '指定專責單位或人員受理。', '辦理全員與主管的防治訓練。'] },
  { min: 100, title: '100 人以上', items: ['成立申訴調查小組，並先找好外部委員。'] },
];
/** 依受邀人數列出公司該有的預防措施（受邀人數不等於法定僱用人數，畫面上要註明）。 */
export const preventionList = (invited) => PREVENTION.filter((p) => invited >= p.min);

export const noticeOf = (contact) => `這份問卷不是申訴管道，填答不會啟動調查。需要協助請使用公司申訴管道：${contact}；勞動部 1955 勞工諮詢申訴專線；衛福部 1925 安心專線。`;
export const SELF_CARE_TIPS = [
  '記下時間、地點與經過，越具體越好。',
  '找一位你信任的人說，不要自己一個人扛。',
  '需要處理時，使用公司的正式管道，或撥打這一頁的專線。',
];
