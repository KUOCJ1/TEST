import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { AuthContext } from './useAuth';
import { readJSON, writeJSON, clearPersonalLocalData } from '../utils/storage';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  // 初次載入時嘗試以既有 cookie 還原登入狀態。
  useEffect(() => {
    let active = true;
    api
      .session()
      .then((u) => active && setUser(u))
      .catch(() => active && setUser(null))
      .finally(() => active && setReady(true));
    return () => {
      active = false;
    };
  }, []);

  const register = useCallback(async (payload) => {
    const { user: u, joinedGroup } = await api.register(payload);
    setUser(u);
    return { user: u, joinedGroup: joinedGroup ?? null };
  }, []);

  const login = useCallback(async (payload) => {
    const { user: u, joinedGroup, inviteError } = await api.login(payload);
    setUser(u);
    // inviteError：帶邀請碼登入時邀請有問題（過期、Email 不符…）。登入本身成功，原因交給呼叫端顯示。
    return { user: u, joinedGroup: joinedGroup ?? null, inviteError: inviteError ?? null };
  }, []);

  // Google 登入（Sprint 52）：回傳與 login 相同的結構，另外帶 created（第一次用 Google 註冊）。
  const loginWithGoogle = useCallback(async (payload) => {
    const res = await api.googleLogin(payload);
    // 新的 Google 使用者：伺服器還沒建帳號，要先同意政策（前端顯示同意畫面後再送一次）。
    if (res?.signupRequired) return { signupRequired: true, email: res.email, name: res.name };
    const { user: u, joinedGroup, inviteError, created, linkedExisting } = res;
    setUser(u);
    return { user: u, joinedGroup: joinedGroup ?? null, inviteError: inviteError ?? null, created: Boolean(created), linkedExisting: Boolean(linkedExisting) };
  }, []);

  // 點了 Email 登入連結：驗證權杖、建立（或登入）帳號。
  const loginWithEntryLink = useCallback(async (token) => {
    const res = await api.verifyEntryLink(token);
    setUser(res.user);
    return { user: res.user, created: Boolean(res.created) };
  }, []);

  // 第一次登入的會員資料（含政策同意）。
  const completeOnboarding = useCallback(async (payload) => {
    const u = await api.completeOnboarding(payload);
    setUser(u);
    return u;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      clearPersonalLocalData();
      setUser(null);
    }
  }, []);

  const acceptPolicy = useCallback(async () => {
    const u = await api.acceptPolicy();
    setUser(u);
    return u;
  }, []);

  // 自助刪除帳號（Sprint 39）：申請後 user.deletionScheduledFor 有值，App 顯示等待畫面；取消就回到平常。
  const requestDeletion = useCallback(async (password) => {
    const u = await api.requestDeletion(password);
    setUser(u);
    return u;
  }, []);
  const cancelDeletion = useCallback(async () => {
    const u = await api.cancelDeletion();
    setUser(u);
    return u;
  }, []);

  const setCompassManagerShare = useCallback(async (granted) => {
    const u = await api.setCompassManagerShare(granted);
    setUser(u);
    return u;
  }, []);

  // 重新讀取目前的帳號狀態（例如信箱驗證完成、試用轉正之後）。
  const refreshUser = useCallback(async () => {
    const u = await api.session();
    setUser(u);
    return u;
  }, []);

  const updateProfile = useCallback(async (payload) => {
    const u = await api.updateProfile(payload);
    setUser(u);
    return u;
  }, []);

  // 套用深色模式偏好（並在未登入時沿用上次設定）。
  useEffect(() => {
    // localStorage 在部分隱私模式／封鎖網站資料時會丟例外，這裡用安全包裝，避免整個 App 白屏。
    const dark = user?.preferences?.darkMode ?? String(readJSON('aiassess_dark', '0')) === '1';
    document.documentElement.classList.toggle('dark', Boolean(dark));
    if (user) writeJSON('aiassess_dark', dark ? '1' : '0');
  }, [user]);

  // 字級偏好：標準／大／特大。未登入時沿用上次設定；寫在 <html data-font-scale>，index.css 依此放大 rem 基準。
  useEffect(() => {
    const pref = user?.preferences?.fontScale ?? readJSON('aiassess_font_scale', 'normal');
    const scale = ['normal', 'large', 'xl'].includes(pref) ? pref : 'normal';
    document.documentElement.dataset.fontScale = scale;
    if (user) writeJSON('aiassess_font_scale', scale);
  }, [user]);

  const value = useMemo(
    () => ({
      user,
      ready,
      isAdmin: user?.role === 'admin',
      isCoach: user?.role === 'coach' || user?.role === 'admin',
      register,
      login,
      loginWithGoogle,
      loginWithEntryLink,
      completeOnboarding,
      logout,
      updateProfile,
      refreshUser,
      acceptPolicy,
      setCompassManagerShare,
      requestDeletion,
      cancelDeletion,
    }),
    [user, ready, register, login, loginWithGoogle, loginWithEntryLink, completeOnboarding, logout, updateProfile, refreshUser, acceptPolicy, setCompassManagerShare, requestDeletion, cancelDeletion],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
