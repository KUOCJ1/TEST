import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../auth/useAuth';

/**
 * 沒有權限的人打開 /coach 或 /admin 時，說清楚「為什麼進不去、目前登入的是誰、怎麼換」，
 * 不要默默導回首頁（Sprint B4-1）。權限判斷仍由伺服器負責，這裡只是說明畫面。
 */
export default function NeedRoleNotice({ area }) {
  const { user, logout } = useAuth();
  const need = area === 'admin' ? '管理員' : '教練（或管理員）';
  const who = user ? `${user.name || '（未填姓名）'}${user.email ? `（${user.email}）` : ''}` : '';
  return (
    <section className="mx-auto max-w-lg px-4 py-10" aria-labelledby="need-role-title">
      <div className="panel text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-brass-500" aria-hidden="true" />
        <h1 id="need-role-title" className="mt-3 text-lg font-semibold text-slate-800">這個頁面需要{need}權限</h1>
        <p className="mt-2 text-sm text-slate-600" role="status">
          目前登入的是 <strong className="font-semibold text-slate-700">{who}</strong>，這個帳號沒有開通{need}權限。
        </p>
        <p className="mt-1 text-xs text-slate-500">如果你應該有權限，請改用教練或管理員的帳號登入；帳號權限由管理員開通。</p>
        <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
          <button type="button" className="btn-primary min-h-[44px]" onClick={() => logout()}>切換帳號</button>
          <Link to="/home" className="btn-secondary inline-flex min-h-[44px] items-center justify-center">回到我的首頁</Link>
        </div>
      </div>
    </section>
  );
}
