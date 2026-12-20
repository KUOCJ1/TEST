import { CalendarClock, Flag, Gauge, Route } from 'lucide-react';
import { classStatus, timeProgress } from '../utils/classStatus.js';
import { useIsMobile } from '../hooks/useIsMobile';

// Sprint T2：班級總覽第一屏——四張狀態卡＋一條階段時間軸（有「今天」的線）。
// 資料：group.stageProgress（伺服器算好，隱私門檻在伺服器）＋ group.stages（沒有就用開始日／截止日推算兩站）。
// 狀態一定搭配文字，不只靠顏色。點階段色塊 → onSelectStage(stageId)，下方矩陣（T3）用它篩選。
const LIGHT_STYLE = {
  green: { chip: 'bg-emerald-50 text-emerald-700 ring-emerald-200', dot: 'bg-emerald-500' },
  yellow: { chip: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-500' },
  red: { chip: 'bg-red-50 text-red-700 ring-red-200', dot: 'bg-red-600' },
};
const BLOCK_STYLE = {
  past: 'bg-ink-700/80 text-white',
  current: 'bg-brand-300 text-ink-800 ring-2 ring-ink-700',
  upcoming: 'bg-white text-ink-50 ring-1 ring-slate-300',
};
const STATE_TEXT = { past: '已過', current: '進行中', upcoming: '未到' };
const md = (ymd) => (ymd ? `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}` : '');

// eslint-disable-next-line no-unused-vars -- Icon 是元件（JSX 用 <Icon />），規則看不出來
function Card({ icon: Icon, title, children }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-white px-3 py-2.5 sm:px-4 sm:py-3">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-ink-50"><Icon className="h-3.5 w-3.5" aria-hidden="true" />{title}</p>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

function Bar({ label, pct }) {
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs text-ink-50"><span>{label}</span><span className="font-semibold text-ink-800">{pct}%</span></div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
        <div className="h-full rounded-full bg-ink-700" style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
      </div>
    </div>
  );
}

/** 「今天」線的位置（0–100%）：落在哪一站的第幾 %；站與站之間的空檔放在交界；全部在前／後放兩端。 */
function todayPosition(stages, now) {
  if (!stages.length) return null;
  const n = stages.length;
  const w = 100 / n;
  const cur = stages.find((s) => s.state === 'current');
  if (cur) return (cur.index + timeProgress(cur, now) / 100) * w;
  const nextUp = stages.find((s) => s.state === 'upcoming');
  if (!nextUp) return 100;
  return nextUp.index * w;
}

export default function ClassTimelineHeader({ group, now = new Date(), selectedStageId = null, onSelectStage }) {
  const mobile = useIsMobile();
  const st = classStatus(group, now);
  if (!st.stages.length) return null;
  const style = LIGHT_STYLE[st.light];
  const cur = st.current;
  const cp = cur?.progress;
  const showRate = cp && !cp.hidden && cp.available !== false && st.currentRate !== null && st.currentRate !== undefined;
  const pos = todayPosition(st.stages, now);
  const selected = st.stages.find((s) => s.id === selectedStageId) ?? null;
  const reminded = (id) => group?.stageReminders?.[id] ?? 0; // T5：這個階段已自動提醒幾次（只有次數）

  return (
    <section aria-label="班級時程與狀態" className="panel" data-testid="class-timeline">
      {mobile ? (
        // 手機：四張卡收成三行摘要，讓下面的四個關鍵數字仍在第一屏（完成率、已作答、平均、未完成）
        <div className="space-y-1.5" data-testid="timeline-compact">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-bold ring-1 ${style.chip}`} data-testid="class-light" data-light={st.light}>
              <span className={`h-2 w-2 rounded-full ${style.dot}`} aria-hidden="true" />{st.lightLabel}
            </span>
            <span className="min-w-0 text-xs leading-snug text-ink-50">{st.reason}</span>
          </p>
          <p className="text-sm font-semibold text-ink-800">
            第 {st.currentNo}／{st.total} 站 {cur?.label}
            <span className="ml-1 text-xs font-normal text-ink-50">
              {showRate ? `完成 ${cp.done}／${cp.total}・` : ''}時間進度 {st.currentTimePct}%
            </span>
          </p>
          <p className="text-xs text-ink-50">
            下一個截止：{st.next ? <span className="font-semibold text-ink-800">{md(st.next.date)} {st.next.stage.label}（{st.next.days < 0 ? '已截止' : st.next.days === 0 ? '今天' : `還有 ${st.next.days} 天`}{st.next.missing > 0 ? `，還差 ${st.next.missing} 人` : ''}）</span> : '所有階段都已結束'}
          </p>
        </div>
      ) : (
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Card icon={Flag} title="班級狀態">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-bold ring-1 ${style.chip}`} data-testid="class-light" data-light={st.light}>
            <span className={`h-2 w-2 rounded-full ${style.dot}`} aria-hidden="true" />{st.lightLabel}
          </span>
          <p className="mt-1.5 text-xs leading-snug text-ink-50">{st.reason}</p>
        </Card>
        <Card icon={Route} title="目前階段">
          <p className="text-base font-bold text-ink-800">第 {st.currentNo}／{st.total} 站</p>
          <p className="mt-0.5 truncate text-xs text-ink-50">{cur?.label}（{md(cur?.startDate)}–{md(cur?.endDate)}）</p>
        </Card>
        <Card icon={Gauge} title="本階段完成率">
          {showRate ? (
            <div className="space-y-1.5">
              <Bar label={`完成 ${cp.done}／${cp.total}`} pct={st.currentRate} />
              <Bar label="時間進度" pct={st.currentTimePct} />
            </div>
          ) : (
            <p className="text-xs leading-snug text-ink-50">
              {cp?.hidden ? '受測者少於 3 位，不顯示完成率' : cp && cp.available === false ? '這一站沒有可統計的完成資料' : '這一站沒有完成率'}
              <span className="mt-1 block"><span className="font-semibold text-ink-800">時間進度 {st.currentTimePct}%</span></span>
            </p>
          )}
        </Card>
        <Card icon={CalendarClock} title="下一個截止">
          {st.next ? (
            <>
              <p className="text-base font-bold text-ink-800">{md(st.next.date)}<span className="ml-1 text-xs font-semibold text-ink-50">{st.next.days < 0 ? '已截止' : st.next.days === 0 ? '今天' : `還有 ${st.next.days} 天`}</span></p>
              <p className="mt-0.5 truncate text-xs text-ink-50">{st.next.stage.label}{st.next.missing > 0 ? `，還差 ${st.next.missing} 人` : ''}</p>
            </>
          ) : <p className="text-xs text-ink-50">所有階段都已結束</p>}
        </Card>
      </div>
      )}

      <div className="mt-4">
        <div className="relative">
          <ol className="flex gap-1" aria-label="階段時間軸">
            {st.stages.map((s) => (
              <li key={s.id} className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => onSelectStage?.(selectedStageId === s.id ? null : s.id)}
                  aria-pressed={selectedStageId === s.id}
                  aria-label={`第 ${s.index + 1} 站 ${s.label}，${STATE_TEXT[s.state]}${s.overdue ? '，有人逾期' : ''}${reminded(s.id) ? `，已自動提醒 ${reminded(s.id)} 次` : ''}`}
                  data-testid={`stage-block-${s.index}`}
                  data-state={s.state}
                  className={`flex min-h-[44px] w-full items-center justify-center rounded-lg px-1 text-xs font-bold ${BLOCK_STYLE[s.state]} ${s.overdue ? 'outline outline-2 outline-red-600' : ''} ${selectedStageId === s.id ? 'ring-2 ring-offset-1 ring-ink-800' : ''} ${s.optional ? 'border border-dashed border-ink-50' : ''}`}
                >
                  {s.index + 1}
                </button>
                <p className="mt-1 hidden text-center text-xs leading-tight text-ink-50 sm:block"><span className="line-clamp-2">{s.label}</span></p>
                <p className="mt-0.5 hidden text-center text-xs text-ink-50 sm:block">{md(s.endDate)}</p>
                {reminded(s.id) > 0 && <p className="hidden text-center text-xs font-semibold text-ink-800 sm:block" data-testid={`stage-reminded-${s.index}`}>已提醒 {reminded(s.id)} 次</p>}
              </li>
            ))}
          </ol>
          {pos !== null && (
            <div className="pointer-events-none absolute -top-1 bottom-0 w-0.5 bg-red-600" style={{ left: `${pos}%` }} data-testid="today-line" aria-hidden="true">
              <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-red-600 px-1 text-xs font-bold leading-4 text-white">今天</span>
            </div>
          )}
        </div>
        {/* 手機：圖例收掉（色塊的狀態在螢幕閱讀器標籤與點開的說明裡），只留逾期提示，讓四個關鍵數字留在第一屏 */}
        <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-50">
          {!mobile && <><span>深色＝已過</span><span>綠色＝進行中</span><span>空白＝未到</span><span>虛線框＝選填</span></>}
          {st.overdueCount > 0 && <span className="font-semibold text-red-700">紅框＝有人逾期（{st.overdueCount} 站）</span>}
        </p>
        {/* 手機看不到各站名稱（色塊太窄）：點到哪一站就在下方顯示那一站的名稱與日期 */}
        {selected && (
          <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-ink-800" data-testid="stage-detail">
            <span className="font-bold">第 {selected.index + 1} 站 {selected.label}</span>
            <span className="ml-2 text-xs text-ink-50">{md(selected.startDate)}–{md(selected.endDate)}・{STATE_TEXT[selected.state]}</span>
            {reminded(selected.id) > 0 && <span className="ml-2 text-xs font-semibold text-ink-800" data-testid="stage-detail-reminded">已自動提醒 {reminded(selected.id)} 次</span>}
            {selected.progress && !selected.progress.hidden && selected.progress.total !== null && selected.progress.available !== false && (
              <span className="ml-2 text-xs text-ink-50">完成 {selected.progress.done}／{selected.progress.total}</span>
            )}
          </p>
        )}
      </div>
    </section>
  );
}
