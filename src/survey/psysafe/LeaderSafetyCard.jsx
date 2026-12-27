import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { useFeatures } from '../hooks/useFeatures';

/** 首頁入口：被設為團隊負責人的人才會出現。 */
export default function LeaderSafetyCard() {
  const { psysafe: on } = useFeatures(); const [rows, setRows] = useState([]);
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    api.psysafeMine().then((r) => alive && setRows(r)).catch(() => {});
    return () => { alive = false; };
  }, [on]);
  if (!rows.length) return null;
  const todo = rows.filter((s) => s.status === 'open' && !s.submitted);
  return (
    <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6"><section className="card" aria-label="團隊心理安全感盤點">
      <h3 className="text-base font-bold text-slate-700">團隊心理安全感盤點（主管版）</h3>
      <p className="mt-1 text-sm text-slate-600">{todo.length ? `「${todo[0].team}」的主管版等你填寫，${todo[0].endDate} 截止。` : '你是團隊負責人，截止後可以在這裡看團隊的彙總。'}</p>
      <Link to={rows.length === 1 ? `/team-safety/${rows[0].id}` : '/team-safety'} className="btn-primary btn-sm mt-3 inline-flex">{todo.length ? '去填寫' : '查看'}</Link>
    </section></div>);
}
