import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { reportFilename, REPORT_KIND } from '../utils/reportFilename.js';
import { useReportFilename } from '../hooks/useReportFilename.js';
import { GROUP_NAME, HIDDEN, OUTCOME_REASON, answerRate, signed } from './engagementText';
import { LIGHT, PREVENTION_NOTE, cutText } from './wpvText';

export const CLIENT_NOTE = '本報告為職場氛圍與預防準備的整體盤點，不是個案調查，也不是職場霸凌的認定';
const btn = { border: '1px solid rgba(255,255,255,0.25)', color: '#fff', padding: '8px 16px', borderRadius: 8, fontWeight: 700, fontSize: 13, cursor: 'pointer' };
const cell = { border: '1px solid #d3dad4', padding: '5px 7px', verticalAlign: 'top', textAlign: 'left' };
const h2 = { fontSize: 15, fontWeight: 800, marginTop: 18, color: '#1a4a3b', breakAfter: 'avoid' };
const Tag = ({ light }) => <span style={{ background: LIGHT[light].bg, color: LIGHT[light].fg, borderRadius: 3, padding: '0 5px', fontSize: 9, fontWeight: 700, marginLeft: 5, whiteSpace: 'nowrap' }}>{LIGHT[light].name}</span>;

/** 健檢的客戶版報告（A4；窄螢幕自動縮成單欄閱讀）。不含文字題原文，也不提供任何人數以外的經歷資料。 */
export default function WpvPrintable({ survey: s, report, onClose }) {
  const [agreed, setAgreed] = useState(false); // 預約按鈕要客戶同意才放（規格書第 7 節）
  const filename = reportFilename({ kind: REPORT_KIND.wpvClient, groupName: s.orgName, detail: s.title });
  const print = useReportFilename(filename);
  useEffect(() => { document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = ''; }; }, []);
  const portal = document.getElementById('report-portal');
  if (!portal) return null;
  const { bank, total, experience: e, compare } = report; const word = GROUP_NAME[report.groupBy];
  const deltas = compare?.units ? Object.fromEntries(compare.units.map((u) => [u.id, u.axes])) : null;
  const score = (v, delta) => (v.hidden ? '不顯示' : <><strong>{v.avg.toFixed(1)}</strong><Tag light={v.light} />{delta !== undefined && <span style={{ display: 'block', color: '#414e48' }}>較上次 {signed(delta)}</span>}</>);
  return createPortal(
    <>
      <div className="report-toolbar">
        <div><span style={{ fontWeight: 700, fontSize: 14 }}>健檢報告（客戶版）</span><span style={{ fontSize: 11, opacity: 0.5, marginLeft: 10 }}>存檔檔名：{filename}.pdf</span></div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          {report.bookingUrl && <label style={{ display: 'inline-flex', minHeight: 44, alignItems: 'center', gap: 6, fontSize: 13 }}><input type="checkbox" checked={agreed} onChange={(ev) => setAgreed(ev.target.checked)} />客戶同意在最後一頁放預約按鈕</label>}
          <button type="button" onClick={print} style={{ ...btn, background: '#153f36' }}>列印 / 存為 PDF</button><button type="button" onClick={onClose} style={{ ...btn, background: 'transparent' }}>✕ 關閉</button>
        </div>
      </div>
      <div style={{ background: '#fff', color: '#101f2d', fontFamily: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif', fontSize: 11.5, lineHeight: 1.6, padding: '0 40px 28px' }}>
        <header style={{ background: '#1a4a3b', color: '#fff', padding: '40px 40px 32px', margin: '0 -40px' }}>
          <p style={{ fontSize: 13 }}>{s.orgName}</p>
          <h1 style={{ fontSize: 26, fontWeight: 800, marginTop: 6 }}>職場不法侵害風險健檢報告</h1>
          <p style={{ marginTop: 8 }}>{s.title}．{s.startDate} 至 {s.endDate}</p>
          <p style={{ marginTop: 18, border: '1px solid rgba(255,255,255,0.5)', padding: '10px 14px', fontWeight: 700 }}>{CLIENT_NOTE}。</p>
        </header>
        <h2 style={h2}>整體判讀：{report.overall.label}</h2>
        <p>回收 {total.n}／{total.invited} 人（{answerRate(total)}%）。{cutText(report.settings)}</p>
        {report.overall.reasons.length > 0 && <ul style={{ listStyle: 'disc', paddingLeft: 18 }}>{report.overall.reasons.map((x) => <li key={x}>{x}</li>)}</ul>}
        <h2 style={h2}>全公司六個構面</h2>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}><thead><tr style={{ background: '#f0f3ef' }}><th style={cell}>構面</th><th style={{ ...cell, width: '18%' }}>平均</th><th style={{ ...cell, width: '14%' }}>正向</th></tr></thead>
          <tbody>{bank.axes.map((a) => <tr key={a.id} style={{ breakInside: 'avoid' }}><td style={cell}><strong>{a.name}</strong><span style={{ display: 'block', color: '#414e48' }}>{a.description}</span></td><td style={cell}>{score(total.axes[a.id], deltas?.root?.[a.id])}</td><td style={cell}>{total.axes[a.id].hidden ? '—' : `${total.axes[a.id].positive}%`}</td></tr>)}</tbody></table>
        <p style={{ marginTop: 4, color: '#414e48' }}>平均 1 到 5 分，越高代表保護越好；正向是回答 4 或 5 分的比例（反向題已換算）。{compare && (deltas ? `與「${compare.previousTitle}」比較，只比兩次都看得到的${word}。` : `${OUTCOME_REASON[compare.reason]}。`)}</p>
        <h2 style={h2}>各{word}</h2>
        <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6, fontSize: 10 }}><thead><tr style={{ background: '#f0f3ef' }}><th style={cell}>{word}</th>{bank.axes.map((a) => <th key={a.id} style={cell}>{a.name}</th>)}</tr></thead>
          <tbody>{report.units.filter((u) => u.id !== 'root').map((u) => <tr key={u.id} style={{ breakInside: 'avoid', overflowWrap: 'anywhere' }}><th scope="row" style={{ ...cell, paddingLeft: 7 + ((u.depth ?? 1) - 1) * 10 }}>{u.name}</th>{u.visible ? bank.axes.map((a) => <td key={a.id} style={cell}>{score(u.axes[a.id], deltas?.[u.id]?.[a.id])}</td>) : <td colSpan={bank.axes.length} style={cell}>{HIDDEN}</td>}</tr>)}</tbody></table></div>
        <h2 style={h2}>經歷與來源（全公司，過去 6 個月）</h2>
        {e.hidden ? <p>回覆不到 {e.min} 人，為保護匿名不顯示。</p> : <>
          <p>自己有過任一種：{e.any ?? HIDDEN}；其中大約每月以上：{e.monthly ?? HIDDEN}。以 5% 為一級的區間表示，不提供人數。</p>
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}><thead><tr style={{ background: '#f0f3ef' }}><th style={cell}>情況</th><th style={{ ...cell, width: '16%' }}>曾經有過</th><th style={{ ...cell, width: '18%' }}>大約每月以上</th></tr></thead>
            <tbody>{e.items.map((x) => <tr key={x.id} style={{ breakInside: 'avoid' }}><td style={cell}>{bank.experience.find((q) => q.id === x.id).text}</td>{x.hidden ? <td colSpan={2} style={cell}>{HIDDEN}</td> : <><td style={cell}>{x.any}</td><td style={cell}>{x.monthly}</td></>}</tr>)}</tbody></table>
          <p style={{ marginTop: 6 }}>主要來源（可複選，占全體填答者）：{e.sources ? e.sources.map((x) => `${x.label} ${x.share}`).join('、') : HIDDEN}。</p>
        </>}
        <h2 style={h2}>公司該有的預防措施</h2>
        <p>{PREVENTION_NOTE}</p>
        {report.prevention.map((p) => <div key={p.min} style={{ marginTop: 6, breakInside: 'avoid' }}><strong>{p.title}</strong><ul style={{ listStyle: 'disc', paddingLeft: 18 }}>{p.items.map((x) => <li key={x}>{x}</li>)}</ul></div>)}
        <p style={{ marginTop: 14, color: '#414e48' }}>匿名調查，少於 5 人的{word}不顯示。請不要從結果推測或追問是誰填的。</p>
        {agreed && report.bookingUrl && (
          <section aria-label="下一步" style={{ breakBefore: 'page', paddingTop: 24, marginTop: 24 }}>
            <h2 style={h2}>下一步</h2>
            <p>這次的判讀是「{report.overall.label}」。可以先預約 30 分鐘線上診斷，一起看結果、排出優先順序。</p>
            <p style={{ marginTop: 14 }}><a href={report.bookingUrl} target="_blank" rel="noreferrer" style={{ display: 'inline-block', background: '#153f36', color: '#fff', padding: '12px 22px', borderRadius: 8, fontWeight: 700 }}>預約 30 分鐘線上診斷</a></p>
          </section>)}
      </div>
    </>, portal);
}
