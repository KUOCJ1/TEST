import { useState } from 'react';
import { ChevronDown, Users2 } from 'lucide-react';
import PhaseBadge from './PhaseBadge';
import { STATUS_LABEL, currentJourneyStage, daysLeft, journeyStages } from '../utils/journey.js';
import { thisWeekLine } from '../utils/nextStepText.js';
import { hasCustomStages, toYmd } from '../utils/stages.js';
import { getAssessment } from '../data/assessments/index.js';

const md = (ymd) => (ymd ? `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}` : '');
const TONE = {
  done: 'bg-emerald-50 text-emerald-700',
  soon: 'bg-amber-50 text-amber-800',
  overdue: 'bg-amber-50 text-amber-800',
  current: 'bg-slate-100 text-ink-800',
  upcoming: 'bg-white text-ink-50 ring-1 ring-slate-200',
};

/** 教練看不看得到評分者：一般 360° 題庫看得到，羅盤看不到，沒有他評的班不提。同時有兩種時以看得到為準，不多承諾。 */
function raterVisibility(group) {
  const with360 = [group.assessmentId, ...(group.extraAssessmentIds ?? [])].map(getAssessment).filter((a) => a?.SUPPORTS_360);
  if (!with360.length) return null;
  return with360.every((a) => a.STRICT_RATER_PRIVACY) ? 'hidden' : 'shown';
}

/**
 * 首頁的班級狀態條，Sprint T6 起是可展開的「我的旅程」：
 *  - 收合時（第一屏）：班名、目前第幾站、這站還有幾天，以及「這週要做的」一句話（與上方「下一步」卡片同一個來源）；
 *  - 展開後：全部階段、各自日期、自己的狀態（只有自己的作答與目標；其他階段只顯示日期）。
 * 階段與日期就是教練端看到的那一份（group.stages），沒有階段的舊班用開始日／截止日推出「課前、課後」兩站。
 */
export default function GroupStatusBar({ group, nextStep = null, mySubmissions = [], goals = [], now = new Date() }) {
  const [open, setOpen] = useState(false);
  if (!group) return null;
  const raters = raterVisibility(group);
  const stages = journeyStages(group, { mySubmissions, goals }, now);
  const current = currentJourneyStage(stages);
  // 沒有階段的舊班：倒數沿用原本的「班級整體評測結束」；有階段的班倒數「目前這一站」的截止日
  const legacyEnd = !hasCustomStages(group) && group.phase === 'in_progress' && toYmd(group.endDate ?? '');
  const left = legacyEnd ? daysLeft({ endDate: legacyEnd }, now) : current ? daysLeft(current, now) : null;
  const counting = legacyEnd ? left !== null : current && current.state !== 'upcoming';
  const week = thisWeekLine(nextStep);

  return (
    <section aria-label="我的旅程" className="rounded-xl bg-paper-100 px-4 py-2.5 text-sm ring-1 ring-paper-300" data-testid="my-journey">
      <button
        type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls="journey-panel"
        className="flex min-h-[44px] w-full flex-wrap items-center gap-x-4 gap-y-1.5 text-left"
      >
        <span className="flex items-center gap-1.5 font-semibold text-ink-700">
          <Users2 className="h-4 w-4 text-brass-500" aria-hidden="true" /> {group.name}
        </span>
        {group.coachName && <span className="text-slate-500">教練：{group.coachName}</span>}
        <PhaseBadge phase={group.phase} />
        {current && (
          <span className="text-xs font-semibold text-ink-800" data-testid="journey-current">
            第 {current.index + 1}／{stages.length} 站 {current.label}
            {left !== null && left >= 0 && counting && <span className="ml-1 font-normal text-slate-500">{left === 0 ? '今天截止' : `還有 ${left} 天截止`}</span>}
            {!counting && current.state === 'upcoming' && <span className="ml-1 font-normal text-slate-500">{md(current.startDate)} 開始</span>}
          </span>
        )}
        <span className="ml-auto flex items-center gap-1 text-xs font-semibold text-ink-700">
          我的旅程 <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </span>
      </button>

      {week && (
        <p className="mt-1 text-xs text-ink-800" data-testid="journey-this-week">
          <span className="font-semibold">這週要做的：</span>{week}
        </p>
      )}

      {open && (
        <div id="journey-panel" className="mt-3 border-t border-paper-300 pt-3">
          <ol className="divide-y divide-slate-100 rounded-lg bg-white ring-1 ring-slate-100" aria-label="全部階段">
            {stages.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 px-3 py-2.5" data-testid="journey-stage" data-status={s.status} aria-current={current?.id === s.id ? 'step' : undefined}>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink-800">
                    {s.index + 1}. {s.label}{s.optional ? '（選填）' : ''}{current?.id === s.id && <span className="ml-2 text-xs font-semibold text-ink-700">目前在這</span>}
                  </p>
                  <p className="text-xs text-ink-50">{md(s.startDate)}–{md(s.endDate)}</p>
                </div>
                {s.status !== 'info' && <span className={`shrink-0 rounded-md px-2 py-1 text-xs font-semibold ${TONE[s.status]}`}>{STATUS_LABEL[s.status]}</span>}
              </li>
            ))}
          </ol>
          <p className="mt-2 text-xs leading-snug text-ink-50" data-testid="journey-privacy">
            教練看得到：你有沒有完成課前、課後評測，以及你的評測結果{raters === 'shown' && '、誰給你他評、每個人給的分數'}。教練看不到：你有沒有設定發展目標（教練只看到全班人數）{raters === 'hidden' && '、誰給你他評、每個人給的分數'}、其他班或其他評量的結果。
          </p>
        </div>
      )}
    </section>
  );
}
