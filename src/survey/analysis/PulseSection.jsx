import { useEffect, useMemo, useState } from 'react';
import { Repeat } from 'lucide-react';
import { api } from '../api/client';
import { getAssessment } from '../data/assessments/index.js';
import { RATER_LABELS } from '../constants/raterTypes';
import { focusDimension } from '../utils/focus';
import { formatDateShort } from '../utils/format';
import { CHANGE_LABELS, MIN_PULSE_RATERS, MAX_PULSE_RATERS, pulseItems, pulseQuestions, PULSE_ASSESSMENTS } from '../utils/pulse';
import PulseResultCard from '../components/PulseResultCard';
import { useConfirm } from '../components/useConfirm';
import { isSelf } from '../utils/ownSubmissions.js';

const OTHER_TYPES = ['manager', 'peer', 'subordinate'];

/**
 * 等你回覆的追蹤評分（評分者端，不分評量）。信裡的連結 ?pulse=… 會帶 openId，自動打開那一份。
 */
export function PulsesToRate({ openId = null }) {
  const [items, setItems] = useState([]);
  const [openPulse, setOpenPulse] = useState(openId);
  const [doneMsg, setDoneMsg] = useState('');
  useEffect(() => {
    let alive = true;
    Promise.resolve().then(() => api.pulsesToRate()).then((xs) => alive && setItems(xs)).catch(() => {});
    return () => { alive = false; };
  }, []);
  if (items.length === 0 && !doneMsg) return null;
  return (
    <section aria-label="等你回覆的追蹤評分" className="mb-6 rounded-2xl bg-white px-5 py-6 shadow-lg shadow-slate-200/60 sm:px-7">
      <h3 className="mb-1 text-base font-bold text-slate-700">等你回覆的追蹤評分</h3>
      <p className="mb-4 text-xs text-slate-400">同事一個月前請你給過回饋，這次只針對一個構面再評幾題，約 2 分鐘。結果以匿名彙總呈現。</p>
      {doneMsg && <p role="status" className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{doneMsg}</p>}
      <div className="space-y-3">
        {items.map((it) => (
          <div key={it.id} className="rounded-xl border border-slate-200 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-slate-700"><strong>{it.rateeName}</strong>・{it.dimensionName}・你的身分：{RATER_LABELS[it.raterType]}・{formatDateShort(it.closesAt)} 截止</p>
              {openPulse !== it.id && (
                <button type="button" onClick={() => setOpenPulse(it.id)} className="rounded-lg bg-ink-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-ink-800">開始評分</button>
              )}
            </div>
            {openPulse === it.id && (
              <PulseRaterForm
                item={it}
                onDone={() => { setItems((xs) => xs.filter((x) => x.id !== it.id)); setOpenPulse(null); setDoneMsg(`已送出對「${it.rateeName}」的追蹤評分，謝謝你！`); }}
              />
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function PulseRaterForm({ item, onDone }) {
  const config = getAssessment(item.assessmentId);
  const questions = pulseQuestions(item.assessmentId, item.dimensionId).filter((q) => item.itemIds.includes(q.id));
  const scale = config?.SCALE_LABELS ?? [1, 2, 3, 4, 5].map((v) => ({ value: v, label: String(v) }));
  const [answers, setAnswers] = useState({});
  const [change, setChange] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const complete = questions.length > 0 && questions.every((q) => answers[q.id]);
  const submit = async () => {
    setBusy(true); setError('');
    try {
      await api.submitPulse(item.id, { answers, change: change || null });
      onDone();
    } catch (e) {
      setError(e.message || '送出失敗');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="mt-3 space-y-4" onSubmit={(e) => { e.preventDefault(); if (complete) submit(); }}>
      <p className="rounded-lg bg-brass-50 px-3 py-2 text-sm text-brass-600">你正在評估「{item.rateeName}」{config?.RATER_PROMPT ?? '的日常行為表現'}（題目以本人的角度寫成，請依你觀察到的情形作答）</p>
      {questions.map((q, i) => (
        <fieldset key={q.id} className="space-y-1.5">
          <legend className="text-sm font-medium text-slate-800">{i + 1}. {q.text}</legend>
          <div className="flex flex-wrap gap-1.5">
            {scale.map((s) => (
              <label key={s.value} className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs ${answers[q.id] === s.value ? 'border-ink-700 bg-ink-700 text-white' : 'border-slate-300 text-slate-600'}`}>
                <input type="radio" className="sr-only" name={`${item.id}-${q.id}`} value={s.value} checked={answers[q.id] === s.value} onChange={() => setAnswers((a) => ({ ...a, [q.id]: s.value }))} />
                {s.value} {s.label}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium text-slate-800">和一個月前相比，他在「{item.dimensionName}」上（選填）</legend>
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(CHANGE_LABELS).map(([k, label]) => (
            <label key={k} className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs ${change === k ? 'border-ink-700 bg-ink-700 text-white' : 'border-slate-300 text-slate-600'}`}>
              <input type="radio" className="sr-only" name={`${item.id}-change`} value={k} checked={change === k} onChange={() => setChange(k)} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button type="submit" disabled={!complete || busy} className="rounded-lg bg-ink-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
        {busy ? '送出中…' : complete ? '送出追蹤評分' : `還有 ${questions.filter((q) => !answers[q.id]).length} 題未作答`}
      </button>
    </form>
  );
}

/**
 * 學員端：發起追蹤 360°、看進行中的狀態與結果。
 * @param {{ assessmentId: string, mySubs: Array }} props
 */
export default function PulseSection({ assessmentId, mySubs }) {
  const [data, setData] = useState(null);
  const [setup, setSetup] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!PULSE_ASSESSMENTS.has(assessmentId)) return undefined;
    let alive = true;
    Promise.resolve().then(() => api.myPulse(assessmentId)).then((d) => alive && setData(d)).catch(() => alive && setData(null));
    return () => { alive = false; };
  }, [assessmentId, reload]);

  const latestSelf = useMemo(() => mySubs
    .filter((s) => s.assessmentId === assessmentId && isSelf(s))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0], [mySubs, assessmentId]);

  if (!PULSE_ASSESSMENTS.has(assessmentId) || !data?.eligibility) return null;
  const { eligibility: elig, pulses } = data;
  if (elig.reason === 'NO_GROUP' || elig.reason === 'NO_SELF') return null;
  const open = pulses.find((p) => p.status === 'open');

  return (
    <section aria-label="追蹤 360°" className="mb-6 rounded-2xl bg-white px-5 py-6 shadow-lg shadow-slate-200/60 sm:px-7">
      <h3 className="mb-1 flex items-center gap-1.5 text-base font-bold text-slate-700"><Repeat className="h-4 w-4 text-brass-600" aria-hidden="true" /> 追蹤 360°</h3>
      <p className="mb-4 text-xs text-slate-400">
        上一次評量滿 30 天後，可以請評分者只針對一個構面再評幾題，看看別人眼中的你有沒有改變。每 30 天一次；回覆合計 3 位以上、全部回覆或截止後才顯示結果。教練也看得到彙總結果。
      </p>
      {open && <OpenPulseBar pulse={open} onCancelled={() => setReload((n) => n + 1)} />}
      {!open && elig.eligible && !setup && (
        <button type="button" onClick={() => setSetup(true)} className="rounded-lg bg-ink-700 px-4 py-2 text-sm font-semibold text-white hover:bg-ink-800">發起追蹤 360°</button>
      )}
      {!open && !elig.eligible && elig.reason === 'TOO_SOON' && (
        <p className="text-sm text-slate-600">{formatDateShort(elig.nextAvailableAt)} 之後可以發起下一次追蹤。</p>
      )}
      {setup && (
        <PulseSetup
          assessmentId={assessmentId}
          eligibility={elig}
          latestSelf={latestSelf}
          onCancel={() => setSetup(false)}
          onStarted={() => { setSetup(false); setReload((n) => n + 1); }}
        />
      )}
      {pulses.filter((p) => p.status !== 'open').length > 0 && (
        <div className="mt-4 space-y-3">
          {pulses.filter((p) => p.status !== 'open').map((p) => <PulseResultCard key={p.id} pulse={p} />)}
        </div>
      )}
    </section>
  );
}

function OpenPulseBar({ pulse, onCancelled }) {
  const confirm = useConfirm();
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
      <span>「{pulse.dimensionName}」追蹤進行中：已回覆 {pulse.respondedCount}／{pulse.raterCount} 位，{formatDateShort(pulse.closesAt)} 截止。</span>
      <button
        type="button"
        className="text-xs font-semibold text-red-600 hover:underline"
        onClick={async () => {
          if (!(await confirm({ title: '撤回這次追蹤？', message: '已收到的回覆會一併刪除，評分者的待辦也會消失。', confirmLabel: '撤回', danger: true }))) return;
          await api.cancelPulse(pulse.id).catch(() => {});
          onCancelled();
        }}
      >撤回</button>
    </div>
  );
}

function PulseSetup({ assessmentId, eligibility, latestSelf, onCancel, onStarted }) {
  const config = getAssessment(assessmentId);
  const defaultDim = focusDimension(latestSelf?.result?.dimensions ?? [])?.id ?? config?.DIMENSIONS?.[0]?.id;
  const [dimensionId, setDimensionId] = useState(defaultDim);
  // 評分者：預設勾選上一輪評過你的人（身分沿用）；其他同班成員可以加入、自己選身分。
  const [picked, setPicked] = useState(() => Object.fromEntries(eligibility.suggestedRaters.map((r) => [r.userId, r.raterType])));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const people = [
    ...eligibility.suggestedRaters.map((r) => ({ ...r, suggested: true })),
    ...eligibility.candidates.filter((c) => !eligibility.suggestedRaters.some((r) => r.userId === c.userId)),
  ];
  const count = Object.keys(picked).length;
  const toggle = (p) => setPicked((cur) => {
    const next = { ...cur };
    if (next[p.userId]) delete next[p.userId]; else next[p.userId] = p.raterType ?? 'peer';
    return next;
  });
  const dim = config?.DIMENSIONS?.find((d) => d.id === dimensionId);
  const start = async () => {
    setBusy(true); setError('');
    try {
      await api.startPulse({
        assessmentId, dimensionId, dimensionName: dim?.name ?? dimensionId, items: pulseItems(assessmentId, dimensionId),
        raters: Object.entries(picked).map(([userId, raterType]) => ({ userId, raterType })),
      });
      onStarted();
    } catch (e) {
      setError(e.message || '發起失敗');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <label className="block text-sm font-medium text-slate-700">
        要追蹤的構面（預設為你的焦點構面）
        <select value={dimensionId} onChange={(e) => setDimensionId(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
          {(config?.DIMENSIONS ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}（{d.questions.length} 題）</option>)}
        </select>
      </label>
      <fieldset>
        <legend className="text-sm font-medium text-slate-700">評分者（已選 {count} 位，需 {MIN_PULSE_RATERS}–{MAX_PULSE_RATERS} 位）</legend>
        <p className="text-xs text-slate-500">預設勾選上一輪評過你的人。系統會寄信邀請他們，他們也會在平台的 360° 頁看到。</p>
        <ul className="mt-2 space-y-1.5">
          {people.map((p) => (
            <li key={p.userId} className="flex flex-wrap items-center gap-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={Boolean(picked[p.userId])} onChange={() => toggle(p)} />
                {p.name}{p.suggested ? <span className="text-xs text-slate-400">（上一輪評過）</span> : null}
              </label>
              {picked[p.userId] && (
                <select aria-label={`${p.name} 的身分`} value={picked[p.userId]} onChange={(e) => setPicked((cur) => ({ ...cur, [p.userId]: e.target.value }))} className="rounded border border-slate-300 px-1.5 py-0.5 text-xs">
                  {OTHER_TYPES.map((t) => <option key={t} value={t}>{RATER_LABELS[t]}</option>)}
                </select>
              )}
            </li>
          ))}
        </ul>
      </fieldset>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={busy || count < MIN_PULSE_RATERS || count > MAX_PULSE_RATERS} onClick={start} className="rounded-lg bg-ink-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? '送出中…' : `寄出邀請（${count} 位）`}
        </button>
        <button type="button" onClick={onCancel} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-600">取消</button>
      </div>
    </div>
  );
}
