import { forwardRef } from 'react';
import { Lightbulb, Target, Copy, Check, RotateCcw } from 'lucide-react';
import RadarChart from './RadarChart';
import NarrativeReport from './NarrativeReport';
import FirstActionCard from './FirstActionCard';
import OneMinuteSummary from './OneMinuteSummary';
import PracticePanel from './PracticePanel';
import LearningResources from './LearningResources';
import CoachMaterials from './CoachMaterials';
import { getAssessment } from '../data/assessments/index.js';
import { buildSuggestions } from '../utils/suggestions';
import { GUIDES, guidePathFor } from '../data/assessment-guides.js';
import InfoTip from './InfoTip';
import { dimTextStyle } from '../utils/color';
import LevelBadge from './LevelBadge';
import { stageOf, STAGE_NAMES, STAGE_HEADLINES } from '../utils/levelBadge';
import CompassResultPanel from './compass/CompassResultPanel.jsx';
import SuccessionResultPanel from './succession/SuccessionResultPanel.jsx';
import FocusResultPanel from './focus/FocusResultPanel.jsx';
import Collapsible from './Collapsible';
import StyleComparePanel from '../compare/StyleComparePanel';
import DevelopmentActivities from './DevelopmentActivities';
import AddToPlanButton from '../team/AddToPlanButton';

