import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { DIMENSIONS, SCALE, SIZE_OPTIONS, LEVELS, scoreLocally, topActions } from '../data/aiMaturity';
import { useReportFilename } from '../hooks/useReportFilename';
import { cleanPart, dateStamp } from '../utils/reportFilename';

// 行銷活動：免費 AI 成熟度量表（/ai-check，免註冊）。
// 流程：說明 → 6 個面向的題目（每步一個面向）→ 簡要分數＋留資料 → 完整報告＋預約 30 分鐘免費線上診斷聊。
// 信裡的報告連結是 /ai-check?report=<id>。對象是企業主與主管，稱呼用「您」。

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'ref'];
const readParams = () => new URLSearchParams(window.location.search);

function Shell({ children }) {
  return (
    <div className="min-h-screen bg-paper-100 font-sans text-ink-700">
      <header className="border-b border-ink-700/10 bg-paper-100/95 print:hidden">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-4 sm:px-6">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-7 w-7" />
          <span className="font-serif text-lg font-semibold">榕光評測</span>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">{children}</main>
      <footer className="mx-auto max-w-3xl px-4 pb-10 text-xs text-slate-500 sm:px-6 print:hidden">
        <Link to="/privacy" className="underline">隱私權政策</Link>
        <span className="mx-2">·</span>
        <Link to="/terms" className="underline">服務條款</Link>
      </footer>
    </div>
  );
}

export default function AiMaturityPage() {
  const [params] = useState(readParams);
  const reportId = params.get('report');
  const source = useMemo(() => Object.fromEntries(UTM_KEYS.map((k) => [k, params.get(k)]).filter(([, v]) => v)), [params]);
  const [step, setStep] = useState(reportId ? 'loading' : 'intro');
  const [page, setPage] = useState(0);
  const [answers, setAnswers] = useState({});
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!reportId) return undefined;
    let alive = true;
    api.aiMaturityReport(reportId)
      .then((r) => { if (alive) { setReport(r); setStep('report'); } })
      .catch((e) => { if (alive) { setError(e.message || '找不到這份報告'); setStep('intro'); } });
    return () => { alive = false; };
  }, [reportId]);

  const brief = useMemo(() => scoreLocally(answers), [answers]);

  if (step === 'loading') return <Shell><p className="text-sm text-slate-500">報告載入中…</p></Shell>;
  if (step === 'report' && report) return <Shell><FullReport report={report} /></Shell>;

  return (
    <Shell>
      {step === 'intro' && (
        <section aria-labelledby="aim-title" className="space-y-5">
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <p className="text-sm font-semibold text-brass-600">免費・免註冊・約 5 分鐘</p>
          <h1 id="aim-title" className="font-serif text-3xl font-bold leading-tight sm:text-4xl">免費 AI 成熟度量表</h1>
          <p className="text-base leading-relaxed text-slate-700">
            18 個問題，從策略、應用、資料、人才、工具到風險治理六個面向，看看貴公司導入 AI 走到哪一步、卡在哪裡。
            完成後立即看到成熟度等級；留下聯絡資料，就能拿到完整報告、建議先做的三件事，並預約 30 分鐘免費線上診斷聊。
          </p>
          <ul className="grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
            {DIMENSIONS.map((d) => <li key={d.id} className="rounded-lg bg-white px-3 py-2 ring-1 ring-paper-300"><strong>{d.name}</strong>：{d.intro}</li>)}
          </ul>
          <button type="button" onClick={() => setStep('quiz')} className="btn-primary rounded-full px-6 py-3 text-base font-semibold">開始評估</button>
          <p className="text-xs text-slate-500">建議由老闆或負責營運的主管填答，依公司目前的實際情況回答即可。</p>
        </section>
      )}

      {step === 'quiz' && (
        <QuizPage
          page={page}
          answers={answers}
          onAnswer={(id, v) => setAnswers((a) => ({ ...a, [id]: v }))}
          onPrev={() => setPage((p) => Math.max(0, p - 1))}
          onNext={() => {
            if (page < DIMENSIONS.length - 1) { setPage(page + 1); window.scrollTo?.(0, 0); } else { setStep('brief'); window.scrollTo?.(0, 0); }
          }}
        />
      )}

      {step === 'brief' && brief && (
        <BriefAndForm
          brief={brief}
          answers={answers}
          source={source}
          onBack={() => { setStep('quiz'); setPage(DIMENSIONS.length - 1); }}
          onDone={(r) => { setReport(r); setStep('report'); window.scrollTo?.(0, 0); }}
        />
      )}
    </Shell>
  );
}

