import { parseCsvText } from '../admin/batchFileParsing';
import { GROUP_BY, GROUP_NAME, groupWordOf } from './surveyKinds';

export const STATUS = { draft: '草稿', pending: '等管理員核准', scheduled: '已發出，尚未開始', open: '填答中', closed: '已截止' };
export const ACTION_STATUS = { todo: '未開始', doing: '進行中', done: '已完成' };
export const OUTCOME = { better: '有改善', same: '差不多', worse: '變差' };
export const OUTCOME_REASON = { NO_RETEST: '尚無複測', VERSION: '題庫版本不同，不比較', HIDDEN: '人數不足，不比較', NO_PREVIOUS: '沒有可比較的上一場' };
export const HIDDEN = '人數不足，不顯示';
export { GROUP_BY, GROUP_NAME };
export const signed = (v) => (v == null ? '—' : v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1));
export const answerRate = (u) => (u.invited ? Math.min(100, Math.round((u.n / u.invited) * 100)) : 0);

/** 從 Excel 貼上（Tab 分隔）或 CSV：姓名、Email、部門、課別、層級。第一列是欄名就略過。 */
export function parseRosterText(text) {
  const rows = text.includes('\t') ? text.split(/\r\n|\n|\r/).map((l) => l.split('\t')) : parseCsvText(text);
  const used = rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
  if (used[0]?.[0] === '姓名') used.shift();
  return used.map(([name = '', email = '', dept = '', team = '', level = '']) => ({ name, email, dept, team, level }));
}

export const targetName = (bank, id) => { const a = bank.axes.find((x) => x.id === id); return a ? `${a.name}（整體）` : bank.items.find((x) => x.id === id)?.text ?? id; };

const safe = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
/** 經歷與來源：只有區間，沒有人數。 */
function experienceRows({ experience: e, bank }) {
  if (e.hidden) return [[`回覆不到 ${e.min} 人，不顯示`]];
  return [['項目', '曾經有過', '大約每月以上'], ['X1–X5 任一種', e.any ?? HIDDEN, e.monthly ?? HIDDEN],
    ...e.items.map((x) => [bank.experience.find((q) => q.id === x.id).text, ...(x.hidden ? [HIDDEN, ''] : [x.any, x.monthly])]),
    ...(e.sources ?? []).map((x) => [`來源：${x.label}`, x.share, ''])];
}
/** 彙總 Excel 的工作表。只用伺服器遮蔽過的報告，沒有任何單筆作答。 */
export function reportSheets(report) {
  const { bank } = report;
  const cells = (v) => (v.hidden ? [HIDDEN, ''] : [v.avg, v.positive]); // 健檢的「不適用」構面可能不顯示
  const groupRow = (u) => (u.visible ? [u.name, u.invited, u.n, answerRate(u), ...bank.axes.flatMap((a) => cells(u.axes[a.id]))] : [u.name, report.surveyType === 'psysafe' ? '' : u.invited, HIDDEN]); // 小團隊的人數已併進全公司，寫 0 會誤導
  const head = ['名稱', '受邀人數', '回覆人數', '回收率 %', ...bank.axes.flatMap((a) => [`${a.name}平均`, `${a.name}正向 %`])];
  const visible = report.units.filter((u) => u.visible);
  return [
    { sheet: groupWordOf(report), data: [head, ...report.units.map(groupRow)] },
    { sheet: '各題', data: [['面向', '題目', ...visible.flatMap((u) => [`${u.name}平均`, `${u.name}正向 %`])], ...bank.items.map((q, i) => [bank.axes.find((a) => a.id === q.axis).name, q.text, ...visible.flatMap((u) => cells(u.items[i]))])] },
    ...(report.experience ? [{ sheet: '經歷（全公司）', data: experienceRows(report) }] : []),
  ].map((s) => ({ ...s, data: s.data.map((r) => r.map(safe)) }));
}
export async function downloadReport(report, name) {
  const { default: writeExcelFile } = await import('write-excel-file/universal');
  const blob = await writeExcelFile(reportSheets(report).map((s) => ({ sheet: s.sheet, data: s.data.map((r) => r.map((value) => ({ value }))) }))).toBlob();
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: `${name}.xlsx` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
