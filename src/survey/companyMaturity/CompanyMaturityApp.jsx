import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import QuestionCard from '../components/QuestionCard';
import Collapsible from '../components/Collapsible';
import LoadingState from '../components/LoadingState';
import CompanyMaturityReport from './CompanyMaturityReport';
import { emptyState, orderedPages, nextUnansweredPage, itemsAnswered, needsMissing, stateFromDraft } from './flow';
import { formatDate } from '../utils/format';

// 企業 AI 成熟度評測（受測者端）。流程：入口 → 分流與基本資料 → 各構面作答（每頁一個構面）→ 需求與期待 → 報告。
// 手機優先：單欄、沒有橫向捲軸；每一步都自動儲存，中斷後可以續填；兩個版本的分數各自獨立保存。
const SAVE_DELAY = 700;

const VERSION_NAME = { full: '完整版', starter: '起步版' };

function Chip({ selected, onClick, children, role = 'radio', disabled = false }) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={selected}
      disabled={disabled && !selected}
      onClick={onClick}
      className={`min-h-[44px] rounded-full border-[1.5px] px-4 py-2 text-left text-sm font-medium transition-colors disabled:opacity-40 ${selected ? 'border-ink-700 bg-ink-700 text-white' : 'border-[color:var(--border-strong)] bg-paper-100 text-slate-700 hover:bg-ink-700/5'}`}
    >
      {children}
    </button>
  );
}

function Notice({ onAccept, busy }) {
  return (
    <section className="rounded-xl bg-amber-50 p-4 ring-1 ring-amber-200" aria-label="資料使用說明">
      <h3 className="font-semibold text-slate-900">作答前，請先了解資料怎麼使用</h3>
      <ul className="mt-2 space-y-1 text-sm leading-relaxed text-slate-700">
        <li>・您的作答與需求（含預算區間、自由文字）只有本平台管理者（榕耀顧問）看得到，教練與其他人看不到。</li>
        <li>・這些資料不會傳給 AI 小幫手或任何第三方服務。</li>
        <li>・是否由顧問與您聯繫，會在最後由您另外勾選；不勾選一樣可以取得報告。</li>
        <li>・請勿在文字欄位填寫客戶名稱或機密資料。詳見《隱私權政策》。</li>
      </ul>
      <button type="button" disabled={busy} onClick={onAccept} className="btn-primary mt-3 min-h-[44px] rounded-full px-5 py-2 text-sm font-semibold disabled:opacity-50">我了解了</button>
    </section>
  );
}

