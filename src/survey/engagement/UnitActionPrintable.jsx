import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api/client';
import { reportFilename, REPORT_KIND } from '../utils/reportFilename.js';
import { useReportFilename } from '../hooks/useReportFilename.js';
import { ACTION_STATUS, GROUP_NAME, HIDDEN, OUTCOME, OUTCOME_REASON, answerRate, signed, targetName } from './engagementText';

const btn = { border: '1px solid rgba(255,255,255,0.25)', color: '#fff', padding: '8px 16px', borderRadius: 8, fontWeight: 700, fontSize: 13, cursor: 'pointer' };
const cell = { border: '1px solid #d3dad4', padding: '5px 7px', verticalAlign: 'top', textAlign: 'left' };
const h2 = { fontSize: 14, fontWeight: 800, marginTop: 14 };

/** 一頁單位行動報告（A4）。單位看不到結果時，只列行動，不列分數。焦點團體摘要不放進來，避免被認出是誰說的。 */
export default function UnitActionPrintable({ data, unitId, unitName, onClose }) {
  const { survey: s, bank } = data;
  const [report, setReport] = useState(null); const [error, setError] = useState('');
  const filename = reportFilename({ kind: REPORT_KIND.engagementAction, groupName: s.orgName, subject: unitName, detail: s.title });
  const print = useReportFilename(filename);
  useEffect(() => { document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = ''; }; }, []);
  useEffect(() => { let alive = true; api.engagementCall(s.id, '/report', 'GET').then((d) => alive && setReport(d.report)).catch((e) => alive && setError(e.message)); return () => { alive = false; }; }, [s.id]);
  const portal = document.getElementById('report-portal');
  if (!portal) return null;
  const unit = report?.units.find((u) => u.id === unitId);
  const actions = data.actions.filter((a) => a.unitId === unitId);
  const items = unit?.visible ? bank.items.map((q, i) => ({ ...q, ...unit.items[i] })).sort((a, b) => b.avg - a.avg) : [];
  return createPortal(
    <>
      <div className="report-toolbar">
        <div><span style={{ fontWeight: 700, fontSize: 14 }}>{GROUP_NAME[s.groupBy]}行動報告</span><span style={{ fontSize: 11, opacity: 0.5, marginLeft: 10 }}>存檔檔名：{filename}.pdf</span></div>
        <div style={{ display: 'flex', gap: 10 }}><button type="button" onClick={print} disabled={!report} style={{ ...btn, background: '#153f36' }}>列印 / 存為 PDF</button><button type="button" onClick={onClose} style={{ ...btn, background: 'transparent' }}>關閉</button></div>
      </div>
      <div style={{ background: '#fff', color: '#101f2d', fontFamily: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif', padding: '28px 40px', fontSize: 11, lineHeight: 1.55 }}>
        <h1 style={{ fontSize: 20, fontWeight: 800 }}>{GROUP_NAME[s.groupBy]}行動報告：{unitName}</h1>
        <p style={{ marginTop: 4 }}>{s.orgName}．{s.title}．{s.startDate} 至 {s.endDate}</p>
        {error && <p>{error}</p>}
        <h2 style={h2}>調查結果</h2>
        {!report && !error && <p>讀取中…</p>}
        {report && !unit?.visible && <p>{HIDDEN}。</p>}
        {unit?.visible && <>
          <p>回收 {unit.n}／{unit.invited} 人（{answerRate(unit)}%）。{bank.axes.map((a) => `${a.name} ${unit.axes[a.id].avg.toFixed(1)}（正向 ${unit.axes[a.id].positive}%）`).join('、')}</p>
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6, tableLayout: 'fixed' }}><thead><tr style={{ background: '#f0f3ef' }}><th style={cell}>分數最高的 3 題</th><th style={cell}>分數最低的 3 題</th></tr></thead><tbody><tr>{[items.slice(0, 3), items.slice(-3).reverse()].map((list, i) => <td key={i} style={cell}><ul style={{ listStyle: 'none' }}>{list.map((q) => <li key={q.id}>{q.avg.toFixed(1)}：{q.text}</li>)}</ul></td>)}</tr></tbody></table>
        </>}
        <h2 style={h2}>行動方案</h2>
        {actions.length === 0 ? <p>還沒有行動方案。</p> : (
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6, tableLayout: 'fixed' }}>
            <thead><tr style={{ background: '#f0f3ef' }}>{[['對應面向或題目', '25%'], ['行動', '31%'], ['負責角色', '13%'], ['期限', '12%'], ['狀態', '8%'], ['複測', '11%']].map(([h, w]) => <th key={h} style={{ ...cell, width: w }}>{h}</th>)}</tr></thead>
            <tbody>{actions.map((a) => <tr key={a.id} style={{ breakInside: 'avoid', overflowWrap: 'anywhere' }}><td style={cell}>{targetName(bank, a.target)}</td><td style={cell}>{a.action}</td><td style={cell}>{a.ownerRole}</td><td style={{ ...cell, whiteSpace: 'nowrap' }}>{a.dueDate}</td><td style={cell}>{ACTION_STATUS[a.status]}</td><td style={cell}>{a.outcome.result ? `${OUTCOME[a.outcome.result]} ${signed(a.outcome.delta)}` : OUTCOME_REASON[a.outcome.reason] ?? OUTCOME_REASON.HIDDEN}</td></tr>)}</tbody>
          </table>)}
        <p style={{ marginTop: 14, color: '#414e48' }}>匿名調查，少於 5 人不顯示。平均 1 到 5 分，正向是回答 4 或 5 分的比例。複測平均差 {data.improveDelta} 分以上才標「有改善」或「變差」，這個門檻是參考值；差異不代表是單一行動造成的，也不作為個人或單位考核的依據。</p>
      </div>
    </>, portal);
}
