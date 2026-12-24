import { getAssessment } from '../data/assessments/index.js';
import { GUIDES, CUSTOM_GUIDES, guidePathFor, cardSize } from '../data/assessment-guides.js';
import { englishNameOf } from '../data/assessment-english-names.js';
import { formatDate } from '../utils/format';
import PhaseBadge from './PhaseBadge';
import LevelBadge from './LevelBadge';
import { useIsTrial } from '../trial/useIsTrial';

export default function AssessmentCard({
  assessment, latestSubmission, groupPhase, submittedPhases, onStart, onViewAnalysis, onGoTo360,
}) {
  const config = getAssessment(assessment.id);
  const hasResult = !!latestSubmission;
  const inGroup = groupPhase != null;
  const canStart = !inGroup || groupPhase === 'in_progress';
  // 課前、課後都做過才算「這個班真的沒有可以再做的了」；只做過課前的話，
  // 按鈕仍要能點——使用者要靠它才能進去選「課後複測」。
  const alreadySubmitted = inGroup && !!submittedPhases?.has('pre') && !!submittedPhases?.has('post');
  // 試用帳號不推 360°（試用不開放，360° 分頁有說明），卡片上不顯示 360° 標籤與按鈕。
  const trial = useIsTrial();
  const supports360 = !!config?.SUPPORTS_360 && !trial;
  // 班級限定的問卷（課後問卷）：做完只能回到問卷頁看結果，沒有分析頁，也不能重做。
  const classOnly = !!config?.CLASS_ONLY;

  // 班級附加的問卷（還沒交）：作答前就要知道是哪個班指定的、教練看得到結果。
  const requestedBy = assessment.requestedBy?.[0] ?? null;

  let startLabel = hasResult && !requestedBy ? '重新作答' : '開始作答';
  if (!canStart && !hasResult) startLabel = '尚未開放作答';

  // 狀態標籤：跟 startLabel（按鈕文字，偏「接下來要做什麼」）分開，這個是純粹
  // 陳述「目前完成到哪」的事實標籤，讓使用者不用讀按鈕文字也能一眼掃過去。
  let statusLabel = '未作答';
  let statusClass = 'bg-slate-100 text-slate-500';
  if (inGroup) {
    if (submittedPhases?.has('post')) { statusLabel = '課後已完成'; statusClass = 'bg-emerald-50 text-emerald-600'; }
    else if (submittedPhases?.has('pre')) { statusLabel = '課前已完成'; statusClass = 'bg-blue-50 text-blue-600'; }
  } else if (hasResult) {
    statusLabel = '可重測';
    statusClass = 'bg-brass-50 text-brass-600';
  }

  return (
    <div className={`card flex flex-col ${inGroup ? 'ring-2 ring-brass-300' : ''}`}>
      <div className="flex-1">
        <div className="mb-2 flex items-start justify-between gap-2">
          <h3 className="text-lg font-semibold leading-snug text-slate-900">{assessment.name}</h3>
          {inGroup && <span className="shrink-0"><PhaseBadge phase={groupPhase} /></span>}
        </div>
        {englishNameOf(assessment.id) && <p lang="en" className="text-xs text-slate-400">{englishNameOf(assessment.id)}</p>}
        {/* 白話的一句話（做完會得到什麼）優先；沒有編輯層說明的評量沿用資料庫裡的描述。 */}
        <p className="mt-1 text-sm text-slate-500">{GUIDES[assessment.id]?.blurb ?? CUSTOM_GUIDES[assessment.id]?.blurb ?? assessment.description}</p>
        {(config?.FRAMEWORK_PATH || GUIDES[assessment.id] || CUSTOM_GUIDES[assessment.id]) && (
          // 用一般連結並在新分頁開啟：說明頁不需要路由情境，也不會中斷目前頁面的狀態。
          <p className="mt-2 text-sm">
            <a href={guidePathFor(assessment.id, config)} target="_blank" rel="noreferrer" className="tap font-semibold text-brass-600 underline">
              {config?.FRAMEWORK_PATH ? '先了解這份評測的框架' : '先了解這份評測'}
            </a>
          </p>
        )}
        {config && (
          <p className="mt-1 text-xs text-slate-400">
            {cardSize(config)} · {config.DIMENSIONS.length} 大構面
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(inGroup || requestedBy) && <span className="chip bg-ink-700 text-white">班級指定</span>}
          <span className={`chip ${statusClass}`}>{statusLabel}</span>
          {supports360 && (
            <span className="chip bg-brass-50 text-brass-600">支援 360° 多元評測</span>
          )}
        </div>

        {requestedBy && (
          <p className="mt-3 rounded-lg bg-brass-50 px-3 py-2 text-sm text-slate-700">
            「{requestedBy}」請你做這份問卷，教練看得到這次的結果。{hasResult && '你之前自己做的結果不會提供給教練。'}
          </p>
        )}

        {hasResult && !classOnly && (
          <div className="mt-4 rounded-xl bg-slate-50 px-4 py-3">
            <p className="text-xs font-medium text-slate-400">最近作答 · {formatDate(latestSubmission.createdAt)}</p>
            <div className="mt-1 flex items-center gap-3">
              <span className="text-2xl font-bold text-ink-700">
                {latestSubmission.result.total}
                <span className="ml-1 text-sm font-normal text-slate-400">
                  / {latestSubmission.result.maxScore}
                </span>
              </span>
              <LevelBadge level={latestSubmission.result.level} config={config} />
            </div>
          </div>
        )}
      </div>

      {/* 一個主要動作＋次要動作（Sprint 8 驗收條件 8.4）。以前三顆等寬按鈕擠在一排，
          卡片一窄就斷成「重新作／答」「查看分／析」；做完的班級還留著一顆灰色的停用
          按鈕。現在：做過的評量主要動作是「查看分析」，沒做過是「開始作答」，其餘放在
          下方一排小按鈕；按鈕文字一律不換行。 */}
      <div className="mt-5 space-y-2">
        {hasResult && classOnly ? (
          <button type="button" onClick={() => onStart(assessment.id)} className="btn-primary w-full whitespace-nowrap">
            查看我的結果
          </button>
        ) : hasResult && !requestedBy ? (
          <button type="button" onClick={() => onViewAnalysis(assessment.id)} className="btn-primary w-full whitespace-nowrap">
            查看分析
          </button>
        ) : (
          <button
            type="button"
            onClick={() => canStart && onStart(assessment.id)}
            disabled={!canStart}
            className="btn-primary w-full whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
          >
            {startLabel}
          </button>
        )}
        {!classOnly && (hasResult || (supports360 && onGoTo360)) && (
          <div className="flex flex-wrap gap-2">
            {hasResult && requestedBy && (
              <button type="button" onClick={() => onViewAnalysis(assessment.id)} className="btn-secondary btn-sm flex-1 whitespace-nowrap">查看之前的分析</button>
            )}
            {hasResult && !requestedBy && !alreadySubmitted && canStart && (
              <button type="button" onClick={() => onStart(assessment.id)} className="btn-secondary btn-sm flex-1 whitespace-nowrap">
                {startLabel}
              </button>
            )}
            {/* 360° 入口維持按鈕的份量（對應 S-02：以前只是一行文字連結，容易被忽略）。 */}
            {supports360 && onGoTo360 && (
              <button type="button" onClick={() => onGoTo360(assessment.id)} className="btn-secondary btn-sm flex-1 whitespace-nowrap">
                360° 評測 →
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
