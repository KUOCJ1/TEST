import RatingTag from '../psysafe/RatingTag';
import { RATING, ratingText } from '../psysafe/psysafeText';
import { HIDDEN, signed } from './engagementText';

const th = 'whitespace-nowrap px-2 py-2 text-left font-semibold';
/** 教練報告：整體指數、各團隊熱度表。 */
export function PsysafeOverview({ report, onPrint }) {
  const { bank, total, units, settings, compare } = report;
  const delta = Object.fromEntries((compare?.units ?? []).map((u) => [u.id, u]));
  const row = (u) => <tr key={u.id} className="border-b border-slate-200"><th scope="row" className="min-w-[5rem] px-2 py-2 text-left font-medium" style={{ overflowWrap: 'anywhere' }}>{u.id === 'root' ? `${u.name}（全公司）` : u.name}{u.code && <span className="block text-xs font-normal text-slate-600">{u.code}</span>}</th>
    {u.visible ? [['index', u.index], ...bank.axes.map((a) => [a.id, u.axes[a.id]])].map(([id, v]) => { const d = id === 'index' ? delta[u.id]?.index : delta[u.id]?.axes[id]; return <td key={id} className="px-2 py-2 text-center" style={{ background: RATING[v.rating].bg, color: RATING[v.rating].fg }}><strong>{v.avg.toFixed(1)}</strong>{d !== undefined && <span className="block whitespace-nowrap text-xs">{signed(d)}</span>}</td>; }) : <td colSpan={bank.axes.length + 1} className="px-2 py-2 text-slate-600">{HIDDEN}</td>}</tr>;
  return (
    <section aria-label="各團隊熱度表" className="card">
      <h3 className="text-lg font-bold text-slate-900">整體指數與各團隊</h3>
      <p className="mt-2 flex flex-wrap items-center gap-3"><strong className="text-3xl text-slate-900">{total.index.avg.toFixed(1)}</strong><RatingTag rating={total.index.rating} /></p>
      <p className="mt-1 text-sm text-slate-600">{ratingText(settings)}{delta.root && '格子裡的第二個數字是和上一場的差。'}</p>
      <div className="relative mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label="熱度表表格"><table className="w-full text-sm text-slate-800"><thead><tr className="border-b border-slate-300"><th className={th}>團隊</th><th className={th}>整體指數</th>{bank.axes.map((a) => <th key={a.id} className={th}>{a.name}</th>)}</tr></thead><tbody>{units.map(row)}</tbody></table></div>
      <p className="mt-2 text-sm text-slate-600">不到 5 人的團隊不顯示，也不併入別的團隊，只計入全公司。</p>
      <button type="button" className="btn-secondary mt-4" onClick={onPrint}>開啟客戶版報告</button>
    </section>);
}

/** 主管落差：差最多的排前面。 */
export function LeaderGapSection({ report: { bank, leaders, settings } }) {
  if (!leaders.length) return null;
  const name = (id) => bank.axes.find((a) => a.id === id).name;
  return (
    <section aria-label="主管看法落差" className="card">
      <h3 className="text-lg font-bold text-slate-900">主管看法落差</h3>
      <p className="mt-1 text-sm text-slate-600">主管自評減團隊平均，正數代表主管看得比團隊樂觀。差 {settings.gapFlag.toFixed(1)} 以上標「看法落差」。只在教練版顯示，不放進客戶版。</p>
      <ol className="mt-3 divide-y divide-slate-200 text-sm">{leaders.map((l) => (
        <li key={l.team} className="py-3"><strong className="text-slate-900">{l.team}</strong>{l.hidden ? <span className="ml-2 text-slate-600">{HIDDEN}</span> : !l.answered ? <span className="ml-2 text-slate-600">主管沒有填寫</span> : <>
          <span className="ml-2 text-slate-800">最大差距 {l.maxGap.toFixed(1)}</span>
          <span className="block text-slate-700">{bank.axes.map((a) => `${a.name} ${signed(l.gaps[a.id])}`).join('、')}</span>
          {l.flagged.length > 0 && <span className="block font-semibold text-slate-900">看法落差：{l.flagged.map(name).join('、')}</span>}</>}</li>))}</ol>
    </section>);
}
