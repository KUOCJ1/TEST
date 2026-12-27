import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { reportFilename, REPORT_KIND } from '../utils/reportFilename.js';
import { useReportFilename } from '../hooks/useReportFilename.js';
import { RATING, ratingText } from '../psysafe/psysafeText';
import { OUTCOME_REASON, answerRate, signed } from './engagementText';

const btn = { border: '1px solid rgba(255,255,255,0.25)', color: '#fff', padding: '8px 16px', borderRadius: 8, fontWeight: 700, fontSize: 13, cursor: 'pointer' };
const cell = { border: '1px solid #d3dad4', padding: '5px 7px', verticalAlign: 'top', textAlign: 'left' };
const h2 = { fontSize: 15, fontWeight: 800, marginTop: 18, color: '#1a4a3b', breakAfter: 'avoid' };
const Tag = ({ rating }) => <span style={{ background: RATING[rating].bg, color: RATING[rating].fg, borderRadius: 3, padding: '0 5px', fontSize: 9, fontWeight: 700, marginLeft: 5, whiteSpace: 'nowrap' }}>{RATING[rating].name}</span>;

/** 客戶版（A4）：全公司與 5 人以上的團隊。團隊只用代號；不含主管自評、主管姓名、文字題，也不說哪些團隊沒有顯示。 */
export default function PsysafePrintable({ survey: s, report, onClose }) {
  const filename = reportFilename({ kind: REPORT_KIND.psysafeClient, groupName: s.orgName, detail: s.title });
  const print = useReportFilename(filename);
  useEffect(() => { document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = ''; }; }, []);
  const portal = document.getElementById('report-portal');
  if (!portal) return null;
  const { bank, total, settings, compare } = report;
  const teams = report.units.filter((u) => u.visible && u.code).sort((a, b) => a.code.localeCompare(b.code, 'zh-Hant', { numeric: true }));
  const deltas = compare?.units ? Object.fromEntries(compare.units.map((u) => [u.id, u])) : null;
  const score = (v, d) => <><strong>{v.avg.toFixed(1)}</strong><Tag rating={v.rating} />{d !== undefined && <span style={{ display: 'block', color: '#414e48' }}>較上次 {signed(d)}</span>}</>;
  return createPortal(
    <>
      <div className="report-toolbar">
        <div><span style={{ fontWeight: 700, fontSize: 14 }}>盤點報告（客戶版）</span><span style={{ fontSize: 11, opacity: 0.5, marginLeft: 10 }}>存檔檔名：{filename}.pdf</span></div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}><button type="button" onClick={print} style={{ ...btn, background: '#153f36' }}>列印 / 存為 PDF</button><button type="button" onClick={onClose} style={{ ...btn, background: 'transparent' }}>✕ 關閉</button></div>
      </div>
      <div style={{ background: '#fff', color: '#101f2d', fontFamily: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif', fontSize: 11.5, lineHeight: 1.6, padding: '0 40px 28px' }}>
        <header style={{ background: '#1a4a3b', color: '#fff', padding: '40px 40px 32px', margin: '0 -40px' }}>
          <p style={{ fontSize: 13 }}>{s.orgName}</p>
          <h1 style={{ fontSize: 26, fontWeight: 800, marginTop: 6 }}>團隊心理安全感盤點報告</h1>
          <p style={{ marginTop: 8 }}>{s.title}．{s.startDate} 至 {s.endDate}</p>
        </header>
        <h2 style={h2}>整體指數 {total.index.avg.toFixed(1)}<Tag rating={total.index.rating} /></h2>
        <p>回收 {total.n}／{total.invited} 人（{answerRate(total)}%）。整體指數是六個構面平均的平均，1 到 5 分。{ratingText(settings)}</p>
        <h2 style={h2}>全公司六個構面</h2>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}><thead><tr style={{ background: '#f0f3ef' }}><th style={cell}>構面</th><th style={{ ...cell, width: '20%' }}>平均</th><th style={{ ...cell, width: '14%' }}>正向</th></tr></thead>
          <tbody>{bank.axes.map((a) => <tr key={a.id} style={{ breakInside: 'avoid' }}><td style={cell}><strong>{a.name}</strong><span style={{ display: 'block', color: '#414e48' }}>{a.description}</span></td><td style={cell}>{score(total.axes[a.id], deltas?.root?.axes[a.id])}</td><td style={cell}>{total.axes[a.id].positive}%</td></tr>)}</tbody></table>
        <p style={{ marginTop: 4, color: '#414e48' }}>正向是回答 4 或 5 分的比例（反向題已換算）。{compare && (deltas ? `與「${compare.previousTitle}」比較，只比兩次都滿 5 人的團隊。` : `${OUTCOME_REASON[compare.reason]}。`)}</p>
        <h2 style={h2}>各團隊</h2>
        {teams.length === 0 ? <p>這次沒有可以單獨顯示的團隊。</p> : <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6, fontSize: 10 }}><thead><tr style={{ background: '#f0f3ef' }}><th style={cell}>團隊</th><th style={cell}>整體指數</th>{bank.axes.map((a) => <th key={a.id} style={cell}>{a.name}</th>)}</tr></thead>
          <tbody>{teams.map((u) => <tr key={u.id} style={{ breakInside: 'avoid' }}><th scope="row" style={{ ...cell, whiteSpace: 'nowrap' }}>{u.code}</th><td style={cell}>{score(u.index, deltas?.[u.id]?.index)}</td>{bank.axes.map((a) => <td key={a.id} style={cell}>{score(u.axes[a.id], deltas?.[u.id]?.axes[a.id])}</td>)}</tr>)}</tbody></table></div>}
        <p style={{ marginTop: 6, color: '#414e48' }}>團隊以代號表示。人數不足或可能推算出個人的團隊不列出，只計入全公司。</p>
        <p style={{ marginTop: 14, color: '#414e48' }}>這是匿名填答的合計，用來討論團隊怎麼一起工作，不是個人或主管的考核依據。請不要從結果推測或追問是誰填的。</p>
      </div>
    </>, portal);
}
