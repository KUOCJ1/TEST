import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { MARKETING_LINKS } from './links';

/**
 * 行銷頁共用導覽列：登入前後都會用到（登入後的 CTA 改為「前往我的評量」），
 * 讓 /about、/how-it-works、/showcase、/faq 之間可以互相跳轉。
 * 手機（md 以下）有漢堡選單（Sprint 53-B）：原本窄螢幕完全沒有導覽連結。
 * `onEnter(mode)`：'login'＝登入平台、'register'＝開始使用。
 * `enterOnMobile={false}`：手機不顯示頂部的「登入平台」（首頁底部已有固定的登入／開始使用，小螢幕不重複）；
 * 沒有底部按鈕的其他行銷頁維持顯示，選單裡也有登入／開始使用。
 */
export default function MarketingNav({ loggedIn = false, onEnter, enterOnMobile = true }) {
  // 選單記著「在哪個網址打開的」：換頁後自然收起，不必在 effect 裡重設狀態。
  const { pathname } = useLocation();
  const [openAt, setOpenAt] = useState(null);
  const open = openAt === pathname;
  const setOpen = (v) => setOpenAt(v ? pathname : null);
  const buttonRef = useRef(null);
  // Esc 收起並把焦點還給按鈕。
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { setOpenAt(null); buttonRef.current?.focus(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <nav aria-label="主要導覽" className="sticky top-0 z-30 border-b border-ink-700/10 bg-paper-100/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6 md:py-5">
        {/* 已登入時名稱回到「我的評量」（"/" 對已登入的人是 AppShell，可能直接導進預設評量）；未登入回首頁。 */}
        <Link to={loggedIn ? '/home' : '/'} className="tap flex shrink-0 items-center gap-3">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-7 w-7" />
          <span className="font-serif text-lg font-semibold tracking-tight text-ink-700">
            榕光評測
          </span>
        </Link>

        <div className="hidden items-center gap-7 md:flex">
          {MARKETING_LINKS.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              className={({ isActive }) =>
                `text-sm font-medium transition-colors ${
                  isActive ? 'text-ink-700' : 'text-ink-100 hover:text-ink-700'
                }`
              }
            >
              {l.label}
            </NavLink>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {loggedIn ? (
            <Link to="/home" className="btn-primary shrink-0 px-5 py-2 text-sm">
              前往我的評量
            </Link>
          ) : (
            <button type="button" onClick={() => onEnter?.('login')} className={`btn-primary shrink-0 px-5 py-2 text-sm ${enterOnMobile ? '' : 'hidden md:inline-flex'}`}>
              登入平台
            </button>
          )}
          <button
            ref={buttonRef}
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-controls="marketing-menu"
            aria-label={open ? '關閉選單' : '開啟選單'}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[color:var(--border-strong)] text-ink-700 md:hidden"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
        </div>
      </div>

      {open && (
        <div id="marketing-menu" className="border-t border-ink-700/10 bg-paper-100 px-4 pb-4 pt-2 md:hidden">
          <ul>
            {MARKETING_LINKS.map((l) => (
              <li key={l.to}>
                <NavLink
                  to={l.to}
                  className={({ isActive }) => `flex min-h-[48px] items-center border-b border-ink-700/10 text-base font-medium ${isActive ? 'text-ink-700' : 'text-ink-100'}`}
                >
                  {l.label}
                </NavLink>
              </li>
            ))}
          </ul>
          {!loggedIn && (
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button type="button" onClick={() => onEnter?.('login')} className="min-h-[48px] rounded-full border border-[color:var(--border-strong)] px-4 text-base font-semibold text-ink-700">登入</button>
              <button type="button" onClick={() => onEnter?.('register')} className="btn-primary min-h-[48px] px-4 text-base">開始使用</button>
            </div>
          )}
        </div>
      )}
    </nav>
  );
}
