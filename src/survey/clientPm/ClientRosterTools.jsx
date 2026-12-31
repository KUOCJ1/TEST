import { useState } from 'react';
import { api } from '../api/client';
import { useConfirm } from '../components/useConfirm';
import { parseRoster } from '../utils/roster';

const ACTION = { new: '會寄邀請', same: '已在名單上', error: '無法加入' };

/** 窗口新增學員：貼名單 → 預覽 → 寄邀請。 */
export function AddPeople({ groupId, onChange, showToast }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e.message || '操作失敗，請再試一次'); } finally { setBusy(false); } };
  const parsed = parseRoster(text);
  const preview = () => run(async () => setRows((await api.previewClientRoster(groupId, parsed)).rows));
  const send = () => run(async () => {
    const r = await api.importClientRoster(groupId, parsed);
    onChange(r); setRows(null); setText(''); setOpen(false);
    showToast?.(`已邀請 ${r.invited} 位${r.failed ? `，其中 ${r.failed} 封信寄送失敗，可以在名單上按「提醒」再寄` : ''}`, r.failed ? 'error' : undefined);
  });
  if (!open) return <button type="button" className="btn-secondary btn-sm" onClick={() => setOpen(true)}>新增學員</button>;
  const count = (rows ?? []).filter((r) => r.action === 'new').length;
  return (
    <section aria-label="新增學員" className="w-full rounded-lg bg-slate-50 p-4 text-sm text-slate-700 ring-1 ring-slate-200">
      <label className="block font-semibold text-slate-800">貼上名單，一行一位：姓名,Email
        <textarea className="input mt-1 w-full font-normal" rows={4} value={text} placeholder={'王小明,ming@example.com'} onChange={(e) => { setText(e.target.value); setRows(null); }} />
      </label>
      <p className="mt-1 text-slate-500">請先確認公司已告知這些同仁。預覽後才會寄出邀請信，本人點信裡的連結後才會加入。</p>
      {rows && (
        <ul aria-label="名單預覽" className="mt-3 divide-y divide-slate-200">
          {rows.map((r) => <li key={r.line} className="py-2"><strong className="text-slate-800">{r.name || '（未填姓名）'}</strong> <span className="break-all">{r.email}</span><span className="block text-slate-600">{ACTION[r.action]}{r.error && `：${r.error}`}</span></li>)}
        </ul>
      )}
      {error && <p role="alert" className="mt-2 text-red-600">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-3">
        {rows ? <button type="button" className="btn-primary btn-sm" disabled={busy || !count} aria-busy={busy} onClick={send}>{busy ? '寄送中…' : `寄出 ${count} 封邀請`}</button>
          : <button type="button" className="btn-primary btn-sm" disabled={busy || !parsed.length} onClick={preview}>預覽</button>}
        <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => { setOpen(false); setRows(null); setError(''); }}>取消</button>
      </div>
    </section>
  );
}

/** 每位學員的「管理」：指派直屬主管、移出班級。 */
export function PersonTools({ groupId, person, managers, onChange, showToast }) {
  const confirm = useConfirm();
  const [form, setForm] = useState(null); // { managerName, managerEmail }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e.message || '操作失敗，請再試一次'); } finally { setBusy(false); } };
  const remove = async () => {
    const message = person.joined ? '這位學員不再列入完成率，也不會收到提醒。資料不會刪除，之後可以恢復。' : '寄出的邀請連結會立即失效。之後要加入需要重新新增。';
    if (await confirm({ title: `把 ${person.name} 移出這個班？`, message, confirmLabel: '移出', danger: true })) run(async () => { onChange(await api.removeClientMember(groupId, person.ref)); showToast?.(`已移出 ${person.name}`); });
  };
  const save = async (confirmReassign = false) => {
    setBusy(true); setError('');
    try {
      const r = await api.setClientManager(groupId, { ref: person.ref, ...form, confirmReassign });
      setForm(null); onChange(r); showToast?.(r.mailed === false ? '已指派，但邀請信沒寄成功，請聯絡教練' : '已指派直屬主管', r.mailed === false ? 'error' : undefined);
    } catch (e) {
      if (e.code === 'REASSIGN_CONFIRM' && !confirmReassign && await confirm({ title: '更換直屬主管？', message: `${e.message}原主管會立即看不到這位學員。`, confirmLabel: '更換' })) { await save(true); return; }
      if (e.code !== 'REASSIGN_CONFIRM') setError(e.message || '操作失敗，請再試一次');
    } finally { setBusy(false); }
  };
  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center gap-2">
        {managers && person.joined && <button type="button" className="btn-secondary btn-sm" disabled={busy} aria-expanded={Boolean(form)} aria-label={`設定 ${person.name} 的直屬主管`} onClick={() => setForm(form ? null : { managerName: person.manager?.name ?? '', managerEmail: person.manager?.email ?? '' })}>{person.manager ? '更換主管' : '指派主管'}</button>}
        <button type="button" className="btn-secondary btn-sm" disabled={busy} aria-label={`移出 ${person.name}`} onClick={remove}>移出</button>
      </div>
      {form && (
        <form className="mt-3 grid gap-3 rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200 sm:grid-cols-2" aria-label={`${person.name} 的直屬主管`} onSubmit={(e) => { e.preventDefault(); save(); }}>
          <label className="text-sm text-slate-600">主管姓名<input className="input mt-1 w-full" required maxLength={100} value={form.managerName} onChange={(e) => setForm({ ...form, managerName: e.target.value })} /></label>
          <label className="text-sm text-slate-600">主管 Email<input className="input mt-1 w-full" type="email" required maxLength={120} value={form.managerEmail} onChange={(e) => setForm({ ...form, managerEmail: e.target.value })} /></label>
          <p className="text-sm text-slate-500 sm:col-span-2">主管同意保密聲明後，看得到這位學員是否完成與他送出的發展計畫；評測摘要要本人同意才看得到。</p>
          <div className="flex flex-wrap gap-3 sm:col-span-2"><button type="submit" className="btn-primary btn-sm" disabled={busy}>儲存</button><button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => setForm(null)}>取消</button></div>
        </form>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  );
}

/** 窗口自己移出的人，可以恢復。 */
export function RemovedPeople({ groupId, removed, onChange, showToast }) {
  const [busy, setBusy] = useState(false);
  if (!removed.length) return null;
  const restore = async (p) => {
    setBusy(true);
    try { onChange(await api.restoreClientMember(groupId, p.ref)); showToast?.(`已恢復 ${p.name}`); } catch (e) { showToast?.(e.message || '恢復失敗', 'error'); } finally { setBusy(false); }
  };
  return (
    <section aria-label="已移出的人" className="mt-4 border-t border-slate-200 pt-3 text-sm">
      <h5 className="font-semibold text-slate-700">已移出的人</h5>
      <ul className="mt-1 divide-y divide-slate-100">
        {removed.map((p) => <li key={p.ref} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="min-w-0 text-slate-700">{p.name}<span className="block break-all text-slate-500">{p.email}</span></span><button type="button" className="btn-secondary btn-sm" disabled={busy} aria-label={`恢復 ${p.name}`} onClick={() => restore(p)}>恢復</button></li>)}
      </ul>
    </section>
  );
}
