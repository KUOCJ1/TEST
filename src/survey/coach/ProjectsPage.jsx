import { kindOf } from '../engagement/surveyKinds';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { useToast } from '../components/useToast';
import { useConfirm } from '../components/useConfirm';
import ClientPmPanel from '../clientPm/ClientPmPanel';
import LoadingState from '../components/LoadingState';

const SURVEY_STATUS = { draft: '準備中', pending: '等待核准', scheduled: '尚未開始', open: '作答中', closed: '已結束' };
const input = 'min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm sm:min-h-[40px]';
const btn = 'min-h-[44px] rounded-full border border-slate-300 px-4 text-sm font-semibold text-ink-700 hover:bg-slate-50 sm:min-h-[36px]';

// 專案：把同一個客戶的班級與匿名調查放在一起看進度。只是歸類，不會多看到別人的班。
export default function ProjectsPage({ onOpenGroup }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [clientName, setClientName] = useState('');
  const showToast = useToast();
  const confirm = useConfirm();

  const load = useCallback(() => api.projects().then(setData).catch((e) => setError(e.message || '載入失敗')), []);
  useEffect(() => { load(); }, [load]);

  const run = async (fn, done) => {
    try { await fn(); await load(); if (done) showToast(done, 'success'); return true; } catch (e) { showToast(e.message || '儲存失敗', 'error'); return false; }
  };

  if (error) return <p className="py-10 text-center text-red-500">{error}</p>;
  if (!data) return <LoadingState />;
  const { projects, unassigned, coaches } = data;

  const create = async (e) => {
    e.preventDefault();
    if (await run(() => api.createProject({ name, clientName }), '已建立專案')) { setName(''); setClientName(''); }
  };
  const remove = async (p) => {
    if (await confirm({ title: `刪除專案「${p.name}」？只會刪除這個分類，班級、調查與作答資料都會保留。`, confirmLabel: '刪除專案', danger: true })) run(() => api.deleteProject(p.id), '已刪除專案');
  };

  return (
    <div className="space-y-5">
      <form onSubmit={create} aria-label="新增專案" className="rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="mb-3 font-bold text-slate-900">新增專案</h3>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label className="text-sm text-slate-600">專案名稱<input className={input} value={name} maxLength={80} required onChange={(e) => setName(e.target.value)} /></label>
          <label className="text-sm text-slate-600">客戶名稱（選填）<input className={input} value={clientName} maxLength={80} onChange={(e) => setClientName(e.target.value)} /></label>
          <button type="submit" className="btn-primary min-h-[44px]">建立專案</button>
        </div>
      </form>

      {!projects.length && <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">還沒有專案。建立後，就能把班級和匿名調查放進去一起看進度。</p>}

      {projects.map((p) => (
        <section key={p.id} aria-label={p.name} className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="break-words text-lg font-bold text-slate-900">{p.name}</h3>
              <p className="text-sm text-slate-500">{[p.clientName, `教練：${p.coaches.map((c) => c.name).join('、') || '尚未指派'}`].filter(Boolean).join(' · ')}</p>
            </div>
            {coaches && <button type="button" className={btn} onClick={() => remove(p)}>刪除專案</button>}
          </div>

          {coaches && (
            <details className="mt-2 text-sm">
              <summary className="min-h-[44px] cursor-pointer py-2 font-semibold text-ink-700 sm:min-h-0">調整教練</summary>
              <div className="flex flex-wrap gap-x-4">
                {coaches.map((c) => {
                  const on = p.coaches.some((x) => x.id === c.id);
                  const ids = p.coaches.map((x) => x.id);
                  return (
                    <label key={c.id} className="flex min-h-[44px] items-center gap-2 sm:min-h-[32px]">
                      <input type="checkbox" checked={on} onChange={() => run(() => api.updateProject(p.id, { coachIds: on ? ids.filter((i) => i !== c.id) : [...ids, c.id] }), '已更新教練')} />
                      {c.name}
                    </label>
                  );
                })}
              </div>
            </details>
          )}

          <ul className="mt-3 divide-y divide-slate-100">
            {p.groups.map((g) => (
              <Row key={g.id} title={g.name} meta={`班級 · 已完成 ${g.completed}／${g.learners} 人${g.coachName ? ` · 負責教練：${g.coachName}` : ''}${(g.extras ?? []).map((e) => ` · ${e.name} ${e.completed}／${g.learners} 人`).join('')}`}>
                <button type="button" className={btn} onClick={() => onOpenGroup(g.id)}>開啟班級</button>
                <button type="button" className={btn} aria-label={`將 ${g.name} 移出專案`} onClick={() => run(() => api.unassignFromProject(p.id, 'groups', g.id), '已移出專案')}>移出</button>
              </Row>
            ))}
            {p.surveys.map((s) => (
              <Row key={s.id} title={`${s.orgName} · ${s.title}`} meta={`${kindOf(s.surveyType).label} · ${SURVEY_STATUS[s.status] ?? s.status}`}>
                <button type="button" className={btn} aria-label={`將 ${s.title} 移出專案`} onClick={() => run(() => api.unassignFromProject(p.id, 'surveys', s.id), '已移出專案')}>移出</button>
              </Row>
            ))}
          </ul>
          {!p.groups.length && !p.surveys.length && <p className="mt-2 text-sm text-slate-500">這個專案裡還沒有你的班級或調查。</p>}

          <ClientPmPanel projectId={p.id} showToast={showToast} key={p.groups.map((g) => g.id).join()} />

          <AddItem label={`加入 ${p.name}`} unassigned={unassigned} onAdd={(kind, id) => run(() => api.assignToProject(p.id, kind, id), '已加入專案')} />
        </section>
      ))}
    </div>
  );
}

function Row({ title, meta, children }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-3">
      <div className="min-w-0">
        <p className="break-words font-semibold text-slate-800">{title}</p>
        <p className="text-sm text-slate-500">{meta}</p>
      </div>
      <div className="flex gap-2">{children}</div>
    </li>
  );
}

function AddItem({ label, unassigned, onAdd }) {
  if (!unassigned.groups.length && !unassigned.surveys.length) return null;
  return (
    <label className="mt-3 block text-sm text-slate-600">
      加入班級或調查
      <select aria-label={label} className={input} value="" onChange={(e) => { const [kind, id] = e.target.value.split(':'); if (id) onAdd(kind, id); }}>
        <option value="">請選擇</option>
        {unassigned.groups.map((g) => <option key={g.id} value={`groups:${g.id}`}>班級：{g.name}</option>)}
        {unassigned.surveys.map((s) => <option key={s.id} value={`surveys:${s.id}`}>調查：{s.orgName} · {s.title}</option>)}
      </select>
    </label>
  );
}