const ResultPanel = forwardRef(function ResultPanel(
  { result, onRetake, onCopy, copied, percentile = null, benchmarkDims = null, readOnly = false, focusDimensionIds = [], previous = null, submissionId = null },
  ref,
) {
  const config = getAssessment(result.assessmentId);
  // 題庫宣告專屬報告（領導力羅盤）時，改用專屬元件；其他題庫的畫面完全不變。
  if (config?.REPORT === 'compass') {
    return <CompassResultPanel ref={ref} result={result} onRetake={onRetake} onCopy={onCopy} copied={copied} readOnly={readOnly} />;
  }
  if (config?.REPORT === 'succession') {
    return <SuccessionResultPanel ref={ref} result={result} onRetake={onRetake} onCopy={onCopy} copied={copied} readOnly={readOnly} />;
  }
  if (config?.REPORT === 'focus') {
    return <FocusResultPanel ref={ref} result={result} previous={previous} submissionId={submissionId} benchmarkDims={benchmarkDims} onRetake={onRetake} onCopy={onCopy} copied={copied} readOnly={readOnly} />;
  }
  const { total, maxScore, percent, level, dimensions, strongest, weakest, assessmentName } = result;
  const dimCount = dimensions.length;
  const stage = stageOf(level, config);
  const profileMode = !!config?.PROFILE_MODE;
  // PROFILE_MODE 的「次要風格」要的是分數第二高的構面，不是 result.weakest（最低分
  // 的構面）——那是完全不同的東西，跟 getProfileLevel() 判斷風格組合用的邏輯一致。
  const bySorted = profileMode ? [...dimensions].sort((a, b) => b.average - a.average) : null;
  const primary = bySorted ? bySorted[0] : strongest;
  const secondary = bySorted ? bySorted[1] : weakest;
  const suggestions = buildSuggestions(result, config);
  // 延伸閱讀查詢的構面清單：PROFILE_MODE 用主／次要風格；一般題庫用分數最低的
  // 最多 3 個構面，不依賴 DIMENSION_ADVICE 是否存在（L9D 等沒有 DIMENSION_ADVICE
  // 的題庫不會顯示「客製化行動建議」框，但一樣值得推薦延伸閱讀）。
  const learningDimensions = profileMode
    ? [primary, secondary].filter(Boolean)
    : [...dimensions].sort((a, b) => a.average - b.average).slice(0, 3);
  // 最強／優先強化卡：副標是英文（如 L9D 的 Collaboration）時改用中文名稱，與雷達圖手機版一致。
  const cardLabel = (d) => (/^[\x20-\x7e]+$/.test(d?.subtitle ?? '') && d?.name ? d.name : d?.subtitle);
  const hasSubs = dimensions.some((d) => d.subs?.length > 0);
  const showNarrativeSection = !!(config?.COMMENTARY && hasSubs);

  // 報告往下捲好幾個螢幕，加一列可點的章節導覽，不必盲目滑動找內容。
  const sections = [
    { id: 'section-radar', label: '雷達圖與構面' },
    { id: 'section-suggestions', label: '強弱項與建議' },
    ...(showNarrativeSection ? [{ id: 'section-narrative', label: '敘事報告' }] : []),
  ];

  return (
    <section
      ref={ref}
      aria-live="polite"
      className="mt-8 scroll-mt-20 overflow-clip rounded-md ring-1 ring-paper-300 bg-paper-50 shadow-card"
    >
      {/* 結果主視覺（榕光）：榕綠底、暖陽金環形圖。用行內顏色而不是 bg-ink-700，
          深色模式不會被全域反轉規則改成淺色——這是品牌色塊，兩種模式都維持深綠。 */}
      <div className="brand-block relative overflow-hidden px-6 pb-7 pt-7 text-center" style={{ color: '#ffffff' }}>
        <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full border-2" style={{ borderColor: 'rgba(242,181,68,.45)', boxShadow: '0 0 0 22px rgba(242,181,68,.10), 0 0 0 48px rgba(242,181,68,.06)' }} />
        <p className="relative text-sm font-medium" style={{ color: '#cfe5d6' }}>
          {assessmentName ?? '評測'} · {profileMode ? '您的風格輪廓' : '您的總得分'}
        </p>
        {/* PROFILE_MODE（如 DISC）構面之間沒有優劣，加總的總分／達成率／百分位排名
            都沒有意義，也暗示「分數越高越好」，這裡不顯示，只呈現風格徽章本身。 */}
        {!profileMode && (
          <div className="relative mx-auto mt-3 h-44 w-44">
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
              <circle cx="60" cy="60" r="50" fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="10" />
              <circle
                cx="60" cy="60" r="50" fill="none" stroke="#d4a24c" strokeWidth="10" strokeLinecap="round"
                strokeDasharray={`${(Math.max(0, Math.min(100, percent)) / 100) * 314} 314`}
                className="transition-[stroke-dasharray] duration-700 motion-reduce:transition-none"
              />
              <circle cx="60" cy="60" r="38" fill="none" stroke="rgba(255,255,255,.22)" strokeWidth="1.5" strokeDasharray="3 5" />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <p className="font-serif text-5xl font-bold leading-none tracking-tight">{total}</p>
              <p className="mt-1 text-sm font-semibold" style={{ color: '#cfe5d6' }}>/ {maxScore}</p>
            </div>
          </div>
        )}
        <div className={`relative ${profileMode ? 'mt-3' : 'mt-4'}`}>
          <LevelBadge level={level} config={config} size="lg" onDark />
          {level.badgeEn && <p className="mt-1.5 text-sm" style={{ color: '#cfe5d6' }}>{level.badgeEn}</p>}
        </div>
        {!profileMode && stage != null && (
          <p className="font-serif relative mt-3 text-xl font-semibold" style={{ textWrap: 'balance' }}>{STAGE_HEADLINES[stage]}</p>
        )}
        {!profileMode && (
          <p className="relative mt-2 text-sm" style={{ color: '#cfe5d6' }}>能力達成率 {percent}%</p>
        )}
        {!profileMode && percentile !== null && (
          <p className="relative mt-2 inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-semibold" style={{ background: 'rgba(255,255,255,.16)' }}>
            您的總分超越了 {percentile}% 的填答者
            <InfoTip text="百分位表示您的分數在所有填答者中的相對位置。70% 代表超越了 70% 的填答者。母體隨填答人數增加而更新。" className="text-white" />
          </p>
        )}
        {!profileMode && stage != null && (
          <div className="relative mx-auto mt-5 max-w-xs" aria-label={`成長階段：${STAGE_NAMES[stage]}`}>
            <div className="flex gap-1.5">
              {STAGE_NAMES.map((n, i) => (
                <i key={n} className="h-1.5 flex-1 rounded-full" style={{ background: i < stage ? '#cfe5d6' : i === stage ? '#ffd27a' : 'rgba(255,255,255,.2)' }} />
              ))}
            </div>
            <div className="mt-1.5 flex justify-between text-xs" style={{ color: '#cfe5d6' }}>
              {STAGE_NAMES.map((n, i) => <span key={n} className={i === stage ? 'font-bold' : ''} style={i === stage ? { color: '#ffd27a' } : undefined}>{n}</span>)}
            </div>
          </div>
        )}
      </div>


      {sections.length > 1 && (
        <nav
          aria-label="報告章節導覽"
          className="sticky top-[var(--app-header-h,49px)] z-10 flex gap-1 overflow-x-auto border-b border-paper-300 bg-paper-50/95 px-5 py-2 text-xs backdrop-blur sm:px-7 print:hidden"
        >
          {sections.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              className="tap shrink-0 whitespace-nowrap rounded-full border border-slate-200 bg-white px-3 py-1 font-semibold text-slate-600 transition-colors hover:border-brass-300 hover:text-ink-700"
            >
              {s.label}
            </a>
          ))}
        </nav>
      )}

      {/* 章節導覽放在主視覺正下方（會黏在頁首下）；一分鐘版與行動卡片接在後面。 */}
      <OneMinuteSummary result={result} config={config} nextHint={!readOnly && !profileMode} />
      {!readOnly && !profileMode && <FirstActionCard result={result} />}
      {!readOnly && !profileMode && <PracticePanel offerFrom={result} compact />}
      {/* DISC：和同事比較風格（推廣期，見 compare/StyleComparePanel.jsx）。 */}
      {!readOnly && result.assessmentId === 'disc' && <div className="px-5 sm:px-7"><StyleComparePanel /></div>}

      <div className="px-5 py-6 sm:px-7">
        {GUIDES[result.assessmentId] && (
          <p className="mb-4 text-sm text-slate-500">
            不確定怎麼讀這份結果？
            <a href={guidePathFor(result.assessmentId, config)} target="_blank" rel="noreferrer" className="tap ml-1 font-semibold text-brass-600 underline">看這份評測怎麼讀</a>（新分頁開啟）
          </p>
        )}
        <div id="section-radar" className="scroll-mt-14 flex flex-col items-center">
          <h3 className="mb-2 text-base font-bold text-slate-700">{dimCount} 大構面落點雷達圖</h3>
          <RadarChart
            dimensions={dimensions}
            compare={benchmarkDims}
            compareLabel="全體平均"
            friendly
          />
        </div>

        <Collapsible id="section-scores" title="各構面分數明細" summary={`${dimCount} 個構面的分數與評等`}>
        <div className="space-y-3">
          {dimensions.map((d) => (
            <div key={d.id}>
              <div className="mb-1 flex items-start justify-between gap-3 text-sm">
                <span className="min-w-0 font-medium text-slate-700">
                  <span className="font-semibold dim-text" style={dimTextStyle(d.color)}>{d.subtitle}</span>
                  {/* DISC 這類題庫的 subtitle 已含名稱（「D 支配型」vs「支配型」），不重複顯示。 */}
                  {!d.subtitle?.includes(d.name) && <span className="block text-slate-500 sm:ml-2 sm:inline">{d.name}</span>}
                </span>
                <span className="shrink-0 whitespace-nowrap font-semibold text-slate-600">
                  {d.score}/{d.max}
                  <span className="ml-2 whitespace-nowrap rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-500">
                    {d.rating.label}
                  </span>
                </span>
              </div>
              <div
                className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100"
                role="progressbar"
                aria-valuenow={d.score}
                aria-valuemin={0}
                aria-valuemax={d.max}
                aria-label={`${d.subtitle} ${d.name}`}
              >
                <div
                  className="h-full rounded-full transition-all duration-700"
                  style={{ width: `${d.percent}%`, background: d.color }}
                />
              </div>
            </div>
          ))}
        </div>
        </Collapsible>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
            {/* PROFILE_MODE：構面沒有優劣之分，兩個框都用同樣中性的配色（不用
                綠色／琥珀色的「好／待改進」對比），文字也改成「主要／次要風格」
                而非「最強／優先強化」。 */}
            <div className={`rounded-xl border px-4 py-3 ${profileMode ? 'border-brass-200 bg-brass-50' : 'border-ink-700/20 bg-ink-700/10'}`}>
              <p className={`text-xs font-semibold uppercase tracking-wide ${profileMode ? 'text-brass-600' : 'text-ink-700'}`}>
                {profileMode ? '主要風格' : '最強構面'}
              </p>
              <p className={`mt-1 font-bold ${profileMode ? 'text-ink-700' : 'text-ink-700'}`}>
                {cardLabel(primary)}
                <span className={`ml-2 text-sm font-normal ${profileMode ? 'text-brass-600' : 'text-ink-700'}`}>平均 {primary.average.toFixed(1)} 分</span>
              </p>
            </div>
            <div className={`rounded-xl border px-4 py-3 ${profileMode ? 'border-brass-200 bg-brass-50' : 'border-brass-100 bg-brass-50'}`}>
              <p className={`text-xs font-semibold uppercase tracking-wide ${profileMode ? 'text-brass-600' : 'text-brass-500'}`}>
                {profileMode ? '次要風格' : '優先強化'}
              </p>
              <p className={`mt-1 font-bold ${profileMode ? 'text-ink-700' : 'text-brass-600'}`}>
                {cardLabel(secondary)}
                <span className={`ml-2 text-sm font-normal ${profileMode ? 'text-brass-600' : 'text-brass-500'}`}>平均 {secondary.average.toFixed(1)} 分</span>
              </p>
              {!profileMode && !readOnly && <AddToPlanButton assessmentId={result.assessmentId ?? 'ai-competency'} dimension={{ id: secondary.id, name: secondary.name }} />}
            </div>
          </div>

        {!profileMode && <DevelopmentActivities result={result} readOnly={readOnly} />}

        <Collapsible id="section-suggestions" title={profileMode ? '風格說明與建議' : '落點說明與行動建議'} summary={profileMode ? '您的風格怎麼發揮、與不同風格合作' : '為什麼落在這裡、接下來怎麼練'}>
          <div className="rounded-xl bg-paper-50 p-4 ring-1 ring-paper-300">
            <p className="leading-relaxed text-slate-700">{level.desc}</p>
          </div>

          <div className="mt-4">
            <p className="mb-2 flex items-center gap-1.5 font-semibold text-slate-700">
              <Lightbulb className="h-4 w-4 text-brass-500" /> 學習修煉建議
            </p>
            <p className="rounded-md bg-paper-50 p-4 leading-relaxed text-slate-700 ring-1 ring-paper-300">
              {level.advice}
            </p>
          </div>

          {suggestions && (
            <div className="mt-4 rounded-md bg-paper-50 p-4 ring-1 ring-paper-300">
              <p className="mb-3 flex items-center gap-1.5 font-semibold text-slate-700">
                <Target className="h-4 w-4 text-brass-500" /> 為您客製的行動建議
              </p>
              {suggestions.develop.length > 0 && (
                <div className="mb-3">
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-brass-500">優先強化</p>
                  <ul className="space-y-2">
                    {suggestions.develop.map((d) => (
                      <li key={d.id} className="flex gap-2 text-sm leading-relaxed text-slate-700">
                        <span className="mt-1 h-2 w-2 flex-shrink-0 rounded-full" style={{ background: d.color }} />
                        <span><span className="font-semibold dim-text" style={dimTextStyle(d.color)}>{d.subtitle}</span>：{d.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {suggestions.leverage.length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-700">發揮優勢</p>
                  <ul className="space-y-2">
                    {suggestions.leverage.map((d) => (
                      <li key={d.id} className="flex gap-2 text-sm leading-relaxed text-slate-700">
                        <span className="mt-1 h-2 w-2 flex-shrink-0 rounded-full" style={{ background: d.color }} />
                        <span><span className="font-semibold dim-text" style={dimTextStyle(d.color)}>{d.subtitle}</span>：{d.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Collapsible>

        {showNarrativeSection && (
          <Collapsible id="section-narrative" title="完整敘事報告" summary="逐一說明每個構面的表現與建議">
            <NarrativeReport result={result} focusDimensionIds={focusDimensionIds} />
          </Collapsible>
        )}

        {/* 放在整份報告最後——所有章節（雷達圖、強弱項、敘事報告）都看完後，
            最後給一個「接下來可以怎麼學」的收尾，而不是夾在中間打斷報告本身。 */}
        <CoachMaterials assessmentId={result.assessmentId} dimensions={learningDimensions} />
        <LearningResources assessmentId={result.assessmentId} dimensions={learningDimensions} />

        {!readOnly && (
          <div className="mt-6 flex flex-col gap-3 sm:flex-row print:hidden">
            <button
              type="button"
              onClick={onCopy}
              className="btn-secondary flex-1"
            >
              {copied ? <><Check className="h-4 w-4" /> 已複製結果摘要</> : <><Copy className="h-4 w-4" /> 複製結果摘要</>}
            </button>
            <button
              type="button"
              onClick={onRetake}
              className="btn flex-1 bg-slate-700 text-white hover:bg-slate-800"
            >
              <RotateCcw className="h-4 w-4" /> 重新評測
            </button>
          </div>
        )}
      </div>
    </section>
  );
});

export default ResultPanel;
