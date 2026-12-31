import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useFeatures } from '../hooks/useFeatures';
import { useConfirm } from '../components/useConfirm';
import { formatDay } from '../utils/format';
import ClientReportRelease from './ClientReportRelease';

const STATE = { active: '已生效', pending: '等窗口接受邀請', expired: '邀請已過期' };

/** 專案頁：邀請客戶窗口、逐班開放、解除。只能動自己的班。 */
export default function ClientPmPanel({ projectId, showToast }) {
  const { clientPm: on, clientPmManage } = useFeatures();
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null); // { id?, name, email, groupIds, sameCompany }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    Promise.resolve(api.projectClientPms(projectId)).then((d) => alive && setData(d)).catch((e) => alive && setError(e.message || '讀取失敗'));
    return () => { alive = false; };
  }, [on, projectId]);
  if (!on || (!data && !error)) return null;
  const run = async (fn) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e.message || '操作失敗'); } finally { setBusy(false); } };
  const editing = form?.id ? data.clientPms.find((p) => p.id === form.id) : null;
  const before = new Set(editing?.groups.map((g) => g.id) ?? []);
  const added = form ? form.groupIds.filter((id) => !before.has(id)) : [];
  const save = () => run(async () => {
    const body = { groupIds: form.groupIds, sameCompany: form.sameCompany, ...(clientPmManage && { manageIds: form.manageIds.filter((id) => form.groupIds.includes(id)) }) };
    const d = form.id ? await api.updateClientPm(projectId, form.id, body) : await api.inviteClientPm(projectId, { ...body, name: form.name, email: form.email });
    setData(d); setForm(null);
    showToast(d.notOpened ? `有 ${d.notOpened} 個班的告知信寄不出去，沒有開放` : d.inviteSent === false ? '已開放並告知學員；邀請信沒寄成功，請複製連結給窗口' : added.length ? '已寄告知信給學員，3 天後窗口就看得到' : '已更新', d.notOpened || d.inviteSent === false ? 'error' : 'success');
  });
  const remove = async (p) => {
    if (await confirm({ title: `解除窗口「${p.name}」？`, message: '解除後，這位窗口立即看不到任何班級的進度。', confirmLabel: '解除', danger: true })) run(async () => { setData(await api.removeClientPm(projectId, p.id)); showToast('已解除', 'success'); });
  };
  const resend = (p) => run(async () => { setData(await api.sendClientPmInvite(projectId, p.id)); showToast('已寄出邀請信', 'success'); });
  const copy = async (link) => { try { await navigator.clipboard.writeText(link); showToast('已複製連結', 'success'); } catch { setError('無法自動複製，請改用寄邀請信'); } };
  const toggle = (id) => setForm({ ...form, groupIds: form.groupIds.includes(id) ? form.groupIds.filter((x) => x !== id) : [...form.groupIds, id] });
  return (
    <section aria-label="客戶窗口" className="panel-secondary mt-4">
      <h4 className="font-semibold text-slate-700">客戶窗口</h4>
      <p className="mt-0.5 text-sm leading-relaxed text-slate-500">窗口看得到開放班級的名單與是否完成，可以催未完成的人；看不到個人的分數與作答。開放時會先寄告知信給全班，滿 3 天窗口才看得到。</p>
      {data?.clientPms.length > 0 && (
        <ul className="mt-3 space-y-2">
          {data.clientPms.map((p) => (
            <li key={p.id} className="rounded-lg bg-white p-3 text-sm ring-1 ring-slate-200">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="min-w-0 text-slate-700"><strong>{p.name}</strong>（{STATE[p.state]}）<span className="block break-all text-slate-500">{p.email}{p.state === 'pending' && `．邀請有效至 ${formatDay(p.expiresAt)}`}</span></span>
                <span className="flex flex-wrap gap-2">
                  {p.link && <button type="button" className="btn-secondary btn-sm" aria-label={`複製 ${p.name} 的邀請連結`} onClick={() => copy(p.link)}>複製連結</button>}
                  {p.state !== 'active' && data.mailConfigured && <button type="button" className="btn-secondary btn-sm" disabled={busy} aria-label={`重寄邀請信給 ${p.name}`} onClick={() => resend(p)}>重寄邀請信</button>}
                  <button type="button" className="btn-secondary btn-sm" disabled={busy} aria-label={`調整 ${p.name} 看得到的班級`} onClick={() => setForm({ id: p.id, name: p.name, groupIds: p.groups.map((g) => g.id), manageIds: p.groups.filter((g) => g.canManage).map((g) => g.id), sameCompany: false })}>調整班級</button>
                  {p.canEnd && <button type="button" className="btn-secondary btn-sm" disabled={busy} aria-label={`解除窗口 ${p.name}`} onClick={() => remove(p)}>解除</button>}
                </span>
              </div>
              <ul className="mt-2 space-y-1 text-slate-600">
                {p.groups.map((g) => (
                  <li key={g.id}>{g.name}：{new Date(g.visibleFrom) > new Date() ? `已告知學員，${formatDay(g.visibleFrom)} 起看得到` : '已開放'}{clientPmManage && g.canManage && '．可管理名單'}
                    {g.noticeFailed.length > 0 && <span className="block text-amber-800">告知信寄不到，請另行告知：{g.noticeFailed.join('、')}</span>}</li>
                ))}
                {p.otherGroups > 0 && <li>另有 {p.otherGroups} 個班由其他教練開放</li>}
                {!p.groups.length && !p.otherGroups && <li>目前沒有開放任何班級</li>}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {data && !form && <button type="button" className="btn-secondary btn-sm mt-3" disabled={!data.choices.length} onClick={() => setForm({ name: '', email: '', groupIds: [], manageIds: [], sameCompany: false })}>邀請客戶窗口</button>}
      {data && !data.choices.length && <p className="mt-2 text-sm text-slate-500">先把自己的班級放進這個專案，才能邀請窗口。</p>}
      {form && (
        <form className="mt-3 rounded-lg bg-white p-4 ring-1 ring-slate-200" aria-label={form.id ? `調整 ${form.name}` : '邀請客戶窗口'} onSubmit={(e) => { e.preventDefault(); save(); }}>
          {form.id ? <p className="text-sm font-semibold text-slate-700">{form.name} 看得到的班級</p> : (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm text-slate-600">窗口姓名<input className="input mt-1 w-full" required maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
              <label className="text-sm text-slate-600">窗口 Email<input className="input mt-1 w-full" type="email" required maxLength={120} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
            </div>
          )}
          <fieldset className="mt-3">
            <legend className="text-sm text-slate-600">開放哪些班（只列您自己的班）</legend>
            {data.choices.map((g) => (
              <div key={g.id}>
              <label className="flex min-h-[44px] items-center gap-3 text-sm text-slate-700 sm:min-h-[36px]">
                <input type="checkbox" className="h-5 w-5 shrink-0 accent-ink-700" checked={form.groupIds.includes(g.id)} disabled={g.blocked} onChange={() => toggle(g.id)} />{g.name}{g.blocked && '（評量內容敏感，不能開放）'}
              </label>
              {clientPmManage && form.groupIds.includes(g.id) && (
                <label className="ml-8 flex min-h-[44px] items-center gap-3 text-sm text-slate-600 sm:min-h-[36px]">
                  <input type="checkbox" className="h-5 w-5 shrink-0 accent-ink-700" checked={form.manageIds.includes(g.id)} onChange={() => setForm({ ...form, manageIds: form.manageIds.includes(g.id) ? form.manageIds.filter((x) => x !== g.id) : [...form.manageIds, g.id] })} />讓窗口管理「{g.name}」的名單與直屬主管
                </label>
              )}
              </div>
            ))}
          </fieldset>
          {added.length > 0 && (
            <label className="mt-2 flex min-h-[44px] items-center gap-3 text-sm font-medium text-slate-700">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-ink-700" checked={form.sameCompany} onChange={(e) => setForm({ ...form, sameCompany: e.target.checked })} />我確認勾選的班，全班都屬於這位窗口的公司
            </label>
          )}
          {!data.mailConfigured && added.length > 0 && <p className="mt-2 text-sm text-amber-800">尚未設定寄信服務，無法先告知學員，所以不能開放。</p>}
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="submit" className="btn-primary btn-sm" aria-busy={busy} disabled={busy || (!form.id && !form.groupIds.length) || (added.length > 0 && (!form.sameCompany || !data.mailConfigured))}>{busy ? '處理中…' : added.length ? '告知學員並開放' : '儲存'}</button>
            <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => setForm(null)}>取消</button>
          </div>
        </form>
      )}
      {clientPmManage && <ClientReportRelease groups={[...new Map((data?.clientPms ?? []).flatMap((p) => p.groups).map((g) => [g.id, g])).values()]} showToast={showToast} />}
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
    </section>
  );
}
