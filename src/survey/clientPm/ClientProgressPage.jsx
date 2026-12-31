import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import LoadingState from '../components/LoadingState';
import { useToast } from '../components/useToast';
import { formatDay } from '../utils/format';
import { AddPeople, PersonTools, RemovedPeople } from './ClientRosterTools';

const ClientReport = lazy(() => import('./ClientReport'));

const PHASE = { pre: '課前', post: '課後' };
const FILTERS = [['all', '全部'], ['open', '未完成'], ['out', '未加入']];
const match = { all: () => true, open: (p) => !p.completed, out: (p) => !p.joined };

/** 客戶窗口的「專案進度」：各班完成率與名單。只有完成狀態，沒有分數、作答與完成時間，也不能匯出名單。教練授權時可以管理名單（M2），教練發布後可以看彙總報告（M3）。 */
export default function ClientProgressPage() {
  const showToast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.clientPm().then(setData).catch((e) => setError(e.status === 404 ? '目前沒有開放給您的專案。如果您應該看得到，請聯絡課程教練。' : e.message || '讀取失敗')), []);
  useEffect(() => { load(); }, [load]);
  if (error) return <main className="mx-auto max-w-4xl px-4 py-8"><p role="alert" className="card text-sm text-slate-600">{error}</p></main>;
  if (!data) return <LoadingState />;
  const setDigest = async (on) => {
    setBusy(true);
    try { const r = await api.setClientDigest(!on); setData((d) => ({ ...d, digestOff: r.digestOff })); showToast?.(on ? '每週一會寄進度摘要' : '已停止寄每週摘要'); } catch (e) { showToast?.(e.message || '儲存失敗', 'error'); } finally { setBusy(false); }
  };
  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <header className="mb-5">
        <h2 className="text-2xl font-bold text-slate-900">專案進度</h2>
        <p className="mt-1 text-sm leading-relaxed text-slate-500">您看得到誰還沒完成，看不到個人的分數與作答。完成狀態僅用於課程推動，不作考績或人事決定。</p>
      </header>
      {data.projects.map((p, i) => (
        <section key={i} aria-label={p.name} className="mb-6">
          <h3 className="mb-3 break-words text-lg font-bold text-slate-800">{p.name}</h3>
          {!p.groups.length && !p.waiting.length && <p className="card text-sm text-slate-600">目前沒有開放給您的班級。</p>}
          <ul className="space-y-3">
            {p.groups.map((g) => (
              <li key={g.id} className="card">
                <GroupHeader g={g} open={openId === g.id} onToggle={() => setOpenId(openId === g.id ? '' : g.id)} />
                {openId === g.id && <GroupPeople groupId={g.id} onSent={load} />}
              </li>
            ))}
            {p.waiting.map((w) => <li key={w.name} className="card text-sm text-slate-600"><strong className="text-slate-800">{w.name}</strong>：已經告知學員，{formatDay(w.visibleFrom)} 之後您就看得到。</li>)}
          </ul>
        </section>
      ))}
      <label className="flex min-h-[44px] items-center gap-3 text-sm text-slate-700">
        <input type="checkbox" className="h-5 w-5 shrink-0 accent-ink-700" checked={!data.digestOff} disabled={busy} onChange={(e) => setDigest(e.target.checked)} />每週一寄進度摘要給我（只有人數與期限，不列姓名）
      </label>
    </main>
  );
}

function GroupHeader({ g, open, onToggle }) {
  const showToast = useToast();
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const openReport = async () => { setLoading(true); try { setReport(await api.clientPmReport(g.id)); } catch (e) { showToast?.(e.status === 404 ? '這份報告已經撤回，請聯絡教練。' : e.message || '讀取失敗', 'error'); } finally { setLoading(false); } };
  const pct = g.total ? Math.round((g.completed / g.total) * 100) : 0;
  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="break-words font-semibold text-slate-800">{g.name}</h4>
          <p className="text-sm text-slate-500">{g.assessmentName}（{PHASE[g.phase]}）．{g.endDate ? `期限 ${formatDay(g.endDate)}` : '沒有設定期限'}{g.open ? '' : '．目前不在施測期間'}</p>
        </div>
        <span className="flex flex-wrap gap-2">
        {g.reportReleasedAt && <button type="button" className="btn-primary btn-sm" disabled={loading} aria-label={`查看 ${g.name} 的彙總報告`} onClick={openReport}>彙總報告</button>}
        <button type="button" className="btn-secondary btn-sm" aria-expanded={open} aria-label={`${open ? '收起' : '查看'} ${g.name} 的名單`} onClick={onToggle}>{open ? '收起名單' : '查看名單'}</button>
        </span>
      </div>
      <p className="mt-3 text-sm text-slate-700">完成 <strong className="text-lg text-slate-900">{g.completed}</strong>／{g.total} 人（{pct}%）{g.notJoined > 0 && `．${g.notJoined} 人還沒加入`}</p>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100" aria-hidden="true"><div className="h-full rounded-full bg-ink-700" style={{ width: `${pct}%` }} /></div>
      {report && <Suspense fallback={null}><ClientReport data={report.report} releasedAt={report.releasedAt} onClose={() => setReport(null)} /></Suspense>}
    </div>
  );
}

