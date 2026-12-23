import { useEffect, useMemo, useState } from 'react';
import { ClipboardList } from 'lucide-react';
import { api } from '../api/client';
import { parseRoster } from '../utils/roster';
import { compareRoster, rosterSummary } from '../utils/rosterCompare';
import { noGuard } from '../hooks/useUnsavedGuard';

/**
 * 「客戶名單」流程（Sprint B3）：取代以前分開的「批量匯入名單」與「成員核對與排除」。
 * 貼上（或上傳 CSV）客戶給的名單後，一次看到三件事，由教練勾選、確認後一次送出：
 *   1. 名單上、還沒加入 → 要邀請（預設全選）
 *   2. 已在班上、也在名單上（只列人數）
 *   3. 已在班上、但不在名單上 → 要排除嗎（預設都不勾：排除是「不列入統計」，資料保留、可以恢復）
 * 以前這兩個動作各有一個貼名單的框，貼錯地方，真正的學員就會從報告裡消失。
 */
export default function RosterWorkflow({ group, members, memberInvites = [], onGroupUpdated, onChanged, showToast, confirm, guard = noGuard }) {
  const [text, setText] = useState('');
  // 要邀請的預設全選：只記「教練取消勾選」的人（名單一改，新出現的人自動是勾選狀態）；要排除的預設全不選：記「教練勾選」的人。
  const [skipInvite, setSkipInvite] = useState(() => new Set());
  const [pickExclude, setPickExclude] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const cmp = useMemo(() => compareRoster(parseRoster(text), members, memberInvites), [text, members, memberInvites]);

  useEffect(() => { guard.setDirty('roster', text.trim() !== ''); return () => guard.setDirty('roster', false); }, [text, guard]);

  const toggle = (set, setter, key) => setter((prev) => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const pickInvite = new Set(cmp.toInvite.filter((r) => !skipInvite.has(r.email)).map((r) => r.email));
  const inviteCount = pickInvite.size;
  const excludeCount = cmp.outsiders.filter((m) => pickExclude.has(m.id)).length;

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setText(String(ev.target?.result ?? ''));
    reader.readAsText(file);
    e.target.value = '';
  };

  const submit = async () => {
    setError('');
    const ok = await confirm({
      title: '送出名單？',
      message: `${rosterSummary({ invite: inviteCount, exclude: excludeCount })}。確定嗎？`,
      confirmLabel: '確認送出',
      danger: false,
    });
    if (!ok) return;
    setBusy(true);
    try {
      let invited = null;
      if (inviteCount > 0) {
        const entries = cmp.toInvite.filter((r) => pickInvite.has(r.email)).map(({ name, email }) => ({ name, email }));
        const out = await api.importRoster(group.id, entries);
        invited = out.result;
        onGroupUpdated?.(out.group);
      }
      if (excludeCount > 0) {
        const updated = await api.setGroupExclusions(group.id, cmp.outsiders.filter((m) => pickExclude.has(m.id)).map((m) => m.id), true);
        onGroupUpdated?.(updated);
      }
      setResult({ invited, excluded: excludeCount });
      setText('');
      guard.setDirty('roster', false);
      showToast?.('已送出名單');
      await onChanged?.();
    } catch (e) {
      setError(e.message || '送出失敗，請稍後再試');
    } finally {
      setBusy(false);
    }
  };

  const restore = async (m) => {
    setError('');
    try {
      const updated = await api.setGroupExclusion(group.id, m.id, false);
      onGroupUpdated?.(updated);
      showToast?.(`已恢復 ${m.name}`);
      await onChanged?.();
    } catch (e) {
      setError(e.message || '操作失敗，請稍後再試');
    }
  };

  return (
    <div className="panel-secondary" aria-label="客戶名單與比對結果">
      <h3 className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700">
        <ClipboardList className="h-4 w-4 text-brass-500" aria-hidden="true" /> 客戶名單
      </h3>
      <p className="mb-3 text-xs text-slate-500">
        貼上客戶給的名單（每行「姓名,Email」或只有 Email），系統會對照目前班上的人，讓你一次決定：誰要邀請、誰不在名單上要不要排除。
        還沒註冊的人會各得到一組專屬邀請連結，已有帳號的人會收到班級邀請（對方接受後才加入）。
      </p>

      <label htmlFor="roster-text" className="block text-sm font-semibold text-slate-700">客戶名單</label>
      <textarea id="roster-text" value={text} onChange={(e) => { setText(e.target.value); setResult(null); }} rows={4} className="input mt-1"
        placeholder={'王小明,ming@company.com\n李小華,hua@company.com'} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="btn-secondary btn-sm cursor-pointer">
          上傳 CSV 檔
          <input type="file" accept=".csv,.txt" onChange={handleFile} className="hidden" />
        </label>
        {text.trim() && <button type="button" className="btn-ghost btn-sm" onClick={() => setText('')}>清除</button>}
      </div>

      {error && <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>}
      {result && (
        <p role="status" className="mt-2 text-xs text-emerald-700">
          已送出：{result.invited ? `新學員邀請 ${result.invited.pending} 位、既有帳號的班級邀請 ${result.invited.invited ?? 0} 位${result.invited.added > 0 ? `、直接加入 ${result.invited.added} 位` : ''}${result.invited.existing > 0 ? `（${result.invited.existing} 位沿用原本的邀請）` : ''}` : '沒有新的邀請'}
          {result.excluded > 0 ? `；排除 ${result.excluded} 位（不列入統計，可以恢復）` : ''}。
        </p>
      )}

      {cmp.hasRoster && (
        <div className="mt-4 space-y-4" aria-live="polite">
          <p className="text-xs text-slate-600" role="status">
            名單 {cmp.valid.length} 人：<strong>要邀請 {cmp.toInvite.length} 人</strong>、已在班上 {cmp.inRoster.length} 人；
            班上有 <strong>{cmp.outsiders.length} 人不在名單上</strong>。
            {cmp.invalid.length > 0 && <span className="text-amber-700">另有 {cmp.invalid.length} 筆 Email 格式不對，已略過。</span>}
          </p>

          <section aria-label="名單上、還沒加入">
            <div className="mb-1 flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-slate-700">名單上、還沒加入 → 要邀請（{cmp.toInvite.length}）</h4>
              {cmp.toInvite.length > 0 && (
                <button type="button" className="btn-ghost btn-sm" onClick={() => setSkipInvite(pickInvite.size === cmp.toInvite.length ? new Set(cmp.toInvite.map((r) => r.email)) : new Set())}>
                  {pickInvite.size === cmp.toInvite.length ? '全不選' : '全選'}
                </button>
              )}
            </div>
            {cmp.toInvite.length === 0 ? <p className="text-xs text-slate-500">名單上的人都已經在班上了。</p> : (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-sm">
                {cmp.toInvite.map((r) => (
                  <li key={r.email}>
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 px-3 py-2">
                      <input type="checkbox" checked={pickInvite.has(r.email)} onChange={() => toggle(skipInvite, setSkipInvite, r.email)} className="h-4 w-4 shrink-0" aria-label={`邀請 ${r.name || r.email}`} />
                      <span className="min-w-0 flex-1">
                        <span className="font-medium text-slate-700">{r.name || r.email}</span>
                        {r.name && <span className="ml-2 break-all text-xs text-slate-500">{r.email}</span>}
                      </span>
                      {r.alreadyInvited && <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-700">已邀請過，沿用</span>}
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="在班上、不在名單">
            <div className="mb-1 flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-slate-700">在班上、不在名單上 → 要排除嗎？（{cmp.outsiders.length}）</h4>
              {cmp.outsiders.length > 0 && (
                <button type="button" className="btn-ghost btn-sm" onClick={() => setPickExclude(pickExclude.size === cmp.outsiders.length ? new Set() : new Set(cmp.outsiders.map((m) => m.id)))}>
                  {pickExclude.size === cmp.outsiders.length ? '全不選' : '全選'}
                </button>
              )}
            </div>
            <p className="mb-1 text-xs text-slate-500">排除＝作答不再進這個班的報告、統計與匯出，也不再被催交；資料不刪除，隨時可以恢復。預設都不勾。</p>
            {cmp.outsiders.length === 0 ? <p className="text-xs text-slate-500">班上的人都在名單上。</p> : (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-sm">
                {cmp.outsiders.map((m) => (
                  <li key={m.id}>
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 px-3 py-2">
                      <input type="checkbox" checked={pickExclude.has(m.id)} onChange={() => toggle(pickExclude, setPickExclude, m.id)} className="h-4 w-4 shrink-0" aria-label={`排除 ${m.name}`} />
                      <span className="min-w-0 flex-1">
                        <span className="font-medium text-slate-700">{m.name}</span>
                        <span className="ml-2 break-all text-xs text-slate-500">{m.email}</span>
                      </span>
                      <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-700">不在名單上</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <button type="button" onClick={submit} aria-busy={busy} disabled={busy || (inviteCount === 0 && excludeCount === 0)} className="btn-primary btn-sm">
            {busy ? '送出中…' : `送出（邀請 ${inviteCount} 人、排除 ${excludeCount} 人）`}
          </button>
        </div>
      )}

      {cmp.excluded.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-xs font-semibold text-slate-600">已排除的成員（{cmp.excluded.length}）</summary>
          <ul className="mt-1 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {cmp.excluded.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="min-w-0 truncate text-slate-500 line-through">{m.name}<span className="ml-2 text-xs no-underline">{m.email}</span></span>
                <button type="button" className="btn-secondary btn-sm shrink-0" aria-label={`恢復 ${m.name}`} onClick={() => restore(m)}>恢復</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
