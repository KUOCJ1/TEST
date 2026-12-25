import { useEffect, useMemo, useState } from 'react';
import { MailWarning, MessageSquare, Search, UserRound, X } from 'lucide-react';
import { api } from '../api/client';
import { useIsMobile } from '../hooks/useIsMobile';
import { CELL_LABEL, CELL_TONE, FILTERS, LIGHT_TEXT, columnSummary, filterRows, focusStageOf, overdueColumnsOf } from '../utils/stageMatrix.js';

// Sprint T3：「學員 × 階段」狀態矩陣。資料全由伺服器算（GET /groups/:id/stage-matrix）：
// 目標設定、30／60 天追蹤、羅盤他評的個人格伺服器就不回完成與否（斜紋「僅班級人數」），這裡只負責畫。
const LIGHT_DOT = { red: 'bg-red-600', yellow: 'bg-amber-500', green: 'bg-emerald-500' };
const HATCH = { backgroundImage: 'repeating-linear-gradient(135deg, transparent 0 5px, rgba(86,99,94,0.22) 5px 7px)' };
const md = (ymd) => (ymd ? `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}` : '');

function Cell({ state, compact = false }) {
  const hatch = state === 'class-only';
  return (
    <span
      data-testid="matrix-cell" data-state={state}
      style={hatch ? HATCH : undefined}
      className={`inline-flex min-h-[28px] items-center justify-center rounded-md px-2 text-xs font-semibold ${hatch ? 'bg-white text-ink-50 ring-1 ring-slate-200' : CELL_TONE[state]} ${compact ? '' : 'whitespace-nowrap'}`}
    >{CELL_LABEL[state]}</span>
  );
}

function LightChip({ light }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-800">
      <span className={`h-2 w-2 rounded-full ${LIGHT_DOT[light]}`} aria-hidden="true" />{LIGHT_TEXT[light]}
    </span>
  );
}

function PersonPanel({ row, columns, memberIndex, mailConfigured, onClose, onOpenMember, onPlanSession, showToast }) {
  const [sending, setSending] = useState(false);
  const overdue = overdueColumnsOf(row, columns);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const remind = async () => {
    setSending(true);
    try {
      const r = await api.remindGroupMember(row.groupId, row.userId);
      showToast(r.sent ? `已提醒：${r.stages.join('、')}` : (r.note || '沒有寄出'));
    } catch (e) {
      showToast(e.message || '提醒失敗');
    } finally { setSending(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-end bg-black/30 sm:items-stretch" onClick={onClose} role="presentation">
      <aside
        role="dialog" aria-modal="true" aria-label={`${row.name} 的階段時間軸`}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full flex-col overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:max-h-none sm:w-[380px] sm:rounded-none"
        data-testid="person-panel"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className="truncate text-lg font-bold text-ink-800">{row.name}</h4>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-ink-50">
              <LightChip light={row.light} />
              <span>最後上線日：{row.lastActiveDay ?? '尚無紀錄'}</span>
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn-secondary btn-sm shrink-0" aria-label="關閉"><X className="h-4 w-4" /></button>
        </div>

        <ol className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-100" aria-label="個人時間軸">
          {columns.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink-800">{c.name}{c.optional ? '（選填）' : ''}</p>
                <p className="text-xs text-ink-50">{md(c.startDate)}–{md(c.endDate)}</p>
              </div>
              <Cell state={row.cells[c.id]} compact />
            </li>
          ))}
        </ol>
        <p className="mt-2 text-xs leading-snug text-ink-50">目標設定、追蹤問卷、嚴格隱私題庫的他評只看班級人數，不會顯示個人是否完成。</p>

        <div className="mt-4 space-y-2">
          <button type="button" onClick={remind} aria-busy={sending} disabled={sending || overdue.length === 0 || !mailConfigured} className="btn-primary w-full justify-center" data-testid="remind-member">
            <MailWarning className="h-4 w-4" aria-hidden="true" />{sending ? '寄送中…' : '寄提醒（只寄逾期的項目）'}
          </button>
          {overdue.length === 0 && <p className="text-xs text-ink-50">這位目前沒有逾期的項目。</p>}
          {overdue.length > 0 && <p className="text-xs text-ink-50">信裡只會列：{overdue.map((c) => c.name).join('、')}。</p>}
          {!mailConfigured && <p className="text-xs text-ink-50">尚未設定寄信服務，無法寄提醒。</p>}
          {memberIndex !== -1 && (
            <button type="button" onClick={() => { onOpenMember(memberIndex); onClose(); }} className="btn-secondary w-full justify-center">
              <MessageSquare className="h-4 w-4" aria-hidden="true" />看個人報告、寫評語
            </button>
          )}
          <button type="button" onClick={() => { onPlanSession({ userId: row.userId, name: row.name }); onClose(); }} className="btn-secondary w-full justify-center">
            <UserRound className="h-4 w-4" aria-hidden="true" />建立一對一會談
          </button>
        </div>
      </aside>
    </div>
  );
}

