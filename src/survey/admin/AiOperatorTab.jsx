import { useCallback, useEffect, useState } from 'react';
import { KeyRound, ShieldCheck, Copy, Check } from 'lucide-react';
import { api } from '../api/client';
import { formatDate, copyToClipboard } from '../utils/format';
import LoadingState from '../components/LoadingState';

// 「AI 營運員」：讓 Claude 透過專用金鑰代管建班、設定與匯出（設計見 docs/AI_OPERATOR_API.md）。
// 這裡只做三件事：管金鑰（產生、撤銷）、核准或拒絕「需確認」的操作、看最近活動。
// 金鑰明文只在產生當下顯示一次，之後任何地方都查不到。

const STATUS = {
  active: { label: '使用中', cls: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  expired: { label: '已過期', cls: 'bg-slate-100 text-slate-600 ring-slate-200' },
  revoked: { label: '已撤銷', cls: 'bg-slate-100 text-slate-600 ring-slate-200' },
};
const APPROVAL_STATUS = {
  pending: '等待核准', done: '已執行', rejected: '已拒絕', expired: '已過期', failed: '未執行', running: '執行中',
};
const stamp = (iso) => (iso ? formatDate(iso) : '—'); // formatDate 已含時分

function NewKeyForm({ info, onCreated }) {
  const [name, setName] = useState('');
  const [ttl, setTtl] = useState(String(info.limits.defaultTtlDays));
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const full = info.keys.filter((k) => k.status === 'active').length >= info.limits.maxActive;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const r = await api.operatorCreateKey({ name: name.trim(), ttlDays: Number(ttl), totpCode: code.trim() });
      setName(''); setCode('');
      onCreated(r);
    } catch (err) {
      setError(err.message || '產生失敗');
    } finally {
      setBusy(false);
    }
  };

  if (!info.totpEnabled) {
    return (
      <p role="note" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        要產生金鑰，管理員帳號必須先啟用兩步驟驗證。請到「個人設定 → 兩步驟驗證」啟用後再回來。
      </p>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-slate-200 bg-white px-4 py-4">
      <h3 className="font-bold text-slate-800">產生新金鑰</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-sm text-slate-600">名稱
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required placeholder="例如：Claude 營運" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-base" />
        </label>
        <label className="block text-sm text-slate-600">有效天數（最長 {info.limits.maxTtlDays}）
          <input type="number" min={1} max={info.limits.maxTtlDays} value={ttl} onChange={(e) => setTtl(e.target.value)} required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-base" />
        </label>
        <label className="block text-sm text-slate-600">驗證 App 的 6 位數驗證碼
          <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-base tracking-widest" />
        </label>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button type="submit" aria-busy={busy} disabled={busy || full} className="btn-primary min-h-[44px] disabled:opacity-50">{busy ? '產生中…' : '產生金鑰'}</button>
      {full && <p className="text-xs text-slate-500">同時有效的金鑰最多 {info.limits.maxActive} 把，請先撤銷不用的。</p>}
    </form>
  );
}

function TokenReveal({ result, onClose }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { if (await copyToClipboard(result.token)) { setCopied(true); setTimeout(() => setCopied(false), 2500); } };
  return (
    <div role="alertdialog" aria-label="新金鑰" className="space-y-3 rounded-xl border-2 border-brass-300 bg-brass-50 px-4 py-4">
      <p className="flex items-center gap-2 font-bold text-slate-900"><KeyRound className="h-4 w-4 text-brass-600" aria-hidden="true" />金鑰「{result.key.name}」已產生</p>
      <p className="text-sm text-slate-700"><strong>只會顯示這一次。</strong>關閉後就查不到了，請立即複製。不要貼到對話、文件或程式碼裡；交給 Claude 時請用環境的「網路機密」表單（見說明文件）。</p>
      <p className="break-all rounded-lg bg-white px-3 py-2 font-mono text-sm text-slate-800" data-testid="operator-token">{result.token}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={copy} className="btn-primary min-h-[44px]">{copied ? <><Check className="mr-1 inline h-4 w-4" aria-hidden="true" />已複製</> : <><Copy className="mr-1 inline h-4 w-4" aria-hidden="true" />複製金鑰</>}</button>
        <button type="button" onClick={onClose} className="btn-secondary min-h-[44px]">我已存好，關閉</button>
      </div>
    </div>
  );
}

