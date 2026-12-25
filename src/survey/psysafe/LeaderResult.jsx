import RadarChart from '../components/RadarChart';
import RatingTag from './RatingTag';
import { LEADER_ACTIONS, gapText, growText, ratingText, topGaps, weakAxes } from './psysafeText';

const h3 = 'text-lg font-bold text-slate-900';
/** 團隊負責人的結果：團隊平均、自己的看法對照、落差、建議行為與教練提問。只用伺服器給的內容。 */
export default function LeaderResult({ data: { axes, result, team, submitted } }) {
  if (result.hidden) return <section className="card" aria-label="團隊結果"><h3 className={h3}>這次看不到團隊結果</h3><p className="mt-2 text-sm leading-relaxed text-slate-700">團隊回覆不到 {result.min} 人，或是顯示後可以從其他數字推算出更小的一組，為了保護匿名都不顯示。請不要詢問誰填了、填了什麼。</p></section>;
  const of = (a) => result.axes[a.id];
  const gaps = submitted ? topGaps(axes, result) : []; const weak = weakAxes(axes, result); const focus = weak[0] ?? gaps[0];
  return (
    <div className="space-y-5">
      <section className="card" aria-label="團隊結果">
        <h3 className={h3}>「{team}」的整體指數</h3>
        <p className="mt-2 flex flex-wrap items-center gap-3"><strong className="text-3xl text-slate-900">{result.index.avg.toFixed(1)}</strong><RatingTag rating={result.index.rating} /></p>
        <p className="mt-2 text-sm text-slate-600">1 到 5 分，是六個構面平均的平均；反向題已換算。{ratingText(result.settings)}</p>
        <div className="mt-4"><RadarChart friendly dimensions={axes.map((a) => ({ id: a.id, name: a.name, subtitle: a.name, percent: of(a).avg * 20, color: '#153f36' }))} compare={submitted ? axes.map((a) => ({ id: a.id, percent: of(a).mine * 20 })) : null} compareLabel="您的看法" format={(p) => (p / 20).toFixed(1)} /></div>
        <ul className="mt-4 divide-y divide-slate-200 border-t border-slate-200 text-sm">{axes.map((a) => (
          <li key={a.id} className="flex items-start justify-between gap-4 py-3"><span className="text-slate-800"><strong>{a.name}</strong><span className="block text-slate-600">{a.description}</span>{submitted && <span className="mt-1 block text-slate-800">您的看法 {of(a).mine.toFixed(1)}，{gapText(of(a).gap)}{of(a).flagged && '（看法落差）'}</span>}</span>
            <span className="shrink-0 space-y-1 text-right"><strong className="block text-lg text-slate-900">{of(a).avg.toFixed(1)}</strong><RatingTag rating={of(a).rating} /><span className="block text-slate-600">正向 {of(a).positive}%</span></span></li>))}</ul>
        <p className="mt-2 text-sm text-slate-600">正向是回答 4 或 5 分的比例。</p>
      </section>
      <section className="card" aria-label="看法落差">
        <h3 className={h3}>您和團隊看法差最多的地方</h3>
        {!submitted ? <p className="mt-2 text-sm text-slate-700">您沒有填主管版，所以沒有對照。</p> : !gaps.length ? <p className="mt-2 text-sm text-slate-700">六個構面的看法都和團隊一致。</p>
          : <ul className="mt-2 space-y-2 text-sm leading-relaxed text-slate-800">{gaps.map((a) => <li key={a.id}><strong>{a.name}</strong>：您給 {of(a).mine.toFixed(1)}，團隊是 {of(a).avg.toFixed(1)}。{of(a).gap > 0 ? '您看到的比團隊感受到的好，可以先問問自己：哪些話最近沒有人對您說？' : '團隊的感受比您想的好，可以想想哪些做法值得繼續。'}</li>)}</ul>}
        {submitted && <p className="mt-2 text-sm text-slate-600">差 {result.settings.gapFlag.toFixed(1)} 分以上會標「看法落差」。落差不代表誰對誰錯，是一個對話的起點。</p>}
      </section>
      <section className="card" aria-label="建議行為">
        <h3 className={h3}>您可以先做的事</h3>
        {weak.length ? weak.map((a) => <div key={a.id} className="mt-3"><h4 className="text-sm font-bold text-slate-800">{a.name}（{of(a).avg.toFixed(1)}）</h4><ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700">{LEADER_ACTIONS[a.id].map((t) => <li key={t}>{t}</li>)}</ul></div>) : <p className="mt-2 text-sm text-slate-700">六個構面都是穩固。請維持現在的做法，下次複測再看變化。</p>}
      </section>
      {focus && <section className="card" aria-label="教練提問"><h3 className={h3}>給自己的教練提問</h3><p className="mt-2 text-sm leading-relaxed text-slate-800">{growText(focus.name)}</p></section>}
      <p className="text-sm text-slate-600">結果是匿名填答的合計。請不要從分數推測或追問是誰填的，那會讓下一次沒有人願意說。</p>
    </div>);
}
