import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer } from 'lucide-react';
import { api } from '../api/client';
import RadarChart from '../components/RadarChart';
import { useReportFilename } from '../hooks/useReportFilename';
import { cleanPart } from '../utils/reportFilename';
import { signedDelta } from '../utils/focusReport';
import { getAssessment } from '../data/assessments';
import { formatDate, toDateInputValue } from '../utils/format';

const f1 = (n) => (n == null ? '—' : n.toFixed(1));

function Body({ c }) {
  const config = getAssessment('ai-individual'); const color = new Map(config.DIMENSIONS.map((d) => [d.id, d.color])); const staff = c.staff.hidden ? null : c.staff;
  const dims = (c.exec?.dims ?? []).map((d) => ({ id: d.id, name: d.name, subtitle: d.name, color: color.get(d.id), percent: (d.avg ?? 0) * 20 }));
  return (
    <article aria-label="公司與員工對照報告" className="space-y-4 bg-white p-5 text-sm text-slate-800">
      <header><h3 className="text-lg font-bold text-slate-900">{c.project.name}：高層看法與員工實況</h3>
        <p className="mt-1 text-slate-600">兩份題目不同，對照是方向參考，不能當成同一把尺的分數。</p></header>
      {!c.exec && <p role="note" className="rounded-lg bg-slate-50 p-3">{c.starterOnly ? '這個專案的企業評測是起步版，構面不同，不能對照。請改做完整版。' : '這個專案還沒有指派企業 AI 成熟度的作答。到「全部作答」選客戶專案。'}</p>}
      {!staff && <p role="note" className="rounded-lg bg-slate-50 p-3">員工完成人數少於 {c.staff.min} 位，為保護個人資料不顯示員工平均與落差。</p>}
      {c.exec && <p className="text-slate-600">高層：{formatDate(c.exec.submittedAt)} 送出的完整版，一位主管代表公司作答{staff && `；員工：${staff.n} 人完成的平均`}。</p>}
      {c.exec && <div className="flex flex-wrap items-center gap-6">
        <div className="mx-auto w-full max-w-sm"><RadarChart dimensions={dims} compare={staff ? staff.dims.map((d) => ({ id: d.id, percent: (d.avg ?? 0) * 20 })) : null} compareLabel="員工平均" zhLabels size={260} /><p className="text-center text-xs text-slate-600">實線：高層{staff && '；虛線：員工平均'}</p></div>
        <div className="min-w-0 flex-1 basis-72 overflow-x-auto"><table className="w-full text-left"><caption className="sr-only">六構面對照（1 到 5 分）</caption>
          <thead><tr className="border-b border-slate-300 text-xs text-slate-600"><th scope="col" className="py-2">構面</th><th scope="col">高層</th><th scope="col">員工</th><th scope="col">差距</th></tr></thead>
          <tbody>{c.exec.dims.map((d) => { const s = staff?.dims.find((x) => x.id === d.id); const g = c.gaps?.find((x) => x.id === d.id); return (
            <tr key={d.id} className="border-b border-slate-100"><th scope="row" className="py-2 pr-2 font-semibold">{d.name}<span className="block text-xs font-normal text-slate-600">員工題：{config.DIMENSIONS.find((x) => x.id === d.id)?.name}</span></th><td>{f1(d.avg)}</td><td>{f1(s?.avg)}</td><td>{g?.diff == null ? '—' : signedDelta(g.diff)}{g?.note && <strong className="block text-xs">{g.note}</strong>}</td></tr>); })}</tbody></table>
          <p className="mt-1 text-xs text-slate-600">差距是高層減員工；相差 {c.threshold} 分以上才標示（參考值）。</p></div></div>}
      {c.exec && staff && <section aria-label="需求對照"><h4 className="font-bold text-slate-900">最希望 AI 先改善的工作</h4>
        <ul className="mt-2 divide-y divide-slate-100">{staff.needs.filter((x) => x.percent > 0 || c.exec.needs.includes(x.label)).sort((a, b) => b.percent - a.percent).map((x) => <li key={x.label} className="flex justify-between gap-3 py-1.5"><span>{x.label}</span><span className="text-right">員工 {x.percent}%{c.exec.needs.includes(x.label) && <strong className="ml-2">高層有選</strong>}</span></li>)}</ul></section>}
    </article>);
}

const btn = { border: '1px solid rgba(255,255,255,0.25)', color: '#fff', padding: '8px 16px', borderRadius: 8, fontWeight: 700, fontSize: 13, cursor: 'pointer' };
/** 列印預覽。報告層一有內容就蓋滿畫面（index.css 的 #report-portal），所以按了才掛上去。 */
function Preview({ c, onClose }) {
  const filename = [cleanPart(c.project.name), 'AI個人', '公司對照', toDateInputValue(new Date()).replace(/-/g, '')].join('_');
  const print = useReportFilename(filename); const portal = document.getElementById('report-portal');
  useEffect(() => { document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = ''; }; }, []);
  if (!portal) return null;
  return createPortal(<>
    <div className="report-toolbar"><div><span style={{ fontWeight: 700, fontSize: 14 }}>公司與員工對照報告</span><span style={{ fontSize: 11, opacity: 0.5, marginLeft: 10 }}>存檔檔名：{filename}.pdf</span></div>
      <div style={{ display: 'flex', gap: 10 }}><button type="button" onClick={print} style={{ ...btn, background: '#153f36' }}>列印 / 存為 PDF</button><button type="button" onClick={onClose} style={{ ...btn, background: 'transparent' }}>關閉</button></div></div>
    <div><Body c={c} /></div>
  </>, portal);
}

/** 管理後台：選客戶專案，看企業版（高層）與員工個人版的對照。資料只走 /api/admin/company-maturity/*。 */
export default function CompanyComparison({ showTest = false }) {
  const [projects, setProjects] = useState(null); const [id, setId] = useState(''); const [c, setC] = useState(null); const [error, setError] = useState('');
  useEffect(() => { let alive = true; api.projects().then((d) => alive && setProjects(d.projects ?? [])).catch((e) => alive && setError(e.message)); return () => { alive = false; }; }, []);
  useEffect(() => { if (!id) return undefined; let alive = true; api.adminCompanyComparison(id, showTest).then((x) => alive && setC(x)).catch((e) => alive && setError(e.message)); return () => { alive = false; }; }, [id, showTest]);
  const [printing, setPrinting] = useState(false);
  const shown = c?.project.id === id ? c : null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3"><label className="text-sm font-semibold text-slate-700">客戶專案<select className="input mt-1" value={id} onChange={(e) => setId(e.target.value)}><option value="">請選擇</option>{(projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        {shown && <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setPrinting(true)}><Printer className="h-4 w-4" aria-hidden="true" /> 列印預覽</button>}</div>
      {projects?.length === 0 && <p className="text-sm text-slate-600">還沒有專案。請先到「專案」建立，並把班級放進去。</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {shown && <Body c={shown} />}
      {shown && printing && <Preview c={shown} onClose={() => setPrinting(false)} />}
    </div>);
}
