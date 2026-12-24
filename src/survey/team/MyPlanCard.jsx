import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { useFeatures } from '../hooks/useFeatures';
import { PLAN_STATUS } from './planText';

/** 「我的學習」裡的入口：有主管（或以前有過計畫）才出現。 */
export default function MyPlanCard() {
  const { manager: on } = useFeatures();
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    Promise.resolve(api.myPlans()).then((d) => alive && setData(d)).catch(() => {});
    return () => { alive = false; };
  }, [on]);
  if (!data?.eligible.length && !data?.plans.length) return null;
  const plan = data.plans.find((p) => p.status !== 'done') ?? data.plans[0];
  return (
    <section className="card mb-6" aria-label="個人發展計畫">
      <h3 className="text-base font-bold text-slate-700">個人發展計畫</h3>
      <p className="mt-1 text-sm text-slate-600">{plan ? `目前狀態：${PLAN_STATUS[plan.status]}` : `和主管 ${data.eligible[0].managerName} 約好接下來 6 個月要發展什麼。`}</p>
      <div className="mt-3 flex flex-wrap gap-3"><Link to="/my-plan" className="btn-primary btn-sm">{plan ? '查看計畫' : '開始擬計畫'}</Link>{data.eligible.length > 0 && <Link to="/profile#my-manager" className="btn-secondary btn-sm">主管可以看到什麼</Link>}</div>
    </section>
  );
}
