import { useEffect, useState } from 'react';
import { api } from '../api/client';
import LoadingState from '../components/LoadingState';
import { reportFilename } from '../utils/reportFilename';
import { groupWordOf, kindOf } from './surveyKinds';
import { LeaderGapSection, PsysafeOverview } from './PsysafeSections';
import PsysafePrintable from './PsysafePrintable';
import { ExperienceSection, LightTag, OverallSection, PreventionSection } from './WpvSections';
import WpvPrintable from './WpvPrintable';
import { HIDDEN, OUTCOME_REASON, answerRate, downloadReport, signed } from './engagementText';

function GroupTable({ title, rows, axes, deltas, teamOnly }) {
  const th = 'whitespace-nowrap px-2 py-2 sm:px-3 text-left font-semibold';
  return (
    <section aria-label={title} className="card">
      <h3 className="text-lg font-bold text-slate-900">{title}</h3>
      <div className="relative mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label={`${title}表格`}><table className="w-full text-sm text-slate-800"><thead><tr className="border-b border-slate-300"><th className={th}>名稱</th><th className={th}>回收</th>{axes.map((a) => <th key={a.id} className={th}>{a.name}</th>)}</tr></thead>
        <tbody>{rows.map((u) => (
          <tr key={u.id} className="border-b border-slate-200 align-top"><th scope="row" className="min-w-[5rem] break-words px-2 py-2 text-left font-medium" style={{ overflowWrap: 'anywhere', paddingLeft: 8 + (u.depth ?? 0) * 14 }}>{u.name}</th>
            {u.visible ? <><td className="whitespace-nowrap px-2 py-2 sm:px-3">{u.n}／{u.invited} 人<span className="block text-slate-600">{answerRate(u)}%</span></td>{axes.map((a) => u.axes[a.id].hidden ? <td key={a.id} className="px-2 py-2 text-slate-600 sm:px-3">不顯示</td> : <td key={a.id} className="whitespace-nowrap px-2 py-2 sm:px-3"><strong>{u.axes[a.id].avg.toFixed(1)}</strong>{u.axes[a.id].light && <LightTag light={u.axes[a.id].light} />}<span className="block text-slate-600"><span className="sr-only sm:not-sr-only">正向 </span>{u.axes[a.id].positive}%</span>{deltas?.[u.id] && <span className="block text-slate-600">較上次 {signed(deltas[u.id].axes[a.id])}</span>}</td>)}</> : <td colSpan={axes.length + 1} className="px-2 py-2 sm:px-3 text-slate-600">{HIDDEN}{!teamOnly && `（受邀 ${u.invited} 人）`}</td>}</tr>))}</tbody></table></div>
    </section>);
}

