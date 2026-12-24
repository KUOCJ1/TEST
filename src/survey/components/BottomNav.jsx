import { useEffect, useRef, useState } from 'react';
import { Ellipsis } from 'lucide-react';
import { navLabel } from '../utils/navBadges';
import { splitForBottomNav } from '../navModel';
import NavBadge from './NavBadge';

const itemClass = (active) => `flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 py-2 text-xs font-semibold transition-colors ${active ? 'text-ink-700' : 'text-slate-500 hover:text-slate-700'}`;
const pill = (active) => `relative flex items-center justify-center rounded-full px-4 py-1 transition-colors ${active ? 'bg-ink-700/10' : ''}`;

/** 手機底部導覽：目前工作區的功能，最多 5 項；放不下的收進「更多」。 */
export default function BottomNav({ workspace, activeId, badges = {}, onNavigate }) {
  const { shown, more } = splitForBottomNav(workspace.items);
  const [open, setOpen] = useState(false);
  const moreRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); moreRef.current?.focus(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const go = (path) => { setOpen(false); onNavigate(path); };
  const inMore = more.find((t) => t.id === activeId);
  return (
    <>
      {open && <div aria-hidden="true" onClick={() => setOpen(false)} className="fixed inset-0 z-[55] bg-slate-900/30 sm:hidden print:hidden" />}
      <nav aria-label="主要導覽" className={`fixed inset-x-0 bottom-0 ${open ? 'z-[60]' : 'z-40'} border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden print:hidden`}>
        {open && (
          <ul id="bottom-nav-more" aria-label="更多功能" className="absolute inset-x-0 bottom-full grid grid-cols-2 gap-2 rounded-t-2xl border-t border-slate-200 bg-white p-4 shadow-lg">
            {more.map((t) => (
              <li key={t.id}>
                <button type="button" aria-current={t.id === activeId ? 'page' : undefined} onClick={() => go(t.path)}
                  className={`flex min-h-[48px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-sm font-semibold ${t.id === activeId ? 'bg-ink-700/10 text-ink-700' : 'bg-slate-50 text-slate-700'}`}>
                  <t.Icon className="h-5 w-5 shrink-0" aria-hidden="true" /> {t.label}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-stretch justify-around">
          {shown.map((t) => {
            const active = t.id === activeId;
            return (
              <button key={t.id} type="button" aria-current={active ? 'page' : undefined} aria-label={navLabel(t.label, badges[t.id])} title={t.hint} onClick={() => go(t.path)} className={itemClass(active)}>
                <span className={pill(active)}>
                  <t.Icon className={`h-5 w-5 ${active ? 'stroke-[2.5]' : ''}`} aria-hidden="true" />
                  <NavBadge count={badges[t.id]} className="right-1 -top-1" />
                </span>
                {t.shortLabel}
              </button>
            );
          })}
          {more.length > 0 && (
            <button ref={moreRef} type="button" aria-expanded={open} aria-controls="bottom-nav-more" aria-label={inMore ? `更多，目前在${inMore.label}` : '更多'} onClick={() => setOpen((v) => !v)} className={itemClass(Boolean(inMore) || open)}>
              <span className={pill(Boolean(inMore) || open)}><Ellipsis className="h-5 w-5" aria-hidden="true" /></span>
              更多
            </button>
          )}
        </div>
      </nav>
    </>
  );
}
