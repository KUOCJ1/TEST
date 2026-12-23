import { describe, it, expect } from 'vitest';
import { reportableUrl, initAnalytics, GA_ID, GA_HOSTS } from '../survey/utils/gaTracking';

const O = 'https://assess.rong-rise.com';

describe('GA4：帶代碼的網址一律不回報', () => {
  it.each([
    '/?reset=abc123', '/company-check?link=tok', '/join/ABCD1234', '/join/ABCD123456', '/?join=ABCD1234', '/register?invite=ABCD123456',
    '/?verify=tok', '/?compare=xyz', '/?pulse=12', '/reset/tok', '/home/u_12345', '/guide/ABCD1234', '/welcome#access_token=x', '/unknown-page',
    '/login?utm_source=line&token=x',
  ])('%s', (path) => expect(reportableUrl(O + path)).toBeNull());

  it.each(['/', '/welcome', '/guide/ai-course-post', '/analysis/disc', '/admin?tab=groups', '/company-check?utm_source=line&utm_campaign=ai'])(
    '%s 照實回報',
    (path) => expect(reportableUrl(O + path)).toBe(O + path),
  );
});

function fakeWindow(href) {
  const scripts = [];
  const listeners = {};
  const win = {
    location: new URL(href),
    document: { referrer: 'https://mail.example.com/inbox?x=secret', createElement: () => ({}), head: { appendChild: (s) => scripts.push(s) } },
    addEventListener: (type, fn) => { listeners[type] = fn; },
  };
  const go = (_s, _t, url) => { if (url != null) win.location = new URL(url, win.location.href); };
  win.history = { pushState: go, replaceState: go };
  return { win, scripts, listeners };
}
const events = (win) => (win.dataLayer ?? []).map((a) => [...a]).filter((a) => a[0] === 'event').map((a) => a[2].page_location);

describe('GA4 載入與換頁', () => {
  it('正式網域以外不載入', () => {
    const { win, scripts } = fakeWindow('http://localhost:5173/welcome');
    initAnalytics({ win });
    expect(scripts).toHaveLength(0);
    expect(GA_HOSTS).toEqual(['assess.rong-rise.com']);
  });

  it('帶代碼的網址開站：不載入；代碼清掉後才載入，全程不出現代碼', () => {
    const { win, scripts } = fakeWindow(`${O}/?reset=SECRET`);
    initAnalytics({ win });
    expect(scripts).toHaveLength(0);
    expect(win[`ga-disable-${GA_ID}`]).toBe(true);
    win.history.replaceState({}, '', '/login');
    expect(scripts).toHaveLength(1);
    expect(events(win)).toEqual([`${O}/login`]);
    expect(JSON.stringify(win.dataLayer.map((a) => [...a]))).not.toMatch(/SECRET|secret/);
  });

  it('換到邀請碼網址時停用，換回一般頁面恢復；返回鍵也一樣', () => {
    const { win, listeners } = fakeWindow(`${O}/welcome`);
    initAnalytics({ win });
    win.history.pushState({}, '', '/join/ABCD1234');
    expect(win[`ga-disable-${GA_ID}`]).toBe(true);
    win.history.pushState({}, '', '/home');
    expect(win[`ga-disable-${GA_ID}`]).toBe(false);
    win.location = new URL(`${O}/join/ABCD1234`);
    listeners.popstate();
    expect(win[`ga-disable-${GA_ID}`]).toBe(true);
    expect(events(win)).toEqual([`${O}/welcome`, `${O}/home`]);
  });
});