function GroupPeople({ groupId, onSent }) {
  const showToast = useToast();
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState('open');
  const [preview, setPreview] = useState(null); // { ref, subject, text, recipients, skipped }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => api.clientPmGroup(groupId).then(setData).catch((e) => setError(e.message || '讀取失敗')), [groupId]);
  useEffect(() => { load(); }, [load]);
  if (!data) return error ? <p role="alert" className="mt-3 text-sm text-red-600">{error}</p> : <p className="mt-3 text-sm text-slate-500">讀取中…</p>;
  const run = async (fn) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e.message || '操作失敗，請再試一次'); } finally { setBusy(false); } };
  const openPreview = (ref) => run(async () => setPreview({ ref, ...(await api.previewClientRemind(groupId, ref)) }));
  const send = () => run(async () => {
    const r = await api.sendClientRemind(groupId, preview.ref);
    setPreview(null);
    showToast?.(`已寄出 ${r.sent} 封提醒${r.failed ? `，${r.failed} 封寄送失敗` : ''}`, r.failed ? 'error' : undefined);
    await Promise.all([load(), onSent()]);
  });
  const changed = (d) => { setData(d); setPreview(null); onSent(); };
  const shown = data.people.filter(match[filter]);
  const ready = data.people.filter((p) => p.canRemind).length;
  return (
    <div className="mt-4 border-t border-slate-200 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="篩選名單" className="flex flex-wrap gap-2">
          {FILTERS.map(([id, label]) => <button key={id} type="button" aria-pressed={filter === id} className={`min-h-[44px] rounded-full border px-4 text-sm font-semibold sm:min-h-[36px] ${filter === id ? 'border-ink-700 bg-ink-700 text-white' : 'border-slate-300 text-slate-700'}`} onClick={() => setFilter(id)}>{label} {data.people.filter(match[id]).length}</button>)}
        </div>
        <button type="button" className="btn-primary btn-sm" disabled={busy || !ready} onClick={() => openPreview()}>提醒未完成的人（{ready}）</button>
      </div>
      {data.manage && <div className="mt-3"><AddPeople groupId={groupId} onChange={changed} showToast={showToast} /></div>}
      {preview && (
        <section aria-label="提醒信預覽" className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-700 ring-1 ring-slate-200">
          <h5 className="font-bold text-slate-800">寄出前請確認</h5>
          <p className="mt-2 break-words">收件人 {preview.recipients.length} 位：{preview.recipients.map((r) => `${r.name}（${r.email}）`).join('、')}</p>
          {preview.skipped.length > 0 && <div className="mt-2"><p>略過 {preview.skipped.length} 位：</p><ul className="list-disc pl-5">{preview.skipped.map((s, i) => <li key={i}>{s.name}：{s.reason}</li>)}</ul></div>}
          <p className="mt-3 font-semibold">{preview.subject}</p>
          <p className="mt-1 whitespace-pre-wrap break-words">{preview.text}</p>
          <p className="mt-2 text-slate-500">每個人會收到寫著自己姓名的信。信件內容是固定的，不能修改。</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" className="btn-primary btn-sm" disabled={busy} aria-busy={busy} onClick={send}>{busy ? '寄送中…' : `寄出 ${preview.recipients.length} 封`}</button>
            <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => setPreview(null)}>取消</button>
          </div>
        </section>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      {!shown.length && <p className="mt-4 text-sm text-slate-500">{filter === 'open' ? '全部都完成了。' : '沒有符合的人。'}</p>}
      <ul className="mt-3 divide-y divide-slate-100" aria-label="學員名單">
        {shown.map((p) => (
          <li key={p.ref} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <span className="min-w-0">
              <span className="block font-semibold text-slate-800">{p.name}</span>
              <span className="block break-all text-slate-500">{p.email}</span>
              <span className="block text-slate-700">{p.completed ? '已完成' : p.joined ? '未完成' : '還沒加入'}{p.lastRemindedOn && `．最後提醒 ${formatDay(p.lastRemindedOn)}`}</span>
              {p.manager && <span className="block break-words text-slate-500">直屬主管：{p.manager.name}{!p.manager.accepted && '（等主管接受邀請）'}</span>}
              {p.remindNote && <span className="block text-slate-500">{p.remindNote}</span>}
            </span>
            {p.canRemind && <button type="button" className="btn-secondary btn-sm" disabled={busy} aria-label={`提醒 ${p.name}`} onClick={() => openPreview(p.ref)}>提醒</button>}
            {data.manage && <PersonTools groupId={groupId} person={p} managers={data.manage.managers} onChange={changed} showToast={showToast} />}
          </li>
        ))}
      </ul>
      {data.manage && <RemovedPeople groupId={groupId} removed={data.manage.removed} onChange={changed} showToast={showToast} />}
    </div>
  );
}