export default function CompanyMaturityApp() {
  const navigate = useNavigate();
  const { user, updateProfile } = useAuth();
  // 專用入口（/company-check）進來的人，公司與職稱到送出前才補（伺服器也會檢查）。
  const needProfile = Boolean(user?.entry) && !user?.profileComplete;
  const [prof, setProf] = useState({ company: '', title: '', phone: '' });
  const [cfg, setCfg] = useState(null);
  const [me, setMe] = useState(null);
  const [error, setError] = useState('');
  const [stage, setStage] = useState('entry'); // entry | funnel | questions | report
  const [st, setSt] = useState(emptyState);
  const [page, setPage] = useState(0);
  const [showInvalid, setShowInvalid] = useState(false);
  const [saved, setSaved] = useState('');
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const topRef = useRef(null);
  const dirty = useRef(false);

  const load = useCallback(() => Promise.all([api.companyMaturityConfig(), api.companyMaturityMe()])
    .then(([c, m]) => { setCfg(c); setMe(m); })
    .catch((e) => setError(e.status === 404 ? '這份評測目前沒有開放。' : (e.message || '載入失敗'))), []);
  useEffect(() => { load(); }, [load]);

  const pages = useMemo(() => (cfg && st.version ? orderedPages(cfg, st.version) : []), [cfg, st.version]);

  // 自動儲存：有變動才送，停手後 SAVE_DELAY 毫秒。
  useEffect(() => {
    if (!dirty.current || !st.version || !(stage === 'questions' || stage === 'funnel')) return undefined;
    const t = setTimeout(() => {
      api.saveCompanyMaturityDraft(st).then(() => { dirty.current = false; setSaved('已自動儲存'); }).catch(() => setSaved('尚未儲存，請檢查網路'));
    }, SAVE_DELAY);
    return () => clearTimeout(t);
  }, [st, stage]);

  const update = (patch) => { dirty.current = true; setSaved(''); setSt((s) => ({ ...s, ...patch })); };
  const setAnswer = (id, v) => update({ answers: { ...st.answers, [id]: v } });
  const setN = (patch) => update({ n: { ...st.n, ...patch } });
  const toggleMulti = (key, value, max) => {
    const cur = st.n[key];
    if (cur.includes(value)) setN({ [key]: cur.filter((x) => x !== value) });
    else if (cur.length < max) setN({ [key]: [...cur, value] }); // 依勾選順序存：第一個就是第一順位
  };
  const scrollTop = () => topRef.current?.scrollIntoView({ block: 'start' });

  const startFresh = () => { setSt(emptyState()); setStage('funnel'); setPage(0); setShowInvalid(false); };
  const resume = (version) => {
    const draft = me.drafts[version];
    const s = stateFromDraft(draft);
    setSt(s); setStage('questions'); setShowInvalid(false);
    setPage(nextUnansweredPage(cfg, s));
    setTimeout(scrollTop, 0);
  };
  const openReport = async (id) => {
    setBusy(true);
    try { setReport(await api.companyMaturityResult(id)); setStage('report'); } catch (e) { setError(e.message || '載入失敗'); } finally { setBusy(false); }
  };
  const acceptNotice = async () => {
    setBusy(true);
    try { await api.companyMaturityNotice(); setMe((m) => ({ ...m, noticeAccepted: true })); } finally { setBusy(false); }
  };

  const goVersion = (version) => {
    // 切換版本：先把目前的進度存起來；另一版若已有草稿就接著填，沒有就從共用資料（分流、人數、產業、需求）開始。
    const other = me.drafts[version];
    const base = other ? stateFromDraft(other) : { ...emptyState(), version, g1: st.g1, p1: st.p1, p2: st.p2, n: st.n, sx: version === 'starter' ? st.sx : null };
    api.saveCompanyMaturityDraft(st).catch(() => {});
    setMe((m) => ({ ...m, drafts: { ...m.drafts, [st.version]: { ...st } } }));
    dirty.current = true;
    setSt({ ...base, version });
    setPage(0); setShowInvalid(false);
    setTimeout(scrollTop, 0);
  };

  const funnelReady = st.g1 && st.p1 && st.p2;
  const beginQuestions = () => {
    const goes = cfg.g1.options.find((o) => o.label === st.g1)?.goes ?? 'full';
    const base = st.version === goes ? st : { ...emptyState(), version: goes, g1: st.g1, p1: st.p1, p2: st.p2 };
    const existing = me.drafts[goes];
    dirty.current = true;
    setSt(existing && st.version !== goes ? { ...stateFromDraft(existing), g1: st.g1, p1: st.p1, p2: st.p2 } : { ...base, version: goes });
    setStage('questions'); setPage(0); setShowInvalid(false);
    setTimeout(scrollTop, 0);
  };

  const cur = pages[page];
  const pageMissing = () => {
    if (!cur) return [];
    if (cur.kind === 'items') {
      const m = cur.items.filter((it) => st.answers[it.id] == null).map((it) => it.id);
      if (cur.last && st.version === 'starter' && !st.sx) m.push('SX');
      return m;
    }
    return needsMissing(st);
  };
  const next = () => {
    const miss = pageMissing();
    if (miss.length) {
      setShowInvalid(true);
      document.querySelector(`[data-question-id="${miss[0]}"], [data-need-id="${miss[0]}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    setShowInvalid(false); setPage((p) => p + 1); setTimeout(scrollTop, 0);
  };
  const prev = () => { setShowInvalid(false); setPage((p) => Math.max(0, p - 1)); setTimeout(scrollTop, 0); };
  const submit = async () => {
    if (pageMissing().length) { setShowInvalid(true); return; }
    if (needProfile && (!prof.company.trim() || !prof.title.trim())) { setShowInvalid(true); setError('請填寫公司／組織與職稱，我們才能產生報告。'); return; }
    setBusy(true); setError('');
    try {
      if (needProfile) await updateProfile({ profile: { company: prof.company, title: prof.title, ...(prof.phone.trim() ? { phone: prof.phone } : {}) } });
      await api.saveCompanyMaturityDraft(st);
      const r = await api.submitCompanyMaturity(st.version);
      dirty.current = false;
      setReport(r); setStage('report');
      setMe(null); load();
      setTimeout(scrollTop, 0);
    } catch (e) { setError(e.message || '送出失敗，請稍後再試'); } finally { setBusy(false); }
  };

  if (error && !cfg) return <main className="mx-auto max-w-2xl px-4 py-10"><p role="alert" className="text-sm text-red-700">{error}</p></main>;
  if (!cfg || !me) return <LoadingState />;

  const answeredCount = st.version ? itemsAnswered(cfg, st) : 0;
  const totalItems = st.version ? cfg.items[st.version].length : 0;
  const otherVersion = st.version === 'full' ? 'starter' : 'full';

  return (
    <main className="mx-auto max-w-2xl px-4 py-6 sm:px-6 sm:py-8" ref={topRef}>
      {stage === 'report' && report && <CompanyMaturityReport report={report} onBack={() => { setStage('entry'); setReport(null); }} />}

      {stage === 'entry' && (
        <div className="space-y-5">
          <header>
            <h1 className="text-2xl font-bold text-slate-900">{cfg.copy.title}</h1>
            <p className="mt-2 text-base leading-relaxed text-slate-700">{cfg.copy.subtitle}</p>
          </header>
          <p className="rounded-xl bg-paper-50 p-4 text-sm leading-relaxed text-slate-700 ring-1 ring-ink-700/10">{cfg.copy.reminder}</p>
          <Collapsible id="cm-guide" title="評測目的與架構" summary="這份評測是什麼、怎麼填、您會拿到什麼">
            <dl className="space-y-3 text-sm leading-relaxed text-slate-700">
              {cfg.guide.map((g) => (
                <div key={g.title}>
                  <dt className="font-semibold text-slate-900">{g.title}</dt>
                  <dd className="mt-0.5">{g.body}</dd>
                </div>
              ))}
            </dl>
          </Collapsible>
          {!me.noticeAccepted && <Notice onAccept={acceptNotice} busy={busy} />}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          {Object.entries(me.drafts).filter(([, d]) => d).map(([v]) => (
            <button key={v} type="button" disabled={!me.noticeAccepted} onClick={() => resume(v)} className="btn-secondary block min-h-[48px] w-full rounded-full px-5 py-2.5 text-sm font-semibold disabled:opacity-50">繼續上次的作答（{VERSION_NAME[v]}）</button>
          ))}
          <button type="button" disabled={!me.noticeAccepted} onClick={startFresh} className="btn-primary block min-h-[48px] w-full rounded-full px-5 py-2.5 text-base font-semibold disabled:opacity-50">{me.submissions.length ? '重新作答一次' : '開始評測'}</button>
          {me.submissions.length > 0 && (
            <section aria-label="過去的結果" className="surface p-4">
              <h2 className="text-base font-bold text-slate-900">過去的結果</h2>
              <ul className="mt-2 divide-y divide-slate-100">
                {me.submissions.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span>{formatDate(s.submittedAt)}・{VERSION_NAME[s.version]}{s.level ? `・${s.level}` : ''}</span>
                    <button type="button" disabled={busy} onClick={() => openReport(s.id)} className="min-h-[44px] shrink-0 px-2 font-semibold text-ink-700 underline">看報告</button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {stage === 'funnel' && (
        <div className="space-y-6">
          <header>
            <h1 className="text-xl font-bold text-slate-900">先簡單了解一下貴公司</h1>
            <p className="mt-1 text-sm text-slate-600">三個問題，各點一下就好。</p>
          </header>
          <fieldset className="space-y-2" data-need-id="G1">
            <legend className="mb-2 text-base font-semibold text-slate-900">{cfg.g1.text}</legend>
            <div role="radiogroup" aria-label={cfg.g1.text} className="flex flex-col gap-2">
              {cfg.g1.options.map((o) => <Chip key={o.label} selected={st.g1 === o.label} onClick={() => update({ g1: o.label })}>{o.label}</Chip>)}
            </div>
            {st.g1 && cfg.g1.options.find((o) => o.label === st.g1)?.goes === 'starter' && (
              <p className="rounded-xl bg-paper-50 p-3 text-sm text-slate-700 ring-1 ring-ink-700/10">{cfg.copy.starterEntry}</p>
            )}
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-base font-semibold text-slate-900">{cfg.p1.text}</legend>
            <div role="radiogroup" aria-label={cfg.p1.text} className="flex flex-wrap gap-2">
              {cfg.p1.options.map((o) => <Chip key={o} selected={st.p1 === o} onClick={() => update({ p1: o })}>{o}</Chip>)}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-base font-semibold text-slate-900">{cfg.p2.text}</legend>
            <div role="radiogroup" aria-label={cfg.p2.text} className="flex flex-wrap gap-2">
              {cfg.p2.options.map((o) => <Chip key={o} selected={st.p2 === o} onClick={() => update({ p2: o })}>{o}</Chip>)}
            </div>
          </fieldset>
          <div className="flex gap-3">
            <button type="button" onClick={() => { setStage('entry'); load(); }} className="btn-secondary min-h-[48px] rounded-full px-5 py-2.5 text-sm font-semibold">返回</button>
            <button type="button" disabled={!funnelReady} onClick={beginQuestions} className="btn-primary min-h-[48px] flex-1 rounded-full px-5 py-2.5 text-base font-semibold disabled:opacity-50">開始作答</button>
          </div>
        </div>
      )}

      {stage === 'questions' && cur && (
        <div className="space-y-5">
          <div className="sticky top-[var(--app-header-h,49px)] z-20 -mx-4 border-b border-slate-200 bg-white/90 px-4 py-2.5 backdrop-blur sm:-mx-6 sm:px-6">
            <div className="flex items-center justify-between text-sm font-medium text-slate-600">
              <span>{VERSION_NAME[st.version]}・第 {page + 1} / {pages.length} 頁</span>
              <span aria-live="polite" className="text-xs text-slate-500">{saved}</span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((page / pages.length) * 100)} aria-label="作答進度">
              <div className="h-full bg-ink-700 transition-all" style={{ width: `${Math.round((page / pages.length) * 100)}%` }} />
            </div>
          </div>

          {cur.kind === 'items' && (
            <>
              <header>
                <h1 className="text-xl font-bold text-slate-900">{cur.name}</h1>
                {page === 0 && <p className="mt-2 text-sm leading-relaxed text-slate-600">{cfg.copy.reminder}</p>}
                <p className="mt-1 text-xs text-slate-500">已答 {answeredCount} / {totalItems} 題。1 ＝非常不同意，5 ＝非常同意。</p>
              </header>
              {cur.items.map((it, i) => (
                <div key={it.id}>
                  <QuestionCard
                    number={i + 1}
                    question={{ id: it.id, text: it.text }}
                    scale={cfg.scale}
                    value={st.answers[it.id]}
                    onChange={setAnswer}
                    invalid={showInvalid && st.answers[it.id] == null}
                  />
                  {it.hint && <p className="mt-1.5 px-1 text-xs leading-relaxed text-slate-500"><span className="font-semibold">{it.hintTerm}：</span>{it.hint}</p>}
                </div>
              ))}
              {cur.last && st.version === 'starter' && (
                <fieldset data-need-id="SX" className={`rounded-xl border px-4 py-4 ${showInvalid && !st.sx ? 'border-red-300 bg-red-50' : 'border-ink-700/10 bg-paper-50'}`}>
                  <legend className="float-left mb-3 w-full text-base font-medium leading-relaxed text-slate-900">{cfg.sx.text}</legend>
                  <div role="radiogroup" aria-label={cfg.sx.text} className="clear-both flex flex-wrap gap-2">
                    {cfg.sx.options.map((o) => <Chip key={o} selected={st.sx === o} onClick={() => update({ sx: o })}>{o}</Chip>)}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-500"><span className="font-semibold">影子 AI：</span>{cfg.sx.hint}</p>
                </fieldset>
              )}
            </>
          )}

          {cur.kind === 'needs' && (
            <>
              <header>
                <h1 className="text-xl font-bold text-slate-900">最後，想聽聽您的期待</h1>
                <p className="mt-1 text-sm text-slate-600">這一頁不計分，是讓顧問知道從哪裡聊起。</p>
              </header>
              {[['N1', 'n1'], ['N2', 'n2'], ['N3', 'n3']].map(([qid, key]) => {
                const q = cfg.needs[qid];
                const bad = showInvalid && !st.n[key].length;
                return (
                  <fieldset key={qid} data-need-id={qid} className={`rounded-xl border px-4 py-4 ${bad ? 'border-red-300 bg-red-50' : 'border-ink-700/10 bg-paper-50'}`}>
                    <legend className="float-left mb-3 w-full text-base font-medium leading-relaxed text-slate-900">{q.text}<span className="ml-1 text-sm font-normal text-slate-500">（最多 {q.max} 項，已選 {st.n[key].length}）</span></legend>
                    <div role="group" aria-label={q.text} className="clear-both flex flex-wrap gap-2">
                      {q.options.map((o) => <Chip key={o} role="checkbox" selected={st.n[key].includes(o)} disabled={st.n[key].length >= q.max} onClick={() => toggleMulti(key, o, q.max)}>{o}</Chip>)}
                    </div>
                  </fieldset>
                );
              })}
              {[['N4a', 'n4a'], ['N4b', 'n4b']].map(([qid, key]) => {
                const q = cfg.needs[qid];
                const bad = showInvalid && !st.n[key];
                return (
                  <fieldset key={qid} data-need-id={qid} className={`rounded-xl border px-4 py-4 ${bad ? 'border-red-300 bg-red-50' : 'border-ink-700/10 bg-paper-50'}`}>
                    <legend className="float-left mb-3 w-full text-base font-medium leading-relaxed text-slate-900">{q.text}</legend>
                    <div role="radiogroup" aria-label={q.text} className="clear-both flex flex-wrap gap-2">
                      {q.options.map((o) => <Chip key={o} selected={st.n[key] === o} onClick={() => setN({ [key]: o })}>{o}</Chip>)}
                    </div>
                  </fieldset>
                );
              })}
              <div>
                <label htmlFor="cm-n5" className="block text-base font-medium text-slate-900">{cfg.needs.N5.text}<span className="ml-1 text-sm font-normal text-slate-500">（選填）</span></label>
                <p className="mt-1 text-xs text-amber-800">{cfg.copy.n5Reminder}</p>
                <textarea id="cm-n5" rows={3} maxLength={cfg.needs.N5.maxLength} value={st.n.n5} onChange={(e) => setN({ n5: e.target.value })} className="input mt-2 w-full text-base" />
                <p className="mt-1 text-right text-xs text-slate-500">{st.n.n5.length} / {cfg.needs.N5.maxLength}</p>
              </div>
              <div className="rounded-xl bg-paper-50 p-4 ring-1 ring-ink-700/10">
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" checked={st.n.n6} onChange={(e) => setN({ n6: e.target.checked })} className="mt-1 h-5 w-5 shrink-0" />
                  <span className="text-sm leading-relaxed text-slate-800"><span className="font-semibold">{cfg.needs.N6.options[0]}</span>：{cfg.needs.N6.text}<span className="mt-1 block text-xs text-slate-600">{cfg.copy.n6Explain}</span></span>
                </label>
              </div>
            </>
          )}

          {cur.kind === 'needs' && needProfile && (
            <fieldset className="space-y-3 rounded-xl border border-ink-700/10 bg-paper-50 px-4 py-4" aria-label="最後一步">
              <legend className="px-1 text-base font-semibold text-slate-900">最後一步：請留下公司與職稱</legend>
              <p className="text-sm text-slate-600">這是為了在報告上標示是哪一家公司，顧問與您聯繫時也才知道怎麼稱呼。</p>
              {[['company', '公司／組織', true, 'organization'], ['title', '職稱', true, 'organization-title'], ['phone', '手機（選填）', false, 'tel']].map(([k, label, req, ac]) => (
                <label key={k} className="block">
                  <span className="mb-1 block text-sm font-medium text-slate-700">{label}{req && <span className="text-red-700"> *</span>}</span>
                  <input value={prof[k]} onChange={(e) => setProf((p) => ({ ...p, [k]: e.target.value }))} autoComplete={ac} inputMode={k === 'phone' ? 'tel' : undefined} aria-invalid={showInvalid && req && !prof[k].trim() ? 'true' : undefined} className="input w-full text-base" />
                </label>
              ))}
            </fieldset>
          )}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          {showInvalid && pageMissing().length > 0 && <p role="alert" className="text-sm font-medium text-red-700">這一頁還有 {pageMissing().length} 項沒填，填完才能繼續。</p>}
          <div className="flex gap-3">
            <button type="button" onClick={page === 0 ? () => { setStage('funnel'); } : prev} className="btn-secondary min-h-[48px] rounded-full px-5 py-2.5 text-sm font-semibold">上一步</button>
            {cur.kind === 'needs'
              ? <button type="button" aria-busy={busy} disabled={busy} onClick={submit} className="btn-primary min-h-[48px] flex-1 rounded-full px-5 py-2.5 text-base font-semibold disabled:opacity-50">{busy ? '送出中…' : '送出，看我的報告'}</button>
              : <button type="button" onClick={next} className="btn-primary min-h-[48px] flex-1 rounded-full px-5 py-2.5 text-base font-semibold">下一頁</button>}
          </div>
          <p className="text-center text-xs text-slate-500">
            想改填{VERSION_NAME[otherVersion]}？<button type="button" onClick={() => goVersion(otherVersion)} className="min-h-[44px] px-1 font-semibold text-ink-700 underline">切換到{VERSION_NAME[otherVersion]}</button>（目前的進度會保留）
          </p>
        </div>
      )}
      {!user?.entry && <p className="mt-8 text-center"><button type="button" onClick={() => navigate('/home')} className="min-h-[44px] px-3 text-sm text-slate-500 underline print:hidden">回到我的評量</button></p>}
    </main>
  );
}
