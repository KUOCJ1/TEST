import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { api } from '../api/client';
import { buildCsvBlob } from '../utils/csvExport';
import { formatDate, toDateInputValue } from '../utils/format';
import { useConfirm } from '../components/useConfirm';
import { useReportFilename } from '../hooks/useReportFilename';
import { cleanPart } from '../utils/reportFilename';
import { contactsToRows } from './companyMaturityRows';
import MeetingRecords, { NextFocusBanner } from './MeetingRecords';
import CompanyComparison from './CompanyComparison';
import { useToast } from '../components/useToast';

// 管理後台「企業成熟度」：作答名單、面談預備單與面談紀錄、設定、管理者版說明。只有管理員看得到。顧問聯繫名單已併入「名單」分頁（D3）（伺服器也擋）。
const LIGHT = { red: ['紅燈', 'bg-red-100 text-red-800'], yellow: ['黃燈', 'bg-amber-100 text-amber-800'], green: ['綠燈', 'bg-emerald-100 text-emerald-800'] };
const VIEWS = [['responses', '全部作答'], ['compare', '公司與員工對照'], ['settings', '設定'], ['guide', '管理者版說明']];

function Light({ tol }) {
  const [label, cls] = LIGHT[tol.light] ?? ['—', 'bg-slate-100 text-slate-600'];
  return (
    <div className="rounded-xl bg-white p-3 ring-1 ring-slate-200">
      <p className="text-sm font-semibold text-slate-900">{tol.label}</p>
      <p className="mt-1"><span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${cls}`}>{label}</span><span className="ml-2 text-sm text-slate-700">平均 {tol.avg ?? '—'}</span></p>
      <p className="mt-1 text-xs text-slate-500">取自：{tol.sources.join('、') || '—'}</p>
      <p className="mt-1 text-xs text-slate-500">面談看：{tol.look}</p>
    </div>
  );
}

function PrepSheet({ id, onBack }) {
  const [sheet, setSheet] = useState(null);
  const [error, setError] = useState('');
  const [meetings, setMeetings] = useState([]); // 面談紀錄（C3-3）；載入失敗不影響預備單本身
  const showToast = useToast();
  useEffect(() => {
    let alive = true;
    api.adminCompanyMaturitySheet(id).then((s) => alive && setSheet(s)).catch((e) => alive && setError(e.message || '載入失敗'));
    api.adminCompanyMeetings(id).then((m) => alive && setMeetings(m)).catch(() => {});
    return () => { alive = false; };
  }, [id]);
  const filename = sheet ? ['面談預備單', sheet.respondent.company || sheet.respondent.name, toDateInputValue(new Date(sheet.submittedAt)).replace(/-/g, '')].map(cleanPart).join('_') : '面談預備單';
  const print = useReportFilename(filename);
  if (error) return <p role="alert" className="text-sm text-red-700">{error}</p>;
  if (!sheet) return <p className="text-sm text-slate-500">載入中…</p>;
  const r = sheet.respondent;
  return (
    <article aria-label="面談預備單" className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <button type="button" onClick={onBack} className="btn-secondary min-h-[44px] rounded-full px-4 py-2 text-sm font-semibold">回清單</button>
        <button type="button" onClick={print} className="btn-secondary inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold"><Printer className="h-4 w-4" aria-hidden="true" />列印或存成 PDF</button>
      </div>
      <NextFocusBanner meetings={meetings} />
      <header className="surface p-4">
        <h2 className="text-lg font-bold text-slate-900">面談預備單：{r.company || '（未填公司）'}</h2>
        <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
          <div><dt className="inline text-slate-500">受測者：</dt><dd className="inline">{r.name}・{r.title || '（未填職稱）'}</dd></div>
          <div><dt className="inline text-slate-500">Email：</dt><dd className="inline break-all">{r.email ?? '—'}</dd></div>
          <div><dt className="inline text-slate-500">員工人數：</dt><dd className="inline">{r.headcount}</dd></div>
          <div><dt className="inline text-slate-500">產業：</dt><dd className="inline">{r.industry}</dd></div>
          <div><dt className="inline text-slate-500">送出時間：</dt><dd className="inline">{formatDate(sheet.submittedAt)}</dd></div>
          <div><dt className="inline text-slate-500">顧問聯繫：</dt><dd className="inline font-semibold">{sheet.consentContact ? '已同意預約' : '先看報告再說（不主動聯繫）'}</dd></div>
        </dl>
      </header>
      <section className="surface p-4">
        <h3 className="font-bold text-slate-900">總分與階段</h3>
        <p className="mt-1">{sheet.version === 'starter' ? '起步版' : '完整版'}・{sheet.total} / {sheet.max} 分・<span className="font-semibold">{sheet.stage.label}{sheet.stage.sub ? `（${sheet.stage.sub}）` : ''}</span></p>
        <p className="mt-1 text-slate-600">入口分流：{sheet.g1}</p>
        <ul className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
          {sheet.dims.map((d) => <li key={d.id}>{d.name}：{d.avg}（{d.band}）</li>)}
        </ul>
        {sheet.best && sheet.worst && <p className="mt-2 text-slate-700">最高：<span className="font-semibold">{sheet.best.name}</span>（{sheet.best.avg}）・最低：<span className="font-semibold">{sheet.worst.name}</span>（{sheet.worst.avg}）</p>}
      </section>
      <section className="surface p-4" aria-label="一致性旗標">
        <h3 className="font-bold text-slate-900">一致性矛盾旗標</h3>
        {sheet.flags.length === 0 ? <p className="mt-1 text-slate-600">沒有觸發。</p> : (
          <ul className="mt-2 space-y-2">
            {sheet.flags.map((f) => (
              <li key={f.pair} className="rounded-lg bg-amber-50 p-3 ring-1 ring-amber-200">
                <p className="font-semibold">{f.pair}（差距 {f.gap}）：{f.message}</p>
                <p className="mt-1 text-xs text-slate-700">{f.a.id}（作答 {f.a.raw}{f.a.reverse ? `，反向換算 ${f.a.converted}` : ''}）{f.a.text}</p>
                <p className="mt-1 text-xs text-slate-700">{f.b.id}（作答 {f.b.raw}{f.b.reverse ? `，反向換算 ${f.b.converted}` : ''}）{f.b.text}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="surface p-4" aria-label="需求與期待">
        <h3 className="font-bold text-slate-900">需求與期待</h3>
        <dl className="mt-2 space-y-1">
          <div><dt className="inline text-slate-500">N1 想先改善（依勾選順序）：</dt><dd className="inline">{sheet.needs.n1.map((x, i) => `${i + 1}. ${x}`).join('、')}</dd></div>
          <div><dt className="inline text-slate-500">N2 想看到的改變：</dt><dd className="inline">{sheet.needs.n2.join('、')}</dd></div>
          <div><dt className="inline text-slate-500">N3 最擔心：</dt><dd className="inline">{sheet.needs.n3.join('、')}</dd></div>
          <div><dt className="inline text-slate-500">N4a 期待多久見效：</dt><dd className="inline">{sheet.needs.n4a}</dd></div>
          <div><dt className="inline text-slate-500">N4b 今年預計投入：</dt><dd className="inline">{sheet.needs.n4b}</dd></div>
          <div><dt className="inline text-slate-500">N5 最頭痛的事：</dt><dd className="inline whitespace-pre-wrap">{sheet.needs.n5 || '（沒填）'}</dd></div>
          {sheet.sx && <div><dt className="inline text-slate-500">SX 員工私下用 AI：</dt><dd className="inline">{sheet.sx}</dd></div>}
        </dl>
      </section>
      <section className="surface p-4" aria-label="承受度燈號">
        <h3 className="font-bold text-slate-900">三種承受度</h3>
        <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {['resource', 'organization', 'risk'].map((k) => <Light key={k} tol={sheet.tolerance[k]} />)}
        </div>
        <p className="mt-3 text-slate-700"><span className="font-semibold">擔憂（N3，不換算分數）：</span>{sheet.riskWorries.join('、') || '—'}</p>
      </section>
      <section className="surface p-4" aria-label="建議追問">
        <h3 className="font-bold text-slate-900">建議追問（依優先序，最多 {sheet.followUps.length} 條）</h3>
        {sheet.followUps.length === 0 ? <p className="mt-1 text-slate-600">沒有符合的規則。</p> : (
          <ol className="mt-2 list-decimal space-y-2 pl-5">
            {sheet.followUps.map((f) => <li key={f.id}>{f.ask}{f.context && <span className="mt-0.5 block text-xs text-slate-500">{f.context}</span>}</li>)}
          </ol>
        )}
      </section>
      <MeetingRecords responseId={id} meetings={meetings} onChange={setMeetings} showToast={showToast} />
    </article>
  );
}

function ResponseList({ onOpen, showTest = false }) {
  const confirm = useConfirm();
  const [rows, setRows] = useState(null);
  const [projects, setProjects] = useState([]);
  const showToast = useToast();
  useEffect(() => {
    let alive = true;
    Promise.resolve().then(() => api.projects()).then((d) => alive && setProjects(d?.projects ?? [])).catch(() => {}); // 沒有專案也能看名單
    return () => { alive = false; };
  }, []);
  const assign = async (r, projectId) => {
    try {
      await api.adminAssignCompanyProject(r.id, projectId || null);
      setRows((xs) => xs.map((x) => (x.id === r.id ? { ...x, projectId: projectId || null } : x)));
    } catch (e) { showToast(e.message || '指派失敗'); }
  };
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    api.adminCompanyMaturityResponses(showTest).then((x) => alive && setRows(x)).catch((e) => alive && setError(e.message || '載入失敗'));
    return () => { alive = false; };
  }, [showTest]);
  if (error) return <p role="alert" className="text-sm text-red-700">{error}</p>;
  if (!rows) return <p className="text-sm text-slate-500">載入中…</p>;
  const remove = async (r) => {
    if (!(await confirm({ title: '刪除這份作答？', message: `${r.company || r.name} 的作答與預備單會永久刪除（例如當事人要求刪除時使用）。`, confirmLabel: '刪除', danger: true }))) return;
    await api.adminDeleteCompanyMaturity(r.id);
    setRows((xs) => xs.filter((x) => x.id !== r.id));
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm">共 {rows.length} 份（要看「同意顧問聯繫」的人，到「名單」分頁）</p>
        <button type="button" disabled={!rows.length} onClick={() => buildCsvBlob(contactsToRows(rows), `企業成熟度_作答名單_${toDateInputValue(new Date())}.csv`)} className="btn-primary min-h-[44px] rounded-full px-4 py-2 text-sm font-semibold disabled:opacity-50">匯出 CSV（Excel 可開）</button>
      </div>
      {rows.length === 0 ? <p className="text-sm text-slate-500">還沒有資料。</p> : (
        <ul className="divide-y divide-slate-100 rounded-xl bg-white ring-1 ring-slate-200">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <div className="min-w-0">
                <p className="font-semibold text-slate-900">{r.company || '（未填公司）'}・{r.name}<span className="ml-2 font-normal text-slate-500">{r.title}</span>{r.isTest && <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700">測試資料</span>}</p>
                <p className="text-slate-600">{formatDate(r.submittedAt)}・{r.version === 'starter' ? '起步版' : '完整版'}・{r.total}/{r.max}・{r.stage.label}{r.stage.sub ? `（${r.stage.sub}）` : ''}・{r.headcount}・{r.industry}</p>
                <p className="text-xs text-slate-500">{r.consentContact ? '同意預約' : '先看報告'}{r.flagCount ? `・一致性旗標 ${r.flagCount}` : ''}</p>
                {projects.length > 0 && (
                  <label className="mt-1 flex items-center gap-2 text-xs text-slate-600">客戶專案
                    <select className="input !w-auto" value={r.projectId ?? ''} onChange={(e) => assign(r, e.target.value)}>
                      <option value="">未指派</option>
                      {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </label>
                )}
              </div>
              <div className="flex shrink-0 gap-2">
                <button type="button" onClick={() => onOpen(r.id)} className="btn-secondary min-h-[44px] rounded-full px-4 py-2 text-sm font-semibold">預備單</button>
                <button type="button" onClick={() => remove(r)} className="min-h-[44px] px-2 text-sm text-slate-500 underline">刪除</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SettingsEditor() {
  const [data, setData] = useState(null);
  const [text, setText] = useState('');
  const [errors, setErrors] = useState([]);
  const [msg, setMsg] = useState('');
  const confirm = useConfirm();
  useEffect(() => {
    let alive = true;
    api.adminCompanyMaturityConfig().then((d) => { if (alive) { setData(d); setText(JSON.stringify(d.settings, null, 2)); } }).catch((e) => alive && setErrors([e.message || '載入失敗']));
    return () => { alive = false; };
  }, []);
  if (!data) return errors.length ? <p role="alert" className="text-sm text-red-700">{errors[0]}</p> : <p className="text-sm text-slate-500">載入中…</p>;
  const save = async () => {
    setMsg(''); setErrors([]);
    let parsed;
    try { parsed = JSON.parse(text); } catch { setErrors(['格式不是正確的 JSON，請檢查逗號與引號。']); return; }
    try { const out = await api.adminSaveCompanyMaturityConfig(parsed); setText(JSON.stringify(out.settings, null, 2)); setMsg('已儲存，新的設定立刻生效（已送出的作答在讀取時依新設定重新計算）。'); } catch (e) { setErrors(e.data?.errors ?? [e.message || '儲存失敗']); }
  };
  const reset = async () => {
    if (!(await confirm({ title: '還原成預設值？', message: '等級切點、燈號門檻、預算換算與追問規則都會回到題庫檔的預設值。', confirmLabel: '還原', danger: true }))) return;
    const out = await api.adminResetCompanyMaturityConfig();
    setText(JSON.stringify(out.settings, null, 2)); setErrors([]); setMsg('已還原成預設值。');
  };
  return (
    <div className="space-y-3 text-sm">
      <p className="leading-relaxed text-slate-700">這裡可以調整：完整版與起步版的等級切點（總分範圍）、構面判讀區間、燈號門檻（<code>lights</code>）、預算換算（<code>budgetScores</code>）、一致性差距（<code>consistencyGap</code>）、追問規則與條數，以及 <code>enabled</code>（關閉後受測者看不到這份評測）。按「儲存」時伺服器會先檢查，沒通過就不會儲存。題目文字不在這裡改（以題庫 Excel 為準）。</p>
      <label htmlFor="cm-settings" className="sr-only">評測設定（JSON）</label>
      <textarea id="cm-settings" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} rows={24} className="input w-full font-mono text-xs" />
      {errors.length > 0 && <ul role="alert" className="list-disc space-y-0.5 rounded-lg bg-red-50 p-3 pl-7 text-red-800">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      {msg && <p role="status" className="text-emerald-800">{msg}</p>}
      <div className="flex gap-3">
        <button type="button" onClick={save} className="btn-primary min-h-[44px] rounded-full px-5 py-2 text-sm font-semibold">儲存設定</button>
        <button type="button" onClick={reset} className="btn-secondary min-h-[44px] rounded-full px-5 py-2 text-sm font-semibold">還原預設值</button>
      </div>
    </div>
  );
}

function AdminGuide() {
  const [data, setData] = useState(null);
  useEffect(() => { let alive = true; api.adminCompanyMaturityConfig().then((d) => alive && setData(d)).catch(() => {}); return () => { alive = false; }; }, []);
  if (!data) return <p className="text-sm text-slate-500">載入中…</p>;
  return (
    <dl className="space-y-3 rounded-xl bg-white p-4 text-sm leading-relaxed text-slate-700 ring-1 ring-slate-200">
      {data.adminGuide.map((g) => <div key={g.title}><dt className="font-semibold text-slate-900">{g.title}</dt><dd className="mt-0.5">{g.body}</dd></div>)}
    </dl>
  );
}

export default function CompanyMaturityTab({ showTest = false }) {
  const [view, setView] = useState('responses');
  const [sheetId, setSheetId] = useState(null);
  if (sheetId) return <PrepSheet id={sheetId} onBack={() => setSheetId(null)} />;
  return (
    <section aria-label="企業成熟度" className="space-y-4">
      <div role="tablist" aria-label="企業成熟度檢視" className="flex flex-wrap gap-2">
        {VIEWS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)} className={`min-h-[44px] rounded-full px-4 py-2 text-sm font-semibold ${view === id ? 'bg-ink-700 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200'}`}>{label}</button>
        ))}
      </div>
      {view === 'responses' && <ResponseList key={`all-${showTest}`} showTest={showTest} onOpen={setSheetId} />}
      {view === 'compare' && <CompanyComparison showTest={showTest} />}
      {view === 'settings' && <SettingsEditor />}
      {view === 'guide' && <AdminGuide />}
    </section>
  );
}
