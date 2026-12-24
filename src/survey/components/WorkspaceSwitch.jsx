import { badgeText } from '../utils/navBadges';

/**
 * 工作區切換（學習／教練／管理）：只有一種身分的人不顯示。
 * 用分段按鈕而不是下拉，一眼看得到有哪些工作區，一步就能切換。
 * dark＝放在深色側欄（桌機）；預設放在淺色頁首（手機、平板）。
 */
export default function WorkspaceSwitch({ workspaces, currentId, learnBadge = 0, onNavigate, dark = false, className = '' }) {
  if (workspaces.length < 2) return null;
  return (
    <nav aria-label="切換工作區" className={`gap-1 rounded-lg p-1 ${dark ? '' : 'bg-slate-100'} ${className}`} style={dark ? { background: 'rgba(0,0,0,.22)' } : undefined}>
      {workspaces.map((w) => {
        const on = w.id === currentId;
        const badge = w.id === 'learn' && !on ? learnBadge : 0;
        const tone = dark ? '' : on ? 'bg-white text-ink-700 shadow-sm' : 'text-slate-500 hover:text-slate-700';
        return (
          <button key={w.id} type="button" aria-current={on ? 'true' : undefined} onClick={() => onNavigate(w.path)}
            aria-label={`${w.id === 'learn' ? '學習工作區' : `${w.label}後台`}${badge > 0 ? `，${badge} 項待辦` : ''}`}
            className={`flex min-h-[44px] min-w-[3.25rem] flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-md px-2 text-sm font-semibold transition-colors ${tone}`}
            style={dark ? (on ? { background: '#f7f5ef', color: '#17402f' } : { color: '#d9dfdb' }) : undefined}>
            {w.label}
            {badge > 0 && <span aria-hidden="true" className="rounded-full px-1.5 text-xs font-bold" style={{ background: '#c3da61', color: '#101f2d' }}>{badgeText(badge)}</span>}
          </button>
        );
      })}
    </nav>
  );
}
