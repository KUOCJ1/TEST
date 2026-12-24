import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { badgeText } from '../utils/navBadges';

/**
 * 桌機（lg 以上）左側固定導覽（榕光 D4）：取代頂部分頁列——功能一多（學員 4 ＋ 教練 ＋ 管理）頂部列
 * 會擠、會折行；左側欄依角色分組，之後加功能不會擠。手機仍是底部導覽，平板（sm～lg）仍是頁首分頁列。
 * 項目用 <button>（名稱＝分頁文字），與頁首分頁列的可及名稱一致。
 */
const GROUPS = [
  { label: '學習者', ids: ['home', 'analysis', '360', 'learning'] },
  { label: '主管', ids: ['team'] },
  { label: '教練', ids: ['coach', 'engagement'] },
  { label: '管理', ids: ['admin'] },
];

export default function SideNav({ tabs, badges = {}, isTabActive, onNavigate, logoSrc, currentPath = '' }) {
  return (
    <aside
      className="brand-block fixed inset-y-0 left-0 z-20 hidden w-60 flex-col px-3 py-5 lg:flex print:hidden"
      style={{ color: '#f7f5ef' }}
    >
      <Link to="/home" aria-label="回到我的評量" title="回到我的評量" className="mb-5 flex items-center gap-2.5 rounded-md px-2 py-1 text-lg font-bold text-white">
        <img src={logoSrc} alt="" className="h-8 w-8" />
        榕光評測
      </Link>
      <nav aria-label="側邊導覽" className="flex flex-1 flex-col gap-1 overflow-y-auto">
        {GROUPS.map((g) => {
          const items = g.ids.map((id) => tabs.find((t) => t.id === id)).filter(Boolean);
          if (items.length === 0) return null;
          return (
            <div key={g.label} className="mb-3">
              <p className="px-3 pb-1 pt-2 text-xs font-semibold tracking-wide" style={{ color: '#c5cec9' }}>{g.label}</p>
              {items.map((t) => {
                // 有子頁面的項目（教練後台、管理後台）：停在子頁面時只標示子項目；子項目只在進到那一區才展開。
                const active = t.children ? currentPath === t.path : isTabActive(t.path);
                return (
                  <div key={t.id}>
                  <button
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    title={t.hint}
                    onClick={() => onNavigate(t.path)}
                    className="flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[15px] font-medium transition-colors"
                    style={active ? { background: 'rgba(212,162,76,.22)', color: '#ffffff' } : undefined}
                  >
                    <t.Icon className="h-5 w-5 shrink-0" style={{ color: active ? '#d4a24c' : undefined }} aria-hidden="true" />
                    <span className="flex-1">{t.label}</span>
                    {badges[t.id] > 0 && (
                      <span className="rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: '#c3da61', color: '#101f2d' }}>
                        <span aria-hidden="true">{badgeText(badges[t.id])}</span>
                        <span className="sr-only">，{badges[t.id]} 項待辦</span>
                      </span>
                    )}
                  </button>
                  {isTabActive(t.path) && t.children?.map((c) => {
                    const on = currentPath === c.path;
                    return (
                      <Fragment key={c.path}>
                      {c.group && <p className="pb-0.5 pl-11 pt-2 text-xs font-semibold" style={{ color: '#9fada6' }}>{c.group}</p>}
                      <button type="button" aria-current={on ? 'page' : undefined} onClick={() => onNavigate(c.path)}
                        className="flex min-h-[44px] w-full items-center rounded-lg py-2 pl-11 pr-3 text-left text-sm font-medium transition-colors"
                        style={on ? { background: 'rgba(212,162,76,.22)', color: '#ffffff' } : { color: '#d9dfdb' }}>
                        {c.label}
                      </button>
                      </Fragment>
                    );
                  })}
                  </div>
                );
              })}
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
