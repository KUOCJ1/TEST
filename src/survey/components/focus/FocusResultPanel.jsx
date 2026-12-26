import { forwardRef } from 'react';
import { Copy, Check, RotateCcw } from 'lucide-react';
import RadarChart from '../RadarChart';
import CoachMaterials from '../CoachMaterials';
import LearningResources from '../LearningResources';
import DevelopmentActivities from '../DevelopmentActivities';
import { dimTextStyle } from '../../utils/color';
import { focusModel, signedDelta } from '../../utils/focusReport.js';
import { getAssessment } from '../../data/assessments/index.js';
import { guidePathFor } from '../../data/assessment-guides.js';
import { useClassAverage } from '../../hooks/useClassAverage.js';
import { FocusExtra } from './focusExtra.jsx';

/** 「以構面為主」的結果頁（REPORT = 'focus'）：等級與總分的呈現方式由題庫的 HEADLINE 決定。A4 版見 FocusReportPages.jsx，兩邊要一起改。 */
const FocusResultPanel = forwardRef(function FocusResultPanel({ result, previous = null, submissionId = null, benchmarkDims: benchmark = null, onRetake, onCopy, copied, readOnly = false }, ref) {
  const config = getAssessment(result.assessmentId); const benchmarkDims = useClassAverage(config.CLASS_AVERAGE ? submissionId : null, benchmark);
  const { rows, weakest, hasPrevious, hasBench } = focusModel(result, { previous, benchmarkDims });
  const byLevel = config.HEADLINE === 'level';
  return (
    <section ref={ref} aria-live="polite" className="mt-8 scroll-mt-20 overflow-clip rounded-md bg-paper-50 shadow-card ring-1 ring-paper-300">
      <div className="brand-block px-6 py-7 text-center" style={{ color: '#ffffff' }}>
        <p className="text-sm font-medium" style={{ color: '#cfe5d6' }}>{result.assessmentName}</p>
        {byLevel ? <><p className="mt-2 font-serif text-3xl font-bold">{result.level.badge}</p><p className="mt-1 text-sm" style={{ color: '#cfe5d6' }}>總分 {result.total}／{result.maxScore}{config.CUTS_PROVISIONAL && '．等級切點為暫定'}</p><p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed">{result.level.desc}</p></>
          : <><p className="mt-2 font-serif text-2xl font-bold">{rows.length} 個構面的落點</p><p className="mt-1 text-sm" style={{ color: '#cfe5d6' }}>總分 {result.total}／{result.maxScore}（參考用，只有您和教練看得到）</p></>}
      </div>
      <div className="space-y-6 px-5 py-6 sm:px-7">
        {config.PRIVACY_NOTE && <p className="rounded-xl bg-white p-4 text-sm leading-relaxed text-slate-700 ring-1 ring-paper-300">{config.PRIVACY_NOTE}</p>}
        <p className="text-sm text-slate-600">不確定怎麼讀？<a href={guidePathFor(result.assessmentId, config)} target="_blank" rel="noreferrer" className="tap font-semibold text-brass-600 underline">看這份評測怎麼讀</a>（新分頁開啟）</p>
        <div className="flex flex-col items-center"><RadarChart dimensions={rows} compare={benchmarkDims} compareLabel={config.CLASS_AVERAGE ? '班級平均' : '平均'} friendly /></div>
        <section aria-label="各構面">
          <h3 className="mb-2 text-base font-bold text-slate-700">各構面</h3>
          <ul className="space-y-3">{rows.map((d) => (
            <li key={d.id}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm"><span className="font-semibold dim-text" style={dimTextStyle(d.color)}>{d.name}</span>
                <span className="text-slate-700"><strong className="text-base">{d.average.toFixed(1)}</strong> <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{config.dimensionRating(d.average).label}</span>{d.delta !== null && <span className="ml-2 whitespace-nowrap text-xs">較上次 {signedDelta(d.delta)}</span>}{d.bench !== null && <span className="ml-2 whitespace-nowrap text-xs">平均 {d.bench.toFixed(1)}</span>}</span></div>
              <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={d.name} aria-valuemin={1} aria-valuemax={5} aria-valuenow={Number(d.average.toFixed(1))}><div className="h-full rounded-full" style={{ width: `${d.percent}%`, background: d.color }} /></div>
            </li>))}</ul>
          <p className="mt-2 text-xs text-slate-600">1 到 5 分，反向題已換算。{hasPrevious && '「較上次」和同版題庫的上一次作答比較。'}{hasBench && '完成 3 人以上才顯示平均。'}</p>
        </section>
        <section aria-label="最需要補的兩個構面">
          <h3 className="mb-2 text-base font-bold text-slate-700">最需要補的兩個構面</h3>
          <div className="grid gap-3 sm:grid-cols-2">{weakest.map((d) => <article key={d.id} className="rounded-xl bg-white p-4 ring-1 ring-paper-300"><h4 className="font-bold text-slate-800">{d.name}（{d.average.toFixed(1)}）</h4><ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">{d.actions.map((a) => <li key={a}>{a}</li>)}</ol></article>)}</div>
        </section>
        <FocusExtra config={config} submissionId={submissionId} readOnly={readOnly} />
        {!readOnly && <DevelopmentActivities result={result} readOnly={readOnly} />}
        <CoachMaterials assessmentId={result.assessmentId} dimensions={weakest} />
        <LearningResources assessmentId={result.assessmentId} dimensions={weakest} />
        {!readOnly && <div className="flex flex-col gap-3 sm:flex-row print:hidden">
          <button type="button" onClick={onCopy} className="btn-secondary flex-1">{copied ? <><Check className="h-4 w-4" /> 已複製</> : <><Copy className="h-4 w-4" /> 複製結果摘要</>}</button>
          <button type="button" onClick={onRetake} className="btn flex-1 bg-slate-700 text-white hover:bg-slate-800"><RotateCcw className="h-4 w-4" /> 重新評測</button>
        </div>}
      </div>
    </section>);
});
export default FocusResultPanel;
