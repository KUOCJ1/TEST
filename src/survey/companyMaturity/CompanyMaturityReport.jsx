import { Printer } from 'lucide-react';
import RadarChart from '../components/RadarChart';
import { useReportFilename } from '../hooks/useReportFilename';
import { cleanPart } from '../utils/reportFilename';
import { toDateInputValue } from '../utils/format';

// 受測者版報告：雷達圖、所在階段與說明、最需要先補的兩個構面、第一步、預約按鈕（只有同意聯繫者）。
// 伺服器只回傳這份報告該有的欄位：一致性旗標、承受度燈號、追問都不在其中。語氣溫和，不用負面字眼。
const RADAR_COLOR = '#153F36';

export default function CompanyMaturityReport({ report, onBack }) {
  const filename = ['企業AI成熟度評測', report.version === 'starter' ? '起步版' : '完整版', '報告', toDateInputValue(new Date(report.submittedAt)).replace(/-/g, '')].map(cleanPart).join('_');
  const print = useReportFilename(filename);
  const radar = report.dims.map((d) => ({ id: d.id, name: d.name, subtitle: d.name, percent: d.percent, color: RADAR_COLOR }));
  return (
    <article aria-label="企業 AI 成熟度評測報告" className="space-y-5">
      <header className="surface-hero rounded-2xl p-5 sm:p-6">
        <p className="text-sm opacity-80">企業 AI 成熟度評測・{report.version === 'starter' ? '起步版' : '完整版'}</p>
        <h2 className="mt-1 text-2xl font-bold">{report.stage.label}{report.stage.sub ? `・${report.stage.sub}` : ''}</h2>
        <p className="mt-2 text-sm leading-relaxed opacity-90">{report.level.desc}</p>
        <p className="mt-3 text-sm opacity-80">總分 {report.total} / {report.max}（{report.min}–{report.max}）</p>
      </header>

      {report.lowScoreNote && <p className="rounded-xl bg-paper-50 p-4 text-sm text-slate-700 ring-1 ring-ink-700/10">{report.lowScoreNote}</p>}

      <section className="surface p-4 sm:p-6" aria-label="構面雷達圖">
        <h3 className="text-lg font-bold text-slate-900">各構面現況</h3>
        <div className="mt-3 flex justify-center"><RadarChart dimensions={radar} friendly /></div>
        <ul className="mt-4 divide-y divide-slate-100 text-sm">
          {report.dims.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 py-2.5">
              <span className="font-medium text-slate-800">{d.name}</span>
              <span className="shrink-0 text-slate-600">平均 {d.avg}・{d.band}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="surface p-4 sm:p-6" aria-label="最需要先補的構面">
        <h3 className="text-lg font-bold text-slate-900">下一步可以先放在這兩個地方</h3>
        <ul className="mt-2 space-y-1.5 text-sm text-slate-700">
          {report.weakest.map((d) => <li key={d.id}>・{d.name}（{d.band}）</li>)}
        </ul>
        {report.firstStep && <p className="mt-4 rounded-xl bg-paper-50 p-4 text-sm leading-relaxed text-slate-800 ring-1 ring-ink-700/10"><span className="font-semibold">建議的第一步：</span>{report.firstStep}</p>}
      </section>

      {report.governanceReminder && <p role="note" className="rounded-xl bg-amber-50 p-4 text-sm leading-relaxed text-slate-800 ring-1 ring-amber-200">{report.governanceReminder}</p>}

      {report.booking && (
        <section className="surface p-4 text-center sm:p-6" aria-label="預約面談">
          <p className="text-sm text-slate-700">您勾選了同意預約，榕耀顧問會與您聯繫。也可以直接挑選方便的時段：</p>
          <a href={report.booking.url} target="_blank" rel="noreferrer" className="btn-primary mt-3 inline-flex min-h-[48px] items-center justify-center rounded-full px-6 py-2.5 text-sm font-semibold">預約 30 分鐘面談</a>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        {onBack && <button type="button" onClick={onBack} className="btn-secondary min-h-[44px] rounded-full px-5 py-2 text-sm font-semibold">回到評測首頁</button>}
        <button type="button" onClick={print} className="btn-secondary inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold"><Printer className="h-4 w-4" aria-hidden="true" />列印或存成 PDF</button>
      </div>
      <p className="text-xs leading-relaxed text-slate-500">{report.footer}</p>
    </article>
  );
}
