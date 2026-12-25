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
function ScenarioGroup({ group, config }) {
  const [sc, setSc] = useState(null);
  useEffect(() => { if (!config.HAS_SCENARIOS) return undefined; let alive = true; api.leaderGroupScenarios(group.id).then((d) => alive && setSc(d)).catch(() => {}); return () => { alive = false; }; }, [config, group.id]);
  if (!sc?.enabled) return null;
  return <p><strong>情境判讀：</strong>{sc.hidden ? `作答不到 ${sc.min} 人，不顯示。` : `${sc.n} 人作答，平均答對 ${sc.averageCorrect.toFixed(1)}／${sc.total} 題（和構面分數分開計）。`}</p>;
}

const list = (rows) => rows.filter((x) => x.percent > 0).sort((a, b) => b.percent - a.percent).map((x) => `${x.label} ${x.percent}%`).join('、');
/** 班級報告的附加彙總：個人 AI 應用力自評的職務、頻率、需求與 F4 整體比例（F4 只有區間）。伺服器 5 人以上才給。 */
function AiIndividualGroup({ group, config }) {
  const [d, setD] = useState(null);
  useEffect(() => { if (config.ID !== 'ai-individual') return undefined; let alive = true; api.aiGroupSummary(group.id).then((x) => alive && setD(x)).catch(() => {}); return () => { alive = false; }; }, [config.ID, group.id]);
  if (!d || d.hidden) return null;
  return (<>
    <p><strong>最希望 AI 先改善的工作：</strong>{list(d.needs)}</p>
    <p><strong>過去一個月的使用頻率：</strong>{d.frequency.map((x) => `${x.label} ${x.percent}%`).join('、')}</p>
    {d.jobs.length > 0 && <p><strong>職務類別（5 人以上才列）：</strong>{d.jobs.map((x) => `${x.label} ${x.n} 人`).join('、')}</p>}
    {d.pastedBand && <p><strong>資料安全：</strong>表示曾為了趕時間，把公司內部資料貼進個人 AI 帳號的人，占全體的比例落在「{d.pastedBand}」。只給區間，不分部門與職務，請用來安排宣導，不要用來追查個人。</p>}
  </>);
}

/** 班級報告的附加彙總：依題庫各自判斷要不要顯示。 */
export function GroupExtra(props) {
  return <><ScenarioGroup {...props} /><AiIndividualGroup {...props} /></>;
}
