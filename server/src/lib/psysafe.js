// 團隊心理安全感盤點（surveyType 'psysafe'）的計分與判讀。純邏輯，不讀資料庫；切點由呼叫端從設定帶入（docs/PSYSAFE_SURVEY.md）。

/** 切點全部是參考值，累積足夠場次後再校準。管理員可以在後台調整。 */
export const DEFAULT_PSYSAFE_SETTINGS = { provisional: true, midFrom: 3, highFrom: 3.8, gapFlag: 0.5 };
export function validatePsysafeSettings(v) {
  const num = (k, lo, hi) => typeof v?.[k] === 'number' && Number.isFinite(v[k]) && v[k] >= lo && v[k] <= hi;
  const errors = [];
  if (!num('midFrom', 1, 5) || !num('highFrom', 1, 5) || v.midFrom >= v.highFrom) errors.push('切點要在 1 到 5 之間，而且「部分建立」要小於「穩固」。');
  if (!num('gapFlag', 0.1, 4)) errors.push('看法落差要在 0.1 到 4 之間。');
  if (errors.length) return { ok: false, errors };
  const { midFrom, highFrom, gapFlag } = v;
  return { ok: true, settings: { provisional: v.provisional !== false, midFrom, highFrom, gapFlag } };
}
/** 待建立 low、部分建立 mid、穩固 high。 */
export const ratingOf = (avg, c) => (avg < c.midFrom ? 'low' : avg >= c.highFrom ? 'high' : 'mid');

const round1 = (v) => Math.round((v + Number.EPSILON) * 10) / 10;
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** 負責人自己的作答 → 各構面平均（反向題換算）。沒作答回 null。 */
export const leaderAxes = (bank, answers) => (answers ? Object.fromEntries(bank.axes.map((a) => [a.id, round1(mean(bank.items.filter((q) => q.axis === a.id).map((q) => (q.reverse ? 6 - answers[q.id] : answers[q.id]))))])) : null);

/** 看得到的一組（已經過遮蔽）加上判讀與整體指數。整體指數＝六構面平均的平均。 */
export function rateUnit(unit, cfg) {
  if (!unit.visible) return unit;
  const avg = round1(mean(Object.values(unit.axes).map((a) => a.avg)));
  return { ...unit, axes: Object.fromEntries(Object.entries(unit.axes).map(([id, a]) => [id, { ...a, rating: ratingOf(a.avg, cfg) }])), index: { avg, rating: ratingOf(avg, cfg) } };
}

/** 主管自評減團隊平均；正數代表主管看得比團隊樂觀。 */
export const gapsOf = (unit, mine) => Object.fromEntries(Object.entries(unit.axes).map(([id, a]) => [id, round1(mine[id] - a.avg)]));
const size = (gaps) => Object.values(gaps).map(Math.abs);

/** 教練看的主管落差：落差大的排前面；團隊看不到（人數不足）就只說看不到，不給主管分數，避免變成單獨評價主管。 */
export function leaderGaps(bank, units, leaders, cfg) {
  const rows = leaders.map((l) => {
    const unit = units.find((u) => u.id === l.team);
    if (!unit?.visible) return { team: l.team, answered: Boolean(l.answers), hidden: true };
    if (!l.answers) return { team: l.team, answered: false };
    const mine = leaderAxes(bank, l.answers); const gaps = gapsOf(unit, mine);
    return { team: l.team, answered: true, mine, gaps, maxGap: Math.max(...size(gaps)), flagged: bank.axes.map((a) => a.id).filter((id) => Math.abs(gaps[id]) >= cfg.gapFlag) };
  });
  const rank = (r) => (r.gaps ? [r.maxGap, mean(size(r.gaps))] : [-1, 0]);
  return rows.sort((a, b) => rank(b)[0] - rank(a)[0] || rank(b)[1] - rank(a)[1] || a.team.localeCompare(b.team, 'zh-Hant'));
}

/** 客戶版用的團隊代號。複測沿用上一場的代號，新團隊往後編。 */
export function teamCodes(teams, previous = {}) {
  const codes = Object.fromEntries(teams.filter((t) => previous[t]).map((t) => [t, previous[t]]));
  let next = Math.max(0, ...Object.values(previous).map((c) => Number(c.replace(/\D/g, ''))));
  for (const t of teams.filter((x) => !previous[x]).sort((a, b) => a.localeCompare(b, 'zh-Hant'))) { next += 1; codes[t] = `團隊 ${next}`; }
  return codes;
}

/** 成員送出頁的靜態建議：對所有人都一樣，不依作答產生。 */
export const MEMBER_TIPS = [
  '下次開會先問一個問題，再說自己的看法。問題比意見容易開口，也會讓別人接得下去。',
  '有人說出失誤或說「我不會」時，先回一句「謝謝你講出來」，再一起看怎麼處理。',
  '有疑慮就在決定之前說，並帶一個具體例子：發生什麼事、可能影響什麼、你建議先確認哪一點。',
];
export const LEADER_NOTE = '如果公司指定了團隊負責人，負責人在截止後、你的團隊有 5 人以上回覆時，才看得到團隊各構面的平均；看不到回覆人數、文字題，也看不到任何一份答案。';
export const LEADER_PREFIX = '我認為我的團隊成員會同意：';
