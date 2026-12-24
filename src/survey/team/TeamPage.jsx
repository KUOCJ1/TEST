import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { api } from '../api/client';
import LoadingState from '../components/LoadingState';
import { PLAN_STATUS_MANAGER } from './planText';
import { formatDay } from '../utils/format';

const period = (g) => (g.startDate || g.endDate ? `${g.startDate ? formatDay(g.startDate) : '未定'}－${g.endDate ? formatDay(g.endDate) : '未定'}` : '期間未設定');

/** 主管的「我的團隊」：待辦與部屬清單。不做團隊平均、不排名。 */
export default function TeamPage() {
  const [members, setMembers] = useState(null);
  const [error, setError] = useState('');
  const [groupId, setGroupId] = useState('');
  useEffect(() => {
    let alive = true;
    api.team().then((m) => alive && setMembers(m)).catch((e) => alive && setError(e.message || '讀取失敗'));
    return () => { alive = false; };
  }, []);
  if (error) return <main className="mx-auto max-w-4xl px-4 py-8"><p role="alert" className="text-sm text-red-600">{error}</p></main>;
  if (!members) return <LoadingState />;
  const groups = [...new Map(members.map((m) => [m.group.id, m.group])).values()];
  const shown = groupId ? members.filter((m) => m.group.id === groupId) : members;
  const todos = [{ label: '發展計畫等您確認', n: shown.filter((m) => m.plan === 'submitted').length }, { label: '有逾期行動', n: shown.filter((m) => m.planProgress?.overdue).length }, { label: '發展計畫超過 30 天沒更新', n: shown.filter((m) => m.planProgress?.stale).length }, { label: '還沒完成評測', n: shown.filter((m) => !m.assessment.completed).length }];
  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <header className="mb-5">
        <h2 className="text-2xl font-bold text-slate-900">我的團隊</h2>
        <p className="mt-1 text-sm text-slate-500">您負責的成員與他們的進度。評測摘要由成員本人決定是否分享，內容只用於員工發展。</p>
      </header>
      {members.length === 0 ? <div className="card text-sm text-slate-600">目前沒有指派給您的成員。如果您應該看得到某位成員，請聯絡課程教練。</div> : (
        <>
          {groups.length > 1 && (
            <label className="mb-4 block text-sm font-medium text-slate-600">班級
              <select className="input mt-1 w-full sm:max-w-sm" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                <option value="">全部班級</option>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </label>
          )}
          <section aria-label="待辦" className="card mb-5">
            <h3 className="text-base font-bold text-slate-700">現在要留意</h3>
            <ul className="mt-2 space-y-1 text-sm text-slate-600">
              {todos.some((t) => t.n) ? todos.filter((t) => t.n).map((t) => <li key={t.label}>{t.label}：<strong className="text-slate-800">{t.n} 位</strong></li>) : <li>目前沒有需要處理的事。</li>}
            </ul>
          </section>
          <ul className="grid gap-3 sm:grid-cols-2" aria-label="成員">
            {shown.map((m) => (
              <li key={`${m.group.id}-${m.learnerId}`}>
                <Link to={`/team/${m.learnerId}?groupId=${m.group.id}`} className="card flex h-full items-center justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block font-semibold text-slate-800">{m.name}</span>
                    <span className="block break-all text-xs text-slate-500">{m.email}</span>
                    <span className="mt-1 block text-xs text-slate-500">{m.group.name}．{period(m.group)}</span>
                    <span className="mt-2 block text-sm text-slate-700">{m.assessment.name}：{m.assessment.completed ? '已完成' : '尚未完成'}</span>
                    <span className="block text-sm text-slate-700">發展計畫：{PLAN_STATUS_MANAGER[m.plan] ?? PLAN_STATUS_MANAGER.none}</span>
                    {m.planProgress && <span className="block text-sm text-slate-700">完成 {m.planProgress.done}／{m.planProgress.total} 個行動（{Math.round((m.planProgress.done / m.planProgress.total) * 100)}%）</span>}
                    {m.planProgress?.nextDue && <span className={`block text-sm ${m.planProgress.overdue ? 'font-semibold text-amber-800' : 'text-slate-700'}`}>{m.planProgress.overdue ? `已逾期，原訂 ${formatDay(m.planProgress.nextDue)} 完成` : `下一個到期日：${formatDay(m.planProgress.nextDue)}`}</span>}
                    <span className="block text-sm text-slate-700">評測摘要：{m.sharedCount ? `已分享 ${m.sharedCount} 份` : '尚未分享'}</span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