export default function AiOperatorTab() {
  const [info, setInfo] = useState(null);
  const [approvals, setApprovals] = useState(null);
  const [activity, setActivity] = useState(null);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(() => Promise.all([api.operatorKeys(), api.operatorApprovals(), api.operatorActivity()])
    .then(([k, a, act]) => { setInfo(k); setApprovals(a); setActivity(act); setError(''); })
    .catch((e) => setError(e.message || '載入失敗')), []);
  useEffect(() => { load(); }, [load]);

  const revoke = async (k) => {
    if (!window.confirm(`撤銷金鑰「${k.name}」？撤銷後立即失效，無法復原。`)) return;
    setBusyId(k.id);
    try { await api.operatorRevokeKey(k.id); setNotice(`金鑰「${k.name}」已撤銷。`); await load(); } catch (e) { setError(e.message || '撤銷失敗'); } finally { setBusyId(''); }
  };
  const decide = async (a, approve) => {
    if (approve && !window.confirm(`核准後會立即執行：\n${a.summary}`)) return;
    setBusyId(a.id);
    try {
      if (approve) await api.operatorApprove(a.id); else await api.operatorReject(a.id);
      setNotice(approve ? '已核准並執行。' : '已拒絕。');
    } catch (e) { setNotice(''); setError(e.message || '處理失敗'); } finally { setBusyId(''); await load(); }
  };

  if (error && !info) return <p role="alert" className="text-sm text-red-700">{error}</p>;
  if (!info || !approvals || !activity) return <LoadingState />;
  const pending = approvals.approvals.filter((a) => a.status === 'pending');
  const history = approvals.approvals.filter((a) => a.status !== 'pending').slice(0, 10);

  return (
    <section aria-label="AI 營運員" className="space-y-6">
      <div className={`rounded-xl px-4 py-3 text-sm ring-1 ${info.enabled ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : 'bg-slate-50 text-slate-700 ring-slate-200'}`}>
        <p className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-4 w-4" aria-hidden="true" />{info.enabled ? '營運員功能：已開啟' : '營運員功能：已關閉（所有營運員端點回 404）'}</p>
        {!info.enabled && <p className="mt-1">要開啟，請在伺服器 <code>.env</code> 設定 <code>AI_OPERATOR_ENABLED=true</code> 並重啟服務。總開關只能從伺服器改，金鑰本身改不了。</p>}
        <p className="mt-1 text-xs text-slate-500">限制：每把金鑰每分鐘 {info.limits.perMinute} 次、寫入類 {info.limits.writesPerMinute} 次；{info.ipAllowlist ? '已設定 IP 白名單' : '未設定 IP 白名單（只靠金鑰、限速與撤銷）'}。</p>
      </div>

      {notice && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="space-y-3">
        <h2 className="text-lg font-bold text-slate-800">待核准{pending.length > 0 && <span className="ml-2 rounded-full bg-amber-50 px-2.5 py-0.5 text-sm text-amber-900 ring-1 ring-amber-200">{pending.length} 筆</span>}</h2>
        {pending.length === 0 && <p className="rounded-lg bg-slate-50 px-4 py-4 text-sm text-slate-500">目前沒有需要核准的操作。</p>}
        <ul className="space-y-2">
          {pending.map((a) => (
            <li key={a.id} className="rounded-xl border border-amber-200 bg-white px-4 py-3">
              <p className="font-semibold text-slate-800">{a.kindLabel}</p>
              <p className="mt-0.5 text-sm text-slate-700">{a.summary}</p>
              <p className="mt-1 text-xs text-slate-500">金鑰「{a.keyName}」於 {stamp(a.createdAt)} 提出；{stamp(a.expiresAt)} 前沒核准會自動過期。</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" disabled={busyId === a.id} onClick={() => decide(a, true)} className="btn-primary min-h-[44px] disabled:opacity-50">核准並執行</button>
                <button type="button" disabled={busyId === a.id} onClick={() => decide(a, false)} className="btn-secondary min-h-[44px] disabled:opacity-50">拒絕</button>
              </div>
            </li>
          ))}
        </ul>
        {history.length > 0 && (
          <details className="text-sm text-slate-600">
            <summary className="min-h-[44px] cursor-pointer py-2 font-semibold">最近處理過的（{history.length}）</summary>
            <ul className="mt-1 space-y-1">
              {history.map((a) => <li key={a.id} className="rounded-lg bg-slate-50 px-3 py-2">{APPROVAL_STATUS[a.status] ?? a.status}・{a.summary}{a.result?.message && a.status === 'failed' ? `（${a.result.message}）` : ''}</li>)}
            </ul>
          </details>
        )}
      </div>

      <div className="space-y-3">
        <h2 className="text-lg font-bold text-slate-800">金鑰</h2>
        {created && <TokenReveal result={created} onClose={() => setCreated(null)} />}
        <NewKeyForm info={info} onCreated={async (r) => { setCreated(r); setNotice(''); await load(); }} />
        {info.keys.length === 0 ? <p className="rounded-lg bg-slate-50 px-4 py-4 text-sm text-slate-500">還沒有金鑰。</p> : (
          <ul className="space-y-2" aria-label="金鑰列表">
            {info.keys.map((k) => (
              <li key={k.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-semibold text-slate-800">
                    {k.name}
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${STATUS[k.status].cls}`}>{STATUS[k.status].label}</span>
                    <code className="text-xs font-normal text-slate-500">{k.prefix}…</code>
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {k.status === 'active' ? `${k.daysLeft} 天後到期（${stamp(k.expiresAt)}）` : k.status === 'revoked' ? `撤銷於 ${stamp(k.revokedAt)}` : `到期於 ${stamp(k.expiresAt)}`}
                    ・最後使用：{k.lastUsedAt ? `${stamp(k.lastUsedAt)}（${k.lastUsedIp ?? '未知 IP'}）` : '從未使用'}
                  </p>
                </div>
                {k.status === 'active' && <button type="button" disabled={busyId === k.id} onClick={() => revoke(k)} className="btn-secondary min-h-[44px] disabled:opacity-50">撤銷</button>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2">
        <h2 className="text-lg font-bold text-slate-800">最近活動</h2>
        <p className="text-sm text-slate-600">今天呼叫 {activity.callsToday} 次{activity.lastCallAt ? `；最後一次 ${stamp(activity.lastCallAt)}` : ''}。完整紀錄在「稽核紀錄」，操作者選「AI 營運員」。</p>
        {activity.recent.length === 0 ? <p className="rounded-lg bg-slate-50 px-4 py-4 text-sm text-slate-500">還沒有活動。</p> : (
          <ul className="space-y-1 text-sm">
            {activity.recent.slice(0, 10).map((e, i) => (
              <li key={`${e.ts}-${i}`} className="break-all rounded-lg bg-slate-50 px-3 py-2 text-slate-700">
                <span className="text-xs text-slate-500">{stamp(e.ts)}</span>{' '}{e.keyName ? `「${e.keyName}」` : ''}{e.method ? `${e.method} ${e.path} → ${e.status}` : e.action}{e.tier ? `（${e.tier} 級）` : ''}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