export default function StageMatrix({ group, memberRows = [], selectedStageId = null, onSelectStage, onOpenMember, onPlanSession, mailConfigured = false, showToast }) {
  const mobile = useIsMobile();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [openUser, setOpenUser] = useState(null);
  const stagesKey = JSON.stringify(group.stages ?? []);

  useEffect(() => {
    let alive = true;
    api.groupStageMatrix(group.id).then((d) => { if (alive) { setData(d); setError(''); } }).catch((e) => { if (alive) setError(e.message || '讀取失敗'); });
    return () => { alive = false; };
  }, [group.id, stagesKey, group.stageProgress]);

  const columns = useMemo(() => data?.columns ?? [], [data]);
  const focus = focusStageOf(columns, selectedStageId);
  const rows = useMemo(() => (data?.rows ?? []).map((r) => ({ ...r, groupId: group.id })), [data, group.id]);
  const shown = useMemo(() => filterRows(rows, { filter, query, stageId: focus?.id }), [rows, filter, query, focus]);
  const openRow = rows.find((r) => r.userId === openUser) ?? null;

  if (error) return <section className="panel" data-testid="stage-matrix"><p className="text-sm text-ink-50">階段狀態暫時讀不到：{error}</p></section>;
  if (!data) return <section className="panel" data-testid="stage-matrix"><p className="text-sm text-ink-50">讀取階段狀態中…</p></section>;
  if (!columns.length) return null;

  return (
    <section id="stage-matrix" aria-label="學員階段狀態" className="panel scroll-mt-20" data-testid="stage-matrix">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold text-slate-700">學員 × 階段狀態</h4>
        <div className="relative w-full sm:w-56">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-ink-50" aria-hidden="true" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜尋姓名" aria-label="搜尋姓名" className="input w-full pl-8" />
        </div>
      </div>

      <div role="group" aria-label="篩選" className="mt-3 flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)} data-testid={`filter-${f.id}`}
            className={`min-h-[44px] rounded-full sm:min-h-[36px] px-3 text-sm font-semibold ${filter === f.id ? 'bg-ink-700 text-white' : 'bg-slate-100 text-ink-800'}`}>
            {f.label}{f.id === 'stage-open' && focus ? `（${focus.name}）` : ''}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="mt-4 rounded-lg bg-slate-50 px-3 py-4 text-center text-sm text-ink-50" data-testid="matrix-empty">
          {rows.length === 0 ? '這個班還沒有受測者。' : '沒有符合的學員。'}
        </p>
      ) : mobile ? (
        <>
        <label className="mt-3 block text-xs font-semibold text-ink-50">查看哪一個階段
          <select className="input mt-1 w-full" value={focus?.id ?? ''} onChange={(e) => onSelectStage?.(e.target.value || null)} data-testid="matrix-stage-select">
            {columns.map((c) => <option key={c.id} value={c.id}>{c.name}（{md(c.endDate)} 截止）</option>)}
          </select>
          {focus && <span className="mt-1 block text-xs font-semibold text-ink-800">{columnSummary(focus)}</span>}
        </label>
        <ul className="mt-3 space-y-2" data-testid="matrix-list">
          {shown.map((r) => (
            <li key={r.userId}>
              <button type="button" onClick={() => setOpenUser(r.userId)} className="card-tap flex min-h-[56px] w-full items-center justify-between gap-3 rounded-xl border border-slate-100 px-3 py-2 text-left">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-ink-800">{r.name}</span>
                  <LightChip light={r.light} />
                  {r.overdueCount > 0 && <span className="ml-2 text-xs text-ink-50">逾期 {r.overdueCount} 項</span>}
                </span>
                {focus && <Cell state={r.cells[focus.id]} compact />}
              </button>
            </li>
          ))}
        </ul>
        </>
      ) : (
        <div className="mt-3 overflow-x-auto" data-testid="matrix-table-wrap">
          <table className="w-full min-w-max border-separate border-spacing-0 text-left text-sm">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 bg-white px-3 py-2 text-xs font-semibold text-ink-50">學員</th>
                {columns.map((c) => (
                  <th key={c.id} scope="col" className={`min-w-[132px] px-2 py-2 align-bottom ${focus?.id === c.id ? 'bg-slate-50' : ''}`}>
                    <button type="button" onClick={() => onSelectStage?.(selectedStageId === c.id ? null : c.id)} aria-pressed={selectedStageId === c.id} className="block w-full text-left">
                      <span className="block text-xs font-bold text-ink-800">{c.name}</span>
                      <span className="block text-xs font-normal leading-snug text-ink-50">{md(c.endDate)} 截止</span>
                      <span className="block text-xs font-semibold text-ink-800" data-testid={`col-summary-${c.id}`}>{columnSummary(c)}</span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.userId} className="border-t border-slate-100">
                  <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2 font-normal">
                    <button type="button" onClick={() => setOpenUser(r.userId)} className="block text-left" data-testid={`row-${r.userId}`}>
                      <span className="block max-w-[10rem] truncate font-semibold text-ink-800 underline-offset-2 hover:underline">{r.name}</span>
                      <LightChip light={r.light} />
                    </button>
                  </th>
                  {columns.map((c) => <td key={c.id} className={`px-2 py-2 ${focus?.id === c.id ? 'bg-slate-50' : ''}`}><Cell state={r.cells[c.id]} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs leading-snug text-ink-50">斜紋格表示只看班級人數，不顯示個人是否完成（目標設定、追蹤問卷、嚴格隱私題庫的他評）。「上課」目前沒有出席紀錄，顯示未記錄。</p>

      {openRow && (
        <PersonPanel
          row={openRow} columns={columns}
          memberIndex={memberRows.findIndex((m) => m.userId === openRow.userId)}
          mailConfigured={mailConfigured}
          onClose={() => setOpenUser(null)}
          onOpenMember={onOpenMember} onPlanSession={onPlanSession} showToast={showToast}
        />
      )}
    </section>
  );
}
