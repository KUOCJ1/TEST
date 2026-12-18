import { useEffect, useRef, useState } from 'react';

// Google Identity Services 的登入按鈕（Sprint 52）。腳本只在登入頁、且有設定 Client ID 時才載入。
// 拿到 credential（Google 簽發的 ID token）交給 onCredential，由伺服器驗證。
const SRC = 'https://accounts.google.com/gsi/client';
let loading = null;
function loadGis() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = SRC; s.async = true; s.defer = true;
      s.onload = () => resolve(); s.onerror = () => { loading = null; reject(new Error('無法載入 Google 登入')); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

export default function GoogleSignInButton({ clientId, onCredential, text = 'continue_with' }) {
  const ref = useRef(null);
  const cb = useRef(onCredential);
  const [failed, setFailed] = useState(false);
  useEffect(() => { cb.current = onCredential; }, [onCredential]);
  useEffect(() => {
    let alive = true;
    loadGis().then(() => {
      if (!alive || !ref.current) return;
      window.google.accounts.id.initialize({ client_id: clientId, callback: (r) => cb.current?.(r.credential), ux_mode: 'popup', locale: 'zh-TW' });
      window.google.accounts.id.renderButton(ref.current, { theme: 'outline', size: 'large', text, shape: 'pill', width: Math.min(360, ref.current.offsetWidth || 320) });
    }).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [clientId, text]);
  if (failed) return <p className="text-center text-sm text-slate-500">Google 登入暫時無法使用，請改用下方的 Email 登入。</p>;
  return <div ref={ref} className="flex min-h-[44px] justify-center" data-testid="google-signin" />;
}
