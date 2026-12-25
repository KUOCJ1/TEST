import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client';
import LoadingState from '../components/LoadingState';
import { useConfirm } from '../components/useConfirm';
import { GROUP_BY, STATUS } from './engagementText';
import { kindOf } from './surveyKinds';
import RosterPanel from './RosterPanel';
import EngagementReport from './EngagementReport';
import ActionsPanel from './ActionsPanel';

const TABS = [['roster', '名單與發送'], ['report', '結果'], ['actions', '焦點團體與行動']];

/** 一場匿名調查：名單與發送、結果、焦點團體與行動方案。 */
export default function EngagementDetail() {
  const { id } = useParams(); const navigate = useNavigate(); const confirm = useConfirm();
  const [data, setData] = useState(null); const [error, setError] = useState(''); const [tab, setTab] = useState(null);
  useEffect(() => { let alive = true; api.engagementGet(id).then((d) => alive && setData(d)).catch((e) => alive && setError(e.message)); return () => { alive = false; }; }, [id]);
  const back = <Link to={`/engagement${data?.survey.surveyType ? `?type=${data.survey.surveyType}` : ''}`} className="tap inline-flex items-center text-sm font-semibold text-slate-700 underline underline-offset-2">回到調查清單</Link>;
  if (error && !data) return <main className="mx-auto max-w-5xl px-4 py-8">{back}<p role="alert" className="mt-3 text-sm text-red-600">{error}</p></main>;
  if (!data) return <LoadingState />;
  const { survey: s } = data; const shown = tab ?? (s.status === 'closed' ? 'report' : 'roster');
  // 所有操作都回傳最新的整份資料；失敗時丟回給各區塊顯示。
  const call = async (path, method, body) => { const d = await api.engagementCall(id, path, method, body); const next = d.detail ?? (d.survey ? d : null); if (next) setData(next); return d; };
  const remove = async () => {
    if (!(await confirm({ title: '刪除整場調查', message: `「${s.title}」的名單、作答合計、焦點團體摘要與行動方案都會永久刪除，無法復原。`, confirmLabel: '永久刪除', danger: true }))) return;
    try { await api.engagementCall(id, '', 'DELETE'); navigate('/engagement'); } catch (e) { setError(e.message); }
  };
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      {back}
      <header className="mb-4 mt-2"><p className="text-sm text-slate-600">{s.orgName}{s.surveyType && s.surveyType !== 'engagement' && `．${kindOf(s.surveyType).label}`}</p><h2 className="text-2xl font-bold text-slate-900">{s.title}</h2>
        <p className="mt-1 text-sm text-slate-600">{STATUS[s.status]}．{GROUP_BY[s.groupBy]}．{s.startDate} 至 {s.endDate}{!['draft', 'pending'].includes(s.status) && !s.rosterPurged ? `．已填 ${s.answered}／${s.invited} 人` : ''}</p></header>
      <div role="tablist" aria-label="調查內容" className="mb-5 flex flex-wrap gap-2">{TABS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={shown === k} className={shown === k ? 'btn-primary btn-sm min-h-[44px]' : 'btn-secondary btn-sm min-h-[44px]'} onClick={() => setTab(k)}>{label}</button>)}</div>
      {shown === 'roster' && <RosterPanel data={data} call={call} confirm={confirm} />}
      {shown === 'report' && <EngagementReport survey={s} />}
      {shown === 'actions' && <ActionsPanel data={data} call={call} confirm={confirm} />}
      {error && <p role="alert" className="mt-4 text-sm text-red-600">{error}</p>}
      {data.isAdmin && <div className="mt-10 border-t border-slate-200 pt-4"><button type="button" className="btn-danger btn-sm" onClick={remove}>刪除整場調查</button></div>}
    </main>);
}
