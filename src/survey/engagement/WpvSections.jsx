import { HIDDEN } from './engagementText';
import { LIGHT, PREVENTION_NOTE, cutText } from './wpvText';

/** 燈號用文字加底色（紅色在本站只給錯誤訊息，紅燈用深棕）。 */
export const LightTag = ({ light }) => <span className="ml-2 inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-semibold" style={{ background: LIGHT[light].bg, color: LIGHT[light].fg }}>{LIGHT[light].name}</span>;

export function OverallSection({ report: { overall, settings }, onPrint }) {
  return (
    <section aria-label="整體判讀" className="card">
      <h3 className="text-lg font-bold text-slate-900">整體判讀</h3>
      <p className="mt-2 text-2xl font-bold text-slate-900">{overall.label}</p>
      {overall.reasons.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">{overall.reasons.map((x) => <li key={x}>{x}</li>)}</ul>}
      <p className="mt-3 text-sm text-slate-600">{cutText(settings)}這是風險訊號，不是個案調查，也不代表認定有霸凌。</p>
      <button type="button" className="btn-secondary mt-4" onClick={onPrint}>開啟客戶版報告</button>
    </section>);
}

export function ExperienceSection({ report: { experience: e, bank } }) {
  return (
    <section aria-label="經歷與來源" className="card">
      <h3 className="text-lg font-bold text-slate-900">經歷與來源（只看全公司）</h3>
      {e.hidden ? <p className="mt-2 text-sm text-slate-700">回覆不到 {e.min} 人，為保護匿名不顯示。</p> : <>
        <p className="mt-1 text-sm text-slate-600">過去 6 個月。只給 5% 一級的區間，不提供人數，也不分單位。請不要追問是誰。</p>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">
          <div><dt className="text-sm text-slate-700">自己有過任一種（X1–X5）</dt><dd className="text-xl font-bold text-slate-900">{e.any ?? HIDDEN}</dd></div>
          <div><dt className="text-sm text-slate-700">其中大約每月以上</dt><dd className="text-xl font-bold text-slate-900">{e.monthly ?? HIDDEN}</dd></div>
        </dl>
        <ul className="mt-4 divide-y divide-slate-200 border-t border-slate-200 text-sm">{e.items.map((x) => (
          <li key={x.id} className="flex items-start justify-between gap-4 py-2"><span className="text-slate-800">{bank.experience.find((q) => q.id === x.id).text}{x.id === 'X6' && <span className="block text-slate-600">目睹，不算進上面兩個比例</span>}</span>
            <span className="shrink-0 text-right text-slate-900">{x.hidden ? '不顯示' : <><strong>{x.any}</strong><span className="block text-slate-600">每月以上 {x.monthly}</span></>}</span></li>))}</ul>
        <h4 className="mt-4 text-sm font-bold text-slate-800">主要來源（可複選，占全體填答者）</h4>
        {e.sources ? <ul className="mt-1 flex flex-wrap gap-x-6 gap-y-1 text-sm text-slate-800">{e.sources.map((x) => <li key={x.id}>{x.label} {x.share}</li>)}</ul> : <p className="mt-1 text-sm text-slate-600">{HIDDEN}</p>}
      </>}
    </section>);
}

export function PreventionSection({ report: { prevention } }) {
  return (
    <section aria-label="預防措施" className="card">
      <h3 className="text-lg font-bold text-slate-900">公司該有的預防措施</h3>
      <p className="mt-1 text-sm text-slate-600">{PREVENTION_NOTE}</p>
      {prevention.map((p) => <div key={p.min} className="mt-3"><h4 className="text-sm font-bold text-slate-800">{p.title}</h4><ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">{p.items.map((x) => <li key={x}>{x}</li>)}</ul></div>)}
    </section>);
}
