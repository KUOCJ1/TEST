import { previousOf } from '../utils/focusReport.js';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { getAssessment } from '../data/assessments/index.js';
import { aggregateStats, latestPerUser } from '../utils/analytics';
import { formatDate } from '../utils/format';
import LevelBadge from '../components/LevelBadge';
import LoadingState from '../components/LoadingState';
import PrintableReport from '../components/PrintableReport';

/** 附加問卷的班級總覽：完成名單、各構面平均、個人報告。只有這一份的資料，不和主要評量合併。 */
export default function ExtraAssessmentView({ group, assessmentId }) {
  const config = getAssessment(assessmentId);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null);
  useEffect(() => {
    let active = true;
    api.groupExtra(group.id, assessmentId).then((d) => active && setData(d)).catch((e) => active && setError(e.message || '載入失敗'));
    return () => { active = false; };
  }, [group.id, assessmentId]);
  const byUser = useMemo(() => new Map(latestPerUser(data?.submissions ?? []).map((s) => [s.userId, s])), [data]);
  const stats = useMemo(() => aggregateStats(data?.submissions ?? [], config), [data, config]);

  if (error) return <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600">{error}</p>;
  if (!data) return <LoadingState />;
  const open = openId ? byUser.get(openId) : null;
  const openUser = data.members.find((m) => m.id === openId);

  return (
    <section aria-label={config.NAME} className="space-y-4">
      <p className="text-sm text-slate-600">已完成 <strong className="text-lg text-slate-900">{byUser.size}</strong>／{data.members.length} 人。只計入學員以這個班名義交的結果。</p>

      {stats.respondents > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h4 className="mb-3 font-semibold text-slate-700">{config.PROFILE_MODE ? '各風格平均' : '各構面平均'}（{stats.respondents} 人）</h4>
          <ul className="space-y-2">
            {stats.dimensionAverages.map((d) => (
              <li key={d.id} className="grid grid-cols-[8rem_minmax(0,1fr)_3rem] items-center gap-3 text-sm sm:grid-cols-[14rem_minmax(0,1fr)_3rem]">
                <span className="text-slate-700">{d.subtitle ?? d.name}</span>
                <span className="h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true"><span className="block h-full rounded-full bg-ink-700" style={{ width: `${d.percent}%` }} /></span>
                <span className="text-right font-semibold text-slate-800">{d.percent}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
        {data.members.map((m) => {
          const s = byUser.get(m.id);
          return (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div className="min-w-0">
                <p className="font-semibold text-slate-800">{m.name}</p>
                <p className="text-sm text-slate-500">{s ? `${formatDate(s.createdAt)} 完成` : '尚未作答'}</p>
              </div>
              {s && (
                <div className="flex items-center gap-3">
                  <LevelBadge level={s.result.level} config={config} />
                  <button type="button" className="btn-secondary btn-sm" aria-label={`查看 ${m.name} 的報告`} onClick={() => setOpenId(m.id)}>查看報告</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {open && openUser && (
        <PrintableReport result={open.result} submissionId={open.id} previous={previousOf(data.submissions, open)} user={{ name: openUser.name, email: openUser.email }} submittedAt={open.createdAt} comments={open.comments} groupName={group.name} onClose={() => setOpenId(null)} />
      )}
    </section>
  );
}
