import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import LoadingState from '../components/LoadingState';
import ManagerPlanSection from './ManagerPlanSection';
import PlanNotes from './PlanNotes';
import { generalNotes } from './planText';
import RemindPanel from './RemindPanel';
import { formatDay } from '../utils/format';

function Bars({ items, others }) {
  const by = new Map((others ?? []).map((d) => [d.id, d.percent]));
  return (
    <ul className="mt-3 space-y-3">
      {items.map((d) => (
        <li key={d.id}>
          <div className="flex justify-between gap-3 text-sm text-slate-700"><span>{d.name}{d.rating ? `（${d.rating}）` : ''}</span><span className="shrink-0 tabular-nums">{others ? `自評 ${d.percent ?? '－'}%．他評 ${by.get(d.id) ?? '－'}%` : `${d.percent ?? '－'}%`}</span></div>
          <div className="mt-1 h-2 rounded-full bg-slate-100" aria-hidden="true"><div className="h-2 rounded-full bg-ink-700" style={{ width: `${d.percent ?? 0}%` }} /></div>
          {others && <div className="mt-1 h-2 rounded-full bg-slate-100" aria-hidden="true"><div className="h-2 rounded-full bg-brass-500" style={{ width: `${by.get(d.id) ?? 0}%` }} /></div>}
        </li>
      ))}
    </ul>
  );
}

const signed = (n) => (n > 0 ? `+${n}` : String(n));

export function SummaryCard({ s }) {
  return (
    <section className="card" aria-label={s.name}>
      <h3 className="text-base font-bold text-slate-800">{s.name}</h3>
      {!s.completed ? <p className="mt-2 text-sm text-slate-500">成員已同意分享，但還沒有完成這份評測。</p> : (
        <>
          <p className="text-xs text-slate-500">{formatDay(s.completedAt)} 完成</p>
          {s.kind === 'score' && (
            <>
              <p className="mt-3 text-sm text-slate-700">總分 <strong className="text-xl text-ink-700">{s.total ?? '－'}</strong>{s.maxScore ? `／${s.maxScore}` : ''}{s.level ? `．${s.level}` : ''}</p>
              <p className="mt-1 text-sm text-slate-600">相對較高：{s.highest.join('、')}；可以先發展：{s.lowest.join('、')}</p>
              {s.change && <p className="mt-1 text-sm text-slate-600">課前到課後：總分 {s.change.total.before} → {s.change.total.after}（{signed(s.change.total.after - s.change.total.before)}）</p>}
              <Bars items={s.dimensions} />
            </>
          )}
          {s.kind === 'style' && (
            <>
              {s.style && <p className="mt-3 text-lg font-bold text-ink-700">{s.style}</p>}
              {s.description && <p className="mt-1 text-sm leading-relaxed text-slate-600">{s.description}</p>}
              {s.advice && <p className="mt-2 text-sm leading-relaxed text-slate-600"><strong className="text-slate-700">相處與溝通：</strong>{s.advice}</p>}
              <p className="mt-1 text-xs text-slate-500">以上文字取自成員本人的報告，「您」指的是成員。</p>
              <Bars items={s.dimensions} />
              <p className="mt-3 text-xs text-slate-500">{s.note}</p>
            </>
          )}
          {s.kind === 'compass' && (
            <>
              <Bars items={s.dimensions} others={s.others} />
              <p className="mt-3 text-xs leading-relaxed text-slate-500">{s.others ? '他評是同儕與部屬合併的平均，固定在成員同意分享時的結果，之後新增的評分不會改變它。不含上級，也不含您自己給的評分。' : '他評目前無法顯示，所以只列自評。'}</p>
            </>
          )}
        </>
      )}
    </section>
  );
}

export default function TeamMemberPage() {
  const { learnerId } = useParams();
  const [params] = useSearchParams();
  const groupId = params.get('groupId') ?? '';
  const [data, setData] = useState(null);
  const [plan, setPlan] = useState(null);
  const [tab, setTab] = useState('summary');
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    api.teamMember(learnerId, groupId).then(async (d) => { const p = await api.teamPlan(learnerId, d.member.group.id); if (alive) { setData(d); setPlan(p); } }).catch((e) => alive && setError(e.message || '讀取失敗'));
    return () => { alive = false; };
  }, [learnerId, groupId]);
  const back = <Link to="/team" className="inline-flex min-h-[44px] items-center text-sm text-ink-700 underline underline-offset-2">返回我的團隊</Link>;
  if (error) return <main className="mx-auto max-w-3xl px-4 py-8">{back}<p role="alert" className="mt-3 text-sm text-slate-600">{error}</p></main>;
  if (!data) return <LoadingState />;
  const { member, summaries, notShared } = data;
  // 成員剛改過計畫：先換成新內容再讓主管決定要不要送，已經打的字會留著。
  const comment = async (itemId, text) => {
    try { setPlan(await api.addTeamPlanNote(learnerId, member.group.id, text, { itemId, rev: plan.rev })); } catch (e) {
      if (e.code === 'PLAN_CHANGED') await api.teamPlan(learnerId, member.group.id).then(setPlan).catch(() => {});
      throw e;
    }
  };
  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      {back}
      <header className="mb-5 mt-1">
        <h2 className="text-2xl font-bold text-slate-900">{member.name}</h2>
        <p className="mt-1 break-all text-sm text-slate-500">{member.group.name}．{member.email}</p>
        <p className="mt-1 text-sm text-slate-600">{member.assessment.name}：{member.assessment.completed ? '已完成' : '尚未完成'}</p>
      </header>
      <RemindPanel member={{ ...member, plan: plan?.status ?? 'none' }} remindAgainAt={data.remindAgainAt} />
      <div role="tablist" aria-label="成員資料" className="mb-4 flex gap-1 rounded-lg bg-slate-100 p-1">
        {[['summary', '評測摘要'], ['plan', '發展計畫'], ['notes', '追蹤紀錄']].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`min-h-[44px] flex-1 rounded-md px-2 text-sm font-semibold ${tab === id ? 'bg-white text-ink-700 shadow-sm' : 'text-slate-600'}`}>{label}</button>
        ))}
      </div>
      {tab === 'plan' && <ManagerPlanSection plan={plan} member={member} onComment={comment} onDecide={async (b) => setPlan(await api.decidePlan(learnerId, member.group.id, b))} />}
      {tab === 'notes' && (plan ? <PlanNotes notes={generalNotes(plan.notes)} hint={`您和 ${member.name} 都看得到、都能寫。這裡沒有私人筆記。`} onAdd={plan.status === 'done' ? null : async (t) => setPlan(await api.addTeamPlanNote(learnerId, member.group.id, t))} />
        : <p className="card text-sm text-slate-600">成員送出發展計畫之後，就可以在這裡一起記錄進展。</p>)}
      {tab === 'summary' && <section aria-label="評測摘要" className="space-y-4">
        {summaries.map((s) => <SummaryCard key={s.assessmentId} s={s} />)}
        {notShared.length > 0 && <p className="card text-sm leading-relaxed text-slate-600">{member.name} 沒有分享的評測：{notShared.join('、')}。是否分享由本人決定，請不要要求或施壓。</p>}
      </section>}
    </main>
  );
}