/** 截止後的結果。所有遮蔽都在伺服器完成，這裡只顯示收到的內容。 */
export default function EngagementReport({ survey }) {
  const [report, setReport] = useState(null); const [error, setError] = useState(''); const [who, setWho] = useState('unit:root'); const [comments, setComments] = useState(null); const [exportError, setExportError] = useState('');
  const [printing, setPrinting] = useState(false);
  const ready = survey.status === 'closed';
  useEffect(() => { if (!ready) return undefined; let alive = true; api.engagementCall(survey.id, '/report', 'GET').then((d) => alive && setReport(d.report)).catch((e) => alive && setError(e.message)); return () => { alive = false; }; }, [survey.id, ready]);
  if (!ready) return <div className="card text-sm text-slate-700">截止後才能看結果。填答期間不顯示任何分數，避免從變化推測個人答案。</div>;
  if (error) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (!report) return <LoadingState />;
  if (!report.total) return <div className="card text-sm text-slate-700">回覆不到 {report.minGroup} 人，為保護匿名不顯示結果。</div>;
  const { bank } = report;
  const word = groupWordOf(report);
  const groups = report.units.filter((g) => g.visible);
  const group = groups.find((g) => g.id === who) ?? groups[0];
  const wpv = report.surveyType === 'wpv'; const psysafe = report.surveyType === 'psysafe';
  const items = bank.items.map((q, i) => ({ ...q, ...group.items[i] })).filter((q) => !q.hidden).sort((a, b) => b.avg - a.avg || b.positive - a.positive);
  const deltas = report.compare?.units ? Object.fromEntries(report.compare.units.map((u) => [u.id, u])) : null;
  const itemDelta = deltas?.[group.id]?.items;
  const pick = (title, rows) => <div><h4 className="text-sm font-bold text-slate-800">{title}</h4><ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-slate-700">{rows.map((q) => <li key={q.id}>{q.text}（{q.avg.toFixed(1)}）</li>)}</ol></div>;
  return (
    <div className="space-y-5">
      {wpv && <OverallSection report={report} onPrint={() => setPrinting(true)} />}
      {psysafe && <><PsysafeOverview report={report} onPrint={() => setPrinting(true)} /><LeaderGapSection report={report} /></>}
      <section aria-label="整體結果" className="card">
        <h3 className="text-lg font-bold text-slate-900">整體</h3>
        <p className="mt-1 text-sm text-slate-600">回收 {report.total.n}／{report.total.invited} 人（{answerRate(report.total)}%）。平均 1 到 5 分；正向是回答 4 或 5 分的比例。{wpv && '反向題已換算，分數越高代表保護越好。'}{psysafe && '反向題已換算，分數越高越好。'}</p>
        <dl className="mt-3 grid gap-4 sm:grid-cols-2">{bank.axes.map((a) => { const v = report.total.axes[a.id]; if (v.hidden) return <div key={a.id}><dt className="text-sm font-semibold text-slate-800">{a.name}</dt><dd className="mt-1 text-sm text-slate-600">{HIDDEN}</dd></div>; return <div key={a.id}><dt className="text-sm font-semibold text-slate-800">{a.name}<span className="font-normal text-slate-600">：{a.description}</span></dt><dd className="mt-1"><span className="text-2xl font-bold text-slate-900">{v.avg.toFixed(1)}</span><span className="ml-2 text-sm text-slate-700">正向 {v.positive}%</span>{v.light && <LightTag light={v.light} />}<span className="mt-2 block h-2 rounded-full bg-slate-200" aria-hidden="true"><span className="block h-2 rounded-full bg-ink-700" style={{ width: `${v.positive}%` }} /></span></dd></div>; })}</dl>
        {report.compare && <p className="mt-3 text-sm text-slate-700">{deltas ? `與「${report.compare.previousTitle}」比較。兩次都滿 ${report.minGroup} 人的${word}才比較，差異不代表是某個行動造成的。` : OUTCOME_REASON[report.compare.reason]}</p>}
        <button type="button" className="btn-secondary mt-4" onClick={() => { setExportError(''); downloadReport(report, reportFilename({ kind: kindOf(report.surveyType).excel, groupName: survey.orgName, detail: survey.title })).catch(() => setExportError('匯出失敗，請再試一次。')); }}>匯出彙總 Excel</button>
        {exportError && <p role="alert" className="mt-2 text-sm text-red-600">{exportError}</p>}
      </section>
      {wpv && <><ExperienceSection report={report} /><PreventionSection report={report} /></>}
      <GroupTable title={`各${word}`} rows={report.units} axes={bank.axes} deltas={deltas} teamOnly={psysafe} />
      <p className="text-sm text-slate-600">有些{word}雖然滿 5 人也不顯示，因為從其他數字相減就能推出更小的一組。同一場只看{word}，也是為了避免相減推出個人。</p>
      <section aria-label="各題結果" className="card">
        <h3 className="text-lg font-bold text-slate-900">各題</h3>
        <label className="mt-3 block text-sm font-medium text-slate-700">看哪個{word}<select className="input mt-1 block sm:max-w-sm" value={group.id} onChange={(e) => setWho(e.target.value)}>{groups.map((g) => <option key={g.id} value={g.id}>{g.id === 'root' ? `${g.name}（整體）` : g.id.replaceAll('/', '．')}</option>)}</select></label>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">{pick('最高的 3 題', items.slice(0, 3))}{pick('最低的 3 題', items.slice(-3).reverse())}</div>
        <ul className="mt-4 divide-y divide-slate-200 border-t border-slate-200">{items.map((q) => <li key={q.id} className="flex items-start justify-between gap-4 py-2 text-sm"><span className="text-slate-800">{q.text}<span className="block text-slate-600">{bank.axes.find((a) => a.id === q.axis).name}</span></span><span className="shrink-0 text-right text-slate-900"><strong>{q.avg.toFixed(1)}</strong><span className="block text-slate-600">正向 {q.positive}%</span>{itemDelta && <span className="block text-slate-600">較上次 {signed(itemDelta[q.id])}</span>}</span></li>)}</ul>
      </section>
      {(!wpv || survey.openEnabled) && <section aria-label="文字題" className="card">
        <h3 className="text-lg font-bold text-slate-900">文字題原文</h3>
        <p className="mt-1 text-sm text-slate-600">順序已打散，不標單位。內容可能讓人認出寫的人，請勿把原文轉給客戶或主管，也不要追問是誰寫的。</p>
        {!comments ? <button type="button" className="btn-secondary mt-3" onClick={() => api.engagementCall(survey.id, '/comments', 'GET').then((d) => setComments(d.questions)).catch((e) => setError(e.message))}>看文字題</button>
          : comments.map((q) => <div key={q.id} className="mt-4"><h4 className="text-sm font-bold text-slate-800">{q.text}</h4>{q.hidden ? <p className="mt-1 text-sm text-slate-600">不到 5 則，不顯示。</p> : <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">{q.texts.map((t, i) => <li key={i} className="whitespace-pre-wrap break-words">{t}</li>)}</ul>}</div>)}
      </section>}
      {printing && psysafe && <PsysafePrintable survey={survey} report={report} onClose={() => setPrinting(false)} />}
      {printing && wpv && <WpvPrintable survey={survey} report={report} onClose={() => setPrinting(false)} />}
    </div>);
}