function QuizPage({ page, answers, onAnswer, onPrev, onNext }) {
  const dim = DIMENSIONS[page];
  const done = dim.items.every((it) => answers[it.id]);
  return (
    <section aria-label={`第 ${page + 1} 部分：${dim.name}`} className="space-y-5">
      <div>
        <p className="text-sm text-slate-500">第 {page + 1}／{DIMENSIONS.length} 部分</p>
        <div className="mt-2 h-1.5 rounded-full bg-paper-300" aria-hidden="true">
          <div className="h-1.5 rounded-full bg-ink-700" style={{ width: `${((page + 1) / DIMENSIONS.length) * 100}%` }} />
        </div>
        <h2 className="mt-4 text-xl font-bold">{dim.name}</h2>
        <p className="text-sm text-slate-600">{dim.intro}</p>
      </div>
      {dim.items.map((it, i) => (
        <fieldset key={it.id} className="space-y-2 rounded-xl bg-white px-4 py-4 ring-1 ring-paper-300">
          <legend className="sr-only">{it.text}</legend>
          <p className="font-medium leading-relaxed" aria-hidden="true">{i + 1}. {it.text}</p>
          <div className="grid grid-cols-5 gap-1.5">
            {SCALE.map((s) => (
              <label key={s.value} className={`flex cursor-pointer flex-col items-center rounded-lg border px-1 py-2 text-center text-xs ${answers[it.id] === s.value ? 'border-ink-700 bg-ink-700 text-white' : 'border-[color:var(--border-strong)] bg-white text-slate-700'}`}>
                <input type="radio" className="sr-only" name={it.id} value={s.value} checked={answers[it.id] === s.value} onChange={() => onAnswer(it.id, s.value)} />
                <span className="text-base font-bold">{s.value}</span>
                <span className="leading-tight">{s.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="flex gap-3">
        {page > 0 && <button type="button" onClick={onPrev} className="rounded-full border border-[color:var(--border-strong)] px-5 py-2.5 text-sm font-semibold">上一步</button>}
        <button type="button" disabled={!done} onClick={onNext} className="btn-primary rounded-full px-6 py-2.5 text-sm font-semibold disabled:opacity-50">
          {done ? (page < DIMENSIONS.length - 1 ? '下一步' : '看結果') : `還有 ${dim.items.filter((it) => !answers[it.id]).length} 題`}
        </button>
      </div>
    </section>
  );
}

const EMPTY = { name: '', company: '', title: '', size: '', email: '', phone: '', industry: '', painPoint: '' };

function BriefAndForm({ brief, answers, source, onBack, onDone }) {
  const [contact, setContact] = useState(EMPTY);
  const [privacy, setPrivacy] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setContact((c) => ({ ...c, [k]: e.target.value }));
  const required = ['name', 'company', 'title', 'size', 'email', 'phone'];
  const ready = required.every((k) => contact[k].trim()) && privacy;
  const submit = async (e) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true); setError('');
    try {
      const out = await api.submitAiMaturity({ answers, contact, consent: { privacy, marketing }, source, website });
      onDone({ company: contact.company, createdAt: new Date().toISOString(), result: out.result, bookingUrl: out.bookingUrl, bookingEmbedUrl: out.bookingEmbedUrl, id: out.id, justSubmitted: true });
    } catch (err) {
      setError(err.message || '送出失敗，請稍後再試');
    } finally {
      setBusy(false);
    }
  };
  const field = (k, label, props = {}) => (
    <label className="block text-sm font-medium">
      {label}{required.includes(k) ? <span className="text-red-700"> *</span> : <span className="text-xs font-normal text-slate-500">（選填）</span>}
      <input value={contact[k]} onChange={set(k)} className="input mt-1 w-full" {...props} />
    </label>
  );
  return (
    <div className="space-y-8">
      <section aria-label="簡要結果" className="surface-hero rounded-xl px-5 py-6">
        <p className="text-sm">您的公司目前落在</p>
        <p className="mt-1 text-3xl font-bold">{brief.level.name}<span className="ml-2 text-lg font-semibold">{brief.score} 分</span></p>
        <p className="mt-2 leading-relaxed">{LEVELS[brief.level.id].summary}</p>
      </section>
      <section aria-labelledby="aim-form-title" className="space-y-4">
        <h2 id="aim-form-title" className="text-xl font-bold">領取完整報告，並預約 30 分鐘免費線上診斷聊</h2>
        <p className="text-sm text-slate-600">完整報告包含六個面向的分數、最需要補強的兩個面向，以及建議先做的三件事，也會寄一份到您的 Email。</p>
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          {field('name', '姓名', { autoComplete: 'name' })}
          {field('company', '公司名稱', { autoComplete: 'organization' })}
          {field('title', '職稱', { autoComplete: 'organization-title' })}
          <label className="block text-sm font-medium">
            員工人數<span className="text-red-700"> *</span>
            <select value={contact.size} onChange={set('size')} className="input mt-1 w-full">
              <option value="">請選擇</option>
              {SIZE_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          {field('email', 'Email', { type: 'email', autoComplete: 'email' })}
          {field('phone', '電話或 LINE ID', { autoComplete: 'tel' })}
          {field('industry', '產業別')}
          {field('painPoint', '目前最想用 AI 解決的一個問題', { maxLength: 120 })}
          {/* 機器人陷阱：畫面上看不到 */}
          <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
          <div className="space-y-2 text-sm sm:col-span-2">
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} className="mt-1" />
              <span>我已閱讀<Link to="/privacy" target="_blank" className="underline">隱私權政策</Link>，同意貴公司用以上資料寄送評估報告，並以電話、LINE 或 Email 聯絡我安排免費線上診斷聊。<span className="text-red-700"> *</span></span>
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} className="mt-1" />
              <span>我願意收到後續 AI 相關講座與活動資訊（可隨時取消）。</span>
            </label>
          </div>
          {error && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{error}</p>}
          <div className="flex flex-wrap gap-3 sm:col-span-2">
            <button type="submit" aria-busy={busy} disabled={!ready || busy} className="btn-primary rounded-full px-6 py-3 font-semibold disabled:opacity-50">{busy ? '送出中…' : '領取完整報告'}</button>
            <button type="button" onClick={onBack} className="rounded-full border border-[color:var(--border-strong)] px-5 py-3 text-sm font-semibold">回去修改答案</button>
          </div>
        </form>
      </section>
    </div>
  );
}

function FullReport({ report }) {
  const { result, company } = report;
  const print = useReportFilename(`AI成熟度評估_${cleanPart(company) || '企業'}_${dateStamp(new Date(report.createdAt))}`);
  const actions = topActions(result);
  const weakest = new Set(result.weakest ?? []);
  const level = LEVELS[result.level.id];
  return (
    <article aria-label="AI 成熟度完整報告" className="space-y-8">
      {report.justSubmitted && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 print:hidden">已送出！報告也寄了一份到您的 Email，我們的顧問會盡快與您聯絡。</p>}
      <header>
        <p className="text-sm text-slate-500">免費 AI 成熟度量表・完整報告</p>
        <h1 className="mt-1 font-serif text-3xl font-bold">{company}</h1>
      </header>
      <section className="surface-hero rounded-xl px-5 py-6">
        <p className="text-sm">目前落在</p>
        <p className="mt-1 text-3xl font-bold">{level.name}<span className="ml-2 text-lg font-semibold">{result.score} 分</span></p>
        <p className="mt-2 leading-relaxed">{level.summary}</p>
      </section>
      <section aria-labelledby="aim-dims">
        <h2 id="aim-dims" className="mb-3 text-xl font-bold">六個面向</h2>
        <ul className="space-y-3">
          {result.dimensions.map((d) => (
            <li key={d.id}>
              <div className="flex justify-between text-sm">
                <span className="font-semibold">{d.name}{weakest.has(d.id) ? <span className="ml-2 rounded-full bg-brass-200/40 px-2 py-0.5 text-xs">優先補強</span> : null}</span>
                <span>{d.average.toFixed(1)}／5</span>
              </div>
              <div className="mt-1 h-2.5 rounded-full bg-paper-300" aria-hidden="true">
                <div className="h-2.5 rounded-full bg-ink-700" style={{ width: `${((d.average - 1) / 4) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="aim-actions">
        <h2 id="aim-actions" className="mb-3 text-xl font-bold">建議先做的三件事</h2>
        <ol className="space-y-3">
          {actions.map((a, i) => (
            <li key={a.title} className="rounded-xl bg-white px-4 py-3 ring-1 ring-paper-300">
              <p className="font-semibold">{i + 1}. {a.title}</p>
              <p className="mt-1 text-sm leading-relaxed text-slate-700">{a.text}</p>
            </li>
          ))}
        </ol>
      </section>
      <section aria-labelledby="aim-book" className="rounded-xl bg-white px-5 py-6 ring-1 ring-paper-300 print:hidden">
        <h2 id="aim-book" className="text-xl font-bold">預約 30 分鐘免費線上診斷聊</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">顧問會和您一起找出最值得先做的 AI 應用，並給您一份可以馬上開始的行動建議。名額有限，依預約順序安排。</p>
        <ol aria-label="預約步驟" className="mt-5 space-y-6">
          <li>
            <h3 className="text-base font-bold">第 1 步：預約前，請先完成深度版評測（約 9 分鐘）</h3>
            <p className="mt-1 text-sm leading-relaxed text-slate-700">剛才的量表是快篩。深度版會再問目前的做法、資源與顧慮，顧問會先看過，30 分鐘就能直接談做法。請用同一個 Email 或 Google 帳號開始，不用設密碼。</p>
            <a href={`${import.meta.env.BASE_URL}company-check`} target="_blank" rel="noopener noreferrer" className="btn-primary mt-3 inline-block rounded-full px-6 py-3 font-semibold">開始深度版評測</a>
          </li>
          <li>
            <h3 className="text-base font-bold">第 2 步：安排諮詢時段</h3>
            {report.bookingEmbedUrl ? (
              <>
                {/* Google 日曆預約頁直接嵌在這裡：預約會寫進顧問的行事曆、寄確認信與 Meet 連結，已有行程的時段自動關閉。 */}
                <iframe
                  src={report.bookingEmbedUrl}
                  title="選擇諮詢時段"
                  loading="lazy"
                  className="mt-4 h-[640px] w-full rounded-lg border border-[color:var(--border)] bg-white"
                />
                <a href={report.bookingUrl || report.bookingEmbedUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-sm underline">預約畫面沒有出現？在新視窗開啟預約頁</a>
              </>
            ) : report.bookingUrl ? (
              <a href={report.bookingUrl} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block border border-[color:var(--border-strong)] rounded-full px-6 py-3 font-semibold">選擇諮詢時段</a>
            ) : (
              <p className="mt-3 text-sm font-semibold">我們的顧問會在 2 個工作天內與您聯絡，安排諮詢時間。</p>
            )}
          </li>
        </ol>
      </section>
      <button type="button" onClick={print} className="rounded-full border border-[color:var(--border-strong)] px-5 py-2.5 text-sm font-semibold print:hidden">列印／存成 PDF</button>
    </article>
  );
}

