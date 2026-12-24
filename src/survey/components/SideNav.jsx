import { Link } from 'react-router-dom';
import { navLabel } from '../utils/navBadges';
import NavBadge from './NavBadge';
import WorkspaceSwitch from './WorkspaceSwitch';

/**
 * 左側導覽：桌機（lg 以上）是完整側欄；平板（sm～lg）是窄欄，圖示在上、短標籤在下。手機用 BottomNav。
 * 只列目前工作區的功能（navModel.js），不再把學員、教練、管理的功能疊在同一條。
 */
export default function SideNav({ workspaces, workspace, activeId, badges = {}, learnBadge = 0, onNavigate, logoSrc }) {
  return (
    <aside className="brand-block fixed inset-y-0 left-0 z-20 hidden w-20 flex-col px-1.5 py-3 sm:flex lg:w-60 lg:px-3 lg:py-5 print:hidden" style={{ color: '#f7f5ef' }}>
      <Link to="/home" aria-label="回到我的評量" title="回到我的評量" className="mb-3 flex min-h-[44px] items-center justify-center gap-2.5 rounded-md px-2 py-1 text-lg font-bold text-white lg:mb-4 lg:justify-start">
        <img src={logoSrc} alt="" className="h-8 w-8" />
        <span className="hidden lg:inline">榕光評測</span>
      </Link>
      <WorkspaceSwitch dark workspaces={workspaces} currentId={workspace.id} learnBadge={learnBadge} onNavigate={onNavigate} className="mb-4 hidden lg:flex" />
      <nav aria-label="側邊導覽" className="flex flex-1 flex-col gap-1 overflow-y-auto">
        {workspace.items.map((t) => {
          const active = t.id === activeId;
          return (
            <button
              key={t.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              aria-label={navLabel(t.label, badges[t.id])}
              title={t.hint}
              onClick={() => onNavigate(t.path)}
              className="flex min-h-[56px] w-full shrink-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-1.5 text-xs font-medium transition-colors lg:min-h-[44px] lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:py-2.5 lg:text-left lg:text-[15px]"
              style={active ? { background: 'rgba(212,162,76,.22)', color: '#ffffff' } : undefined}
            >
              <span className="relative">
                <t.Icon className="h-5 w-5 shrink-0" style={{ color: active ? '#d4a24c' : undefined }} aria-hidden="true" />
                <NavBadge count={badges[t.id]} className="-right-3.5 -top-2 !ring-0 lg:hidden" />
              </span>
              <span className="lg:hidden">{t.shortLabel}</span>
              <span className="hidden flex-1 lg:inline">{t.label}</span>
              {/* 桌機：數字放在列尾，不壓到文字 */}
              <span className="relative hidden h-5 w-5 lg:block"><NavBadge count={badges[t.id]} className="right-0 top-0 !ring-0" /></span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
