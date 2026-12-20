import { useMemo } from 'react';
import { CalendarRange } from 'lucide-react';
import { barPosition, ganttRange, sortGantt, todayPercent } from '../utils/ganttRank.js';
import { useIsMobile } from '../hooks/useIsMobile';

// Sprint T4：教練首頁——所有進行中班級的甘特圖。一班一列、各階段色塊、今天紅線、班級燈號與一句目前狀態；
// 排序落後→注意→正常→尚未開始，「可以結案」的班放最後並附「先產報告」「結案並封存」。手機改成一班一張卡片，不畫甘特。
const LIGHT_STYLE = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  yellow: 'bg-amber-50 text-amber-800 ring-amber-200',
  red: 'bg-red-50 text-red-700 ring-red-200',
};
const BLOCK = { past: 'bg-ink-700/80', current: 'bg-brand-300', upcoming: 'bg-white ring-1 ring-slate-300' };
const md = (ymd) => (ymd ? `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}` : '');

function Light({ g }) {
  if (g.closable) return <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-ink-800 ring-1 ring-slate-200">可以結案</span>;
  const label = g.rank === 3 ? '尚未開始' : g.status.lightLabel;
  const tone = g.rank === 3 ? 'bg-slate-100 text-ink-800 ring-slate-200' : LIGHT_STYLE[g.status.light];
  return <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ${tone}`} data-testid="gantt-light" data-rank={g.rank}>{label}</span>;
}

function oneLine(g) {
  if (g.closable) return '截止日已過 30 天且沒有待辦';
  const s = g.status;
  if (!s.current) return '尚未設定時程';
  const next = s.next ? `；下一個截止 ${md(s.next.date)}${s.next.days >= 0 ? `（${s.next.days === 0 ? '今天' : `${s.next.days} 天後`}${s.next.missing > 0 ? `，還差 ${s.next.missing} 人` : ''}）` : ''}` : '';
  return `第 ${s.currentNo}／${s.total} 站 ${s.current.label}${next}`;
}

function Actions({ g, onOpenGroup, onCloseGroup, onOpenReport }) {
  return (
    <span className="flex shrink-0 flex-wrap items-center gap-1.5">
      <button type="button" className="btn-ghost btn-sm" onClick={() => onOpenGroup(g.id)} aria-label={`進入 ${g.name}`}>進入班級 →</button>
      {g.closable && onOpenReport && <button type="button" className="btn-secondary btn-sm whitespace-nowrap" onClick={() => onOpenReport(g.id)} aria-label={`先產報告 ${g.name}`}>先產報告</button>}
      {g.closable && onCloseGroup && <button type="button" className="btn-secondary btn-sm whitespace-nowrap" onClick={() => onCloseGroup(g.id)} aria-label={`結案並封存 ${g.name}`}>結案並封存</button>}
    </span>
  );
}

export default function CoachGantt({ timeline = [], onOpenGroup, onCloseGroup = null, onOpenReport = null, now = new Date() }) {
  const mobile = useIsMobile();
  const rows = useMemo(() => sortGantt(timeline, now), [timeline, now]);
  const range = useMemo(() => ganttRange(rows, now), [rows, now]);
  if (!rows.length) return null;
  const today = todayPercent(range, now);
  const months = [];
  for (let t = new Date(range.from); t.getTime() <= range.to; t = new Date(t.getFullYear(), t.getMonth() + 1, 1)) {
    const pct = ((t.getTime() - range.from) / range.span) * 100;
    if (pct >= 0 && pct <= 96) months.push({ pct, label: `${t.getMonth() + 1} 月` });
    if (months.length > 12) break;
  }

  // 手機：預設收合成一行摘要（「1 個落後、1 個注意」），第一屏留給班級名稱與完成率；點開才看一班一張的卡片。
  const counts = ['落後', '注意', '正常', '尚未開始', '可以結案'].map((label, rank) => ({ label, n: rows.filter((g) => g.rank === rank).length })).filter((c) => c.n > 0);
  const summary = counts.map((c) => `${c.n} 個${c.label}`).join('、');
  const title = <h3 className="flex items-center gap-1.5 text-lg font-bold text-ink-700"><CalendarRange className="h-5 w-5" aria-hidden="true" /> 班級時程</h3>;
  const hint = <p className="mb-3 mt-0.5 text-xs text-ink-50">依風險排序：落後、注意、正常、尚未開始；可以結案的班放最後。點班名進入該班。</p>;

  const frame = (children) => (mobile ? (
    <details className="mb-4 rounded-xl border border-slate-100 bg-white" data-testid="coach-gantt">
      <summary className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 px-4 py-2 text-sm font-semibold text-ink-700">
        <span className="flex items-center gap-1.5"><CalendarRange className="h-4 w-4" aria-hidden="true" />班級時程</span>
        <span className="text-xs font-medium text-ink-50" data-testid="gantt-summary">{summary}</span>
      </summary>
      <div className="px-3 pb-3">{hint}{children}</div>
    </details>
  ) : (
    <section aria-label="所有班級時程" className="mb-5 rounded-2xl border border-slate-100 bg-white px-4 py-4 sm:px-5" data-testid="coach-gantt">
      {title}{hint}{children}
    </section>
  ));

  return frame(
    <>

      {mobile ? (
        <ul className="space-y-2" data-testid="gantt-cards">
          {rows.map((g) => (
            <li key={g.id} className="rounded-xl border border-slate-100 px-3 py-3" data-testid="gantt-row">
              <div className="flex items-start justify-between gap-2">
                <button type="button" onClick={() => onOpenGroup(g.id)} className="min-w-0 text-left font-bold text-ink-800">{g.name}</button>
                <Light g={g} />
              </div>
              <p className="mt-1 text-xs leading-snug text-ink-50">{oneLine(g)}</p>
              {!g.closable && g.status.light !== 'green' && <p className="mt-0.5 text-xs leading-snug text-ink-50">{g.status.reason}</p>}
              <div className="mt-2"><Actions g={g} onOpenGroup={onOpenGroup} onCloseGroup={onCloseGroup} onOpenReport={onOpenReport} /></div>
            </li>
          ))}
        </ul>
      ) : (
        <div data-testid="gantt-desktop">
          <div className="grid grid-cols-[minmax(180px,260px)_1fr] gap-x-3">
            <div />
            <div className="relative h-5 text-xs text-ink-50" aria-hidden="true">
              {months.map((m) => <span key={m.pct} className="absolute -translate-x-0" style={{ left: `${m.pct}%` }}>{m.label}</span>)}
            </div>
          </div>
          <ul className="divide-y divide-slate-100">
            {rows.map((g) => (
              <li key={g.id} className="grid grid-cols-[minmax(180px,260px)_1fr] items-center gap-x-3 py-2.5" data-testid="gantt-row">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => onOpenGroup(g.id)} className="truncate text-left text-sm font-bold text-ink-800 hover:text-ink-700">{g.name}</button>
                    <Light g={g} />
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-ink-50">{oneLine(g)}</p>
                  {!g.closable && g.status.light !== 'green' && <p className="mt-0.5 line-clamp-2 text-xs font-semibold leading-snug text-ink-800">{g.status.reason}</p>}
                </div>
                {g.closable ? (
                  <div className="flex justify-end"><Actions g={g} onOpenGroup={onOpenGroup} onCloseGroup={onCloseGroup} onOpenReport={onOpenReport} /></div>
                ) : (
                  <div className="relative h-9" role="img" aria-label={`${g.name}的階段時程：${oneLine(g)}`}>
                    {g.status.stages.map((s) => {
                      const pos = barPosition(s, range);
                      if (!pos) return null;
                      return (
                        <span
                          key={s.id} title={`${s.label} ${md(s.startDate)}–${md(s.endDate)}`}
                          data-testid="gantt-block" data-state={s.state}
                          className={`absolute top-1.5 h-6 rounded ${BLOCK[s.state]} ${s.overdue ? 'outline outline-2 outline-red-600' : ''} ${s.optional ? 'border border-dashed border-ink-50' : ''}`}
                          style={{ left: `${pos.left}%`, width: `${pos.width}%` }}
                        />
                      );
                    })}
                    <span className="absolute inset-y-0 w-0.5 bg-red-600" style={{ left: `${today}%` }} aria-hidden="true" data-testid="gantt-today" />
                  </div>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-ink-50">深色＝已過、綠色＝進行中、空白＝未到、虛線框＝選填、紅框＝有人逾期、紅線＝今天</p>
        </div>
      )}
    </>,
  );
}
