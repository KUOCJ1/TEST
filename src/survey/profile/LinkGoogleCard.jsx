import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import GoogleSignInButton from '../auth/GoogleSignInButton';

// 個人設定：把 Google 帳號連到目前的平台帳號（Sprint 52-B）。Google 帳號的 Email 必須和平台帳號相同。
// 信箱沒驗證過的舊帳號不能在登入頁直接用 Google 登入（防接管），要先用密碼登入、在這裡連結。
export default function LinkGoogleCard() {
  const { user, refreshUser } = useAuth();
  const [clientId, setClientId] = useState(null);
  const [msg, setMsg] = useState({ type: '', text: '' });
  useEffect(() => {
    let alive = true;
    Promise.resolve().then(() => api.authProviders?.()).then((d) => { if (alive) setClientId(d?.googleClientId ?? null); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  if (!clientId || user?.googleLinked) return null;
  const link = async (credential) => {
    setMsg({ type: '', text: '' });
    try {
      await api.linkGoogle(credential);
      await refreshUser();
    } catch (e) {
      setMsg({ type: 'err', text: e.message || '連結失敗，請再試一次' });
    }
  };
  return (
    <section aria-labelledby="link-google-title" className="rounded-2xl bg-white px-5 py-5 shadow-sm ring-1 ring-paper-300">
      <h3 id="link-google-title" className="text-base font-bold text-slate-800">連結 Google 帳號</h3>
      <p className="mt-0.5 text-sm text-slate-500">連結後可以用「使用 Google 帳號繼續」登入，不用輸入密碼。請用 Email 是 {user?.email} 的 Google 帳號。</p>
      <div className="mt-3"><GoogleSignInButton clientId={clientId} onCredential={link} text="signin_with" /></div>
      {msg.text && <p role="alert" className="mt-2 text-sm text-red-600">{msg.text}</p>}
    </section>
  );
}
