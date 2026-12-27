import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { reportFilename, REPORT_KIND } from '../utils/reportFilename.js';
import { useReportFilename } from '../hooks/useReportFilename.js';
import { formatDate, formatDay } from '../utils/format';

const btn = { border: '1px solid rgba(255,255,255,0.25)', color: '#fff', padding: '8px 16px', borderRadius: 8, fontWeight: 700, fontSize: 13, cursor: 'pointer' };
const cell = { border: '1px solid #d3dad4', padding: '6px 8px', verticalAlign: 'top', textAlign: 'left' };

/** 發展計畫一頁列印版。不含任何評測分數，也不含追蹤紀錄。目標評語預設附上，列印前可以取消。 */
export default function PlanPrintable({ plan, name, groupName, managerName, onClose }) {
  const filename = reportFilename({ kind: REPORT_KIND.plan, groupName, subject: name });
  const print = useReportFilename(filename);
  useEffect(() => { document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = ''; }; }, []);
  const [withComments, setWithComments] = useState(true);
  const comments = (plan.notes ?? []).filter((n) => n.itemId);
  const portal = document.getElementById('report-portal');
  if (!portal) return null;
  const c = plan.content;
  return createPortal(
    <>
      <div className="report-toolbar">
        <div><span style={{ fontWeight: 700, fontSize: 14 }}>個人發展計畫</span><span style={{ fontSize: 11, opacity: 0.5, marginLeft: 10 }}>存檔檔名：{filename}.pdf</span></div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>{comments.length > 0 && <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, minHeight: 44 }}><input type="checkbox" checked={withComments} onChange={(e) => setWithComments(e.target.checked)} />附上目標評語</label>}<button type="button" onClick={print} style={{ ...btn, background: '#153f36' }}>列印 / 存為 PDF</button><button type="button" onClick={onClose} style={{ ...btn, background: 'transparent' }}>關閉</button></div>
      </div>
      <div style={{ background: '#fff', color: '#101f2d', fontFamily: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif', padding: '28px 40px', fontSize: 11, lineHeight: 1.6 }}>
        <h1 style={{ fontSize: 20, fontWeight: 800 }}>個人發展計畫</h1>
        <p style={{ marginTop: 4 }}>{name}．{groupName}{managerName ? `．主管：${managerName}` : ''}</p>
        <p>期間：{formatDay(c.startDate)}－{formatDay(c.endDate)}{plan.confirmedAt ? `．${formatDay(plan.confirmedAt)} 主管確認` : '．尚未經主管確認'}</p>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 12, tableLayout: 'fixed' }}>
          <thead><tr style={{ background: '#f0f3ef' }}>{[['目標', '25%'], ['行動', '28%'], ['成功指標', '17%'], ['需要的支持', '15%'], ['完成日', '15%']].map(([h, w]) => <th key={h} style={{ ...cell, width: w }}>{h}</th>)}</tr></thead>
          <tbody>{c.items.map((it) => (
            <tr key={it.id} style={{ breakInside: 'avoid', overflowWrap: 'anywhere' }}>
              <td style={cell}><strong>{it.goal}</strong>{it.dimensionName && <div style={{ color: '#414e48' }}>構面：{it.dimensionName}</div>}</td>
              <td style={cell}><ul style={{ listStyle: 'none' }}>{it.actions.map((a) => <li key={a.id}>{a.doneAt ? '☑' : '☐'} {a.text}</li>)}</ul></td>
              <td style={cell}>{it.metric}</td><td style={cell}>{it.support || '－'}</td><td style={{ ...cell, whiteSpace: 'nowrap' }}>{formatDay(it.dueDate)}</td>
            </tr>))}</tbody>
        </table>
        {withComments && comments.length > 0 && (
          <section style={{ marginTop: 16 }}>
            <h2 style={{ fontSize: 13, fontWeight: 800 }}>目標評語</h2>
            {comments.map((n) => (
              <div key={n.id} style={{ marginTop: 6, breakInside: 'avoid', overflowWrap: 'anywhere' }}>
                <div style={{ color: '#414e48' }}>{n.authorName}（{n.by === 'manager' ? '主管' : '員工'}）．{formatDate(n.at)}．目標：{n.goal}{c.items.some((i) => i.id === n.itemId) ? '' : '（已移除）'}</div>
                <div style={{ whiteSpace: 'pre-wrap' }}>{n.text}</div>
              </div>))}
          </section>)}
        <div style={{ display: 'flex', gap: 40, marginTop: 28 }}><span>員工簽名：________________</span><span>主管簽名：________________</span></div>
        <p style={{ marginTop: 16, color: '#414e48' }}>本計畫僅用於員工發展，不作為考核、調薪、升遷或解僱的依據。</p>
      </div>
    </>, portal);
}
