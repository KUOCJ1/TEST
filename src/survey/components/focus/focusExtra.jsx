import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { ScenarioPrint, ScenarioSection } from './ScenarioSection.jsx';

/** 題庫專屬的附加區塊：口袋卡（config.CARDS）與情境判讀（config.HAS_SCENARIOS，內容全部由伺服器給）。 */
export function FocusExtra({ config, submissionId, readOnly }) {
  return (<>
    {config.HAS_SCENARIOS && submissionId && <ScenarioSection submissionId={submissionId} readOnly={readOnly} />}
    {config.CARDS && <section aria-label={config.CARDS.title} className="rounded-xl bg-white p-4 ring-1 ring-paper-300"><h3 className="text-base font-bold text-slate-800">{config.CARDS.title}</h3>
      <div className="mt-2 grid gap-4 sm:grid-cols-2">{config.CARDS.groups.map((g) => <div key={g.title}><h4 className="text-sm font-bold text-slate-700">{g.title}</h4><dl className="mt-1 space-y-1.5 text-sm">{g.items.map(([k, v]) => <div key={k} className="flex gap-3"><dt className="w-12 shrink-0 font-bold text-ink-700">{k}</dt><dd className="text-slate-700">{v}</dd></div>)}</dl></div>)}</div></section>}
  </>);
}

export function FocusExtraPrint({ config, submissionId }) {
  return (<>
    {config.HAS_SCENARIOS && submissionId && <ScenarioPrint submissionId={submissionId} />}
    {config.CARDS && <div style={{ border: '1px solid #d3dad4', borderRadius: 8, padding: '12px 14px', breakInside: 'avoid' }}><h3 style={{ fontSize: 14, fontWeight: 800 }}>{config.CARDS.title}</h3>
      <div style={{ display: 'flex', gap: 18, marginTop: 6 }}>{config.CARDS.groups.map((g) => <div key={g.title} style={{ flex: 1, fontSize: 11, lineHeight: 1.7 }}><strong>{g.title}</strong>{g.items.map(([k, v]) => <div key={k} style={{ display: 'flex', gap: 8 }}><strong style={{ width: 42, flexShrink: 0, color: '#1a4a3b' }}>{k}</strong><span>{v}</span></div>)}</div>)}</div></div>}
  </>);
}

/** 班級報告的附加彙總：情境判讀的平均答對題數。伺服器 5 人以上才給，鎖住時沒有。 */
export function GroupExtra({ group, config }) {
  const [sc, setSc] = useState(null);
  useEffect(() => { if (!config.HAS_SCENARIOS) return undefined; let alive = true; api.leaderGroupScenarios(group.id).then((d) => alive && setSc(d)).catch(() => {}); return () => { alive = false; }; }, [config, group.id]);
  if (!sc?.enabled) return null;
  return <p><strong>情境判讀：</strong>{sc.hidden ? `作答不到 ${sc.min} 人，不顯示。` : `${sc.n} 人作答，平均答對 ${sc.averageCorrect.toFixed(1)}／${sc.total} 題（和構面分數分開計）。`}</p>;
}
