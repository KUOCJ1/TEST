// Google Analytics 4（與公司官網共用同一個資源，用網域區分流量）。
//
// 這個平台有些網址本身就是通行證（?reset= 重設密碼、?link= 免密碼登入、/join/邀請碼…），
// 所以規則是白名單：只有「本來就沒有任何代碼」的網址才載入／啟用 GA；其他網址一律用 GA 官方的
// 停用旗標擋掉所有傳送（含 GA 自動收集的事件）。回報的內容只有路徑與行銷活動參數，不送姓名、Email、分數。
// CSP 不允許內嵌 <script>，所以初始化寫在這裡，不要放回 index.html。

export const GA_ID = 'G-E4PL80M0BL';
export const GA_HOSTS = ['assess.rong-rise.com'];

// 可以照實回報的路徑。新增頁面沒列在這裡，結果是「不統計」，不會外洩。
const PAGES = [
  'welcome', 'about', 'how-it-works', 'showcase', 'faq', 'privacy', 'terms', 'framework', 'ai-check', 'company-check',
  'login', 'register', 'forgot-password', 'start', 'home', 'coach', 'admin', 'learning', 'profile', 'company-maturity', 'my-data',
];
// 這些頁面後面可以帶一段「評量代號」（例如 /guide/disc）。
const PAGES_WITH_ASSESSMENT = ['guide', 'analysis', '360', 'survey', 'rater-setup'];
const ASSESSMENT_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// 只有這些查詢參數不帶任何代碼。
const SAFE_PARAM = /^(utm_[a-z_]+|gclid|fbclid|tab|followup)$/;

/** 網址可以回報就回傳整理過的網址字串，否則回 null。 */
export function reportableUrl(href) {
  let url;
  try { url = new URL(href); } catch { return null; }
  const [first = '', second, ...rest] = url.pathname.split('/').filter(Boolean);
  const pathOk = first === ''
    || (PAGES.includes(first) && second === undefined)
    || (PAGES_WITH_ASSESSMENT.includes(first) && rest.length === 0 && (second === undefined || (second.length <= 40 && ASSESSMENT_ID.test(second))));
  if (!pathOk || url.hash.includes('=') || [...url.searchParams.keys()].some((k) => !SAFE_PARAM.test(k))) return null;
  return `${url.origin}${url.pathname}${url.search}`;
}

const originOf = (href) => { try { return href ? `${new URL(href).origin}/` : ''; } catch { return ''; } };

export function initAnalytics({ win = window, hosts = GA_HOSTS } = {}) {
  if (!hosts.includes(win.location.hostname)) return;
  let loaded = false;
  let last = null;
  const disable = (off) => { win[`ga-disable-${GA_ID}`] = off; };
  // gtag 認的是 arguments 物件，不能換成陣列。
  function gtag() { win.dataLayer.push(arguments); }

  const apply = () => {
    const location = reportableUrl(win.location.href);
    disable(!location);
    if (!location || location === last) return;
    const page = { page_location: location, page_title: win.location.pathname, page_referrer: last ?? originOf(win.document.referrer) };
    last = location;
    if (!loaded) {
      loaded = true;
      win.dataLayer = win.dataLayer || [];
      const script = win.document.createElement('script');
      script.async = true;
      script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
      win.document.head.appendChild(script);
      gtag('js', new Date());
      gtag('config', GA_ID, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false, ...page });
    } else {
      gtag('set', page);
    }
    gtag('event', 'page_view', page);
  };

  for (const name of ['pushState', 'replaceState']) {
    const original = win.history[name];
    win.history[name] = function patched(state, title, url) {
      // 要換到帶代碼的網址時，先停用再換，任何監聽換頁的程式都看不到它。
      if (url != null && !reportableUrl(new URL(url, win.location.href).href)) disable(true);
      const result = original.apply(this, arguments);
      apply();
      return result;
    };
  }
  win.addEventListener('popstate', apply);
  apply();
}
