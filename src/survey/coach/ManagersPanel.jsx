import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useFeatures } from '../hooks/useFeatures';
import { useConfirm } from '../components/useConfirm';
import { parseManagerRoster } from '../utils/managerRoster';
import { formatDay } from '../utils/format';
import PlanView from '../team/PlanView';

const COACH_STATUS = { submitted: '等主管確認', returned: '主管已退回修改', confirmed: '執行中', done: '已完成' };

const ACTION = { new: '新增', reassign: '改派', same: '已經是這位主管', error: '錯誤' };

/** 班級設定：指派直屬主管（匯入、改派、解除、邀請連結）。這裡看不到學員分享了什麼。 */
export default function ManagersPanel({ group, showToast }) {
  const { manager: on } = useFeatures();
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [text, setText] = useState('');
  const [preview, setPreview] = useState(null);
  const [edit, setEdit] = useState(null); // { id, managerName, managerEmail }
  const [plan, setPlan] = useState(null); // { id, plan }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    Promise.resolve(api.groupManagers(group.id)).then((d) => alive && setData(d)).catch((e) => alive && setError(e.message || '讀取失敗'));
    return () => { alive = false; };
  }, [on, group.id]);
  if (!on) return null;
  const run = async (fn) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e.message || '操作失敗'); } finally { setBusy(false); } };
  const doPreview = () => run(async () => setPreview((await api.previewManagers(group.id, parseManagerRoster(text))).rows));
  const doImport = () => run(async () => {
    const d = await api.importManagers(group.id, parseManagerRoster(text));
    setData(d); setPreview(null); setText('');
    showToast?.(`新增 ${d.result.new} 筆、改派 ${d.result.reassign} 筆${d.result.error ? `，${d.result.error} 列有錯誤沒有匯入` : ''}`);
  });
  const remove = async (a) => {
    if (!(await confirm({ title: '解除主管', message: `${a.managerName} 之後看不到 ${a.learnerName} 的任何資料。確定解除嗎？`, confirmLabel: '解除', danger: true }))) return;
    run(async () => { setData(await api.removeManager(group.id, a.id)); showToast?.('已解除'); });
  };
  const saveEdit = () => run(async () => { setData(await api.reassignManager(group.id, edit.id, { managerName: edit.managerName, managerEmail: edit.managerEmail })); setEdit(null); showToast?.('已改派，學員要重新決定是否分享給新主管'); });
  const send = (inviteId) => run(async () => { const d = await api.sendManagerInvites(group.id, inviteId); setData(d); showToast?.(d.sent ? `已寄出 ${d.sent} 封` : '沒有寄出（1 小時內寄過的不會重寄）'); });
  const viewPlan = (a) => (plan?.id === a.id ? setPlan(null) : run(async () => setPlan({ id: a.id, plan: await api.coachPlan(group.id, a.learnerId) })));
  const copy = async (link) => { try { await navigator.clipboard.writeText(link); showToast?.('已複製連結'); } catch { setError('無法自動複製，請長按連結自行複製'); } };
  const usable = (preview ?? []).filter((r) => r.action === 'new' || r.action === 'reassign').length;

  return (
    <section aria-label="直屬主管" className="panel-secondary">
      <h3 className="mb-1 font-semibold text-slate-700">直屬主管</h3>
      <p className="mb-3 text-sm text-slate-500">指派後，主管可以看到自己負責的學員評測做完了沒；評測摘要要學員本人同意才看得到。主管不算班級人數。</p>
      {data?.summary?.assigned > 0 && <p className="mb-3 text-sm text-slate-700">已指派 {data.summary.assigned} 位．發展計畫已確認 {data.summary.confirmed} 位．30 天內有更新 {data.summary.updated30} 位</p>}
      {data?.assignments.length > 0 && (
        <ul className="mb-4 space-y-2">
          {data.assignments.map((a) => (
            <li key={a.id} className="rounded-lg bg-white p-3 text-sm ring-1 ring-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-words text-slate-700"><strong>{a.learnerName}</strong> 的主管：{a.managerName}<span className="block break-all text-xs text-slate-500">{a.managerEmail}．{a.status === 'active' ? '已生效' : '等主管接受邀請'}</span></span>
                <span className="flex flex-wrap gap-2">
                  <button type="button" className="btn-secondary btn-sm" disabled={busy} aria-expanded={plan?.id === a.id} onClick={() => viewPlan(a)} aria-label={`查看 ${a.learnerName} 的發展計畫`}>發展計畫</button>
                  <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => setEdit({ id: a.id, managerName: '', managerEmail: '' })} aria-label={`改派 ${a.learnerName} 的主管`}>改派</button>
                  <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => remove(a)} aria-label={`解除 ${a.learnerName} 的主管`}>解除</button>
                </span>
              </div>
              {plan?.id === a.id && <div className="mt-3 rounded-lg bg-slate-50 p-3">{plan.plan ? <><p className="mb-1 font-semibold text-slate-700">{COACH_STATUS[plan.plan.status]}（只能查看）</p><PlanView content={plan.plan.content} /></> : <p className="text-slate-600">目前沒有可以查看的計畫。</p>}</div>}
              {edit?.id === a.id && (
                <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <input className="input" aria-label="新主管姓名" placeholder="新主管姓名" value={edit.managerName} onChange={(e) => setEdit({ ...edit, managerName: e.target.value })} />
                  <input className="input" type="email" aria-label="新主管 Email" placeholder="新主管 Email" value={edit.managerEmail} onChange={(e) => setEdit({ ...edit, managerEmail: e.target.value })} />
                  <span className="flex gap-2"><button type="button" className="btn-primary btn-sm" disabled={busy || !edit.managerName.trim() || !edit.managerEmail.trim()} onClick={saveEdit}>確認改派</button><button type="button" className="btn-secondary btn-sm" onClick={() => setEdit(null)}>取消</button></span>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {data?.invites.length > 0 && (
        <div className="mb-4">
          <p className="text-sm font-semibold text-slate-700">等待接受的邀請</p>
          <ul className="mt-2 space-y-2">
            {data.invites.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-3 text-sm ring-1 ring-slate-200">
                <span className="min-w-0 text-slate-700">{v.name}<span className="block break-all text-xs text-slate-500">{v.email}．{v.state === 'expired' ? '已過期，請重新匯入這位主管' : `有效至 ${formatDay(v.expiresAt)}`}</span></span>
                {v.state === 'invited' && <span className="flex gap-2"><button type="button" className="btn-secondary btn-sm" onClick={() => copy(v.link)}>複製連結</button>{data.mailConfigured && <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => send(v.id)}>寄邀請信</button>}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <label className="block text-sm font-medium text-slate-700" htmlFor="manager-roster">匯入名單</label>
      <p className="text-xs text-slate-500">每行一位：學員姓名, 學員 Email, 主管姓名, 主管 Email。可以直接從 Excel 複製四欄貼上。學員要先加入這個班。</p>
      <textarea id="manager-roster" rows={4} className="input mt-1 w-full" value={text} onChange={(e) => { setText(e.target.value); setPreview(null); }} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-secondary btn-sm" disabled={busy || !text.trim()} onClick={doPreview}>檢查名單</button>
        {preview && <button type="button" className="btn-primary btn-sm" disabled={busy || !usable} onClick={doImport}>匯入 {usable} 筆</button>}
      </div>
      {preview && (
        <ul className="mt-3 space-y-1 text-sm" aria-label="檢查結果">
          {preview.map((r) => (
            <li key={r.line} className={r.action === 'error' ? 'text-red-600' : 'text-slate-700'}>
              第 {r.line} 列．{ACTION[r.action]}：{r.accountName ?? (r.learnerName || r.learnerEmail || '（空白）')}
              {r.action === 'error' ? `，${r.error}` : ` → ${r.managerName}`}{r.previousManager ? `（原本是 ${r.previousManager}）` : ''}{r.nameMismatch ? `．名單上的姓名是「${r.learnerName}」，請確認是同一人` : ''}
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
    </section>
  );
}
