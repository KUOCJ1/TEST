import BackgroundQuestions from './components/BackgroundQuestions.jsx';
import { missingBackground } from './utils/background.js';
import SinceLastCard from './components/SinceLastCard';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { getAssessment } from './data/assessments/index.js';
import { answeredCount, buildResult, isComplete, unansweredQuestionIds } from './utils/scoring';
import { readJSON, writeJSON, removeKey } from './utils/storage';
import { resultSummaryText, copyToClipboard } from './utils/format';
import { api } from './api/client';
import ProgressBar from './components/ProgressBar';
import QuestionCard from './components/QuestionCard';
import LearningScope from './learning/LearningScope';
import ResultPanel from './components/ResultPanel';
import SubmitBurst from './components/SubmitBurst';
import RaterPrivacyNote from './components/RaterPrivacyNote';
import RaterSubmittedNotice from './components/RaterSubmittedNotice.jsx';
import { useConfirm } from './components/useConfirm';
import { badgeBg } from './utils/color';
import CompassIntro from './components/compass/CompassIntro.jsx';
import { GUIDES, guidePathFor } from './data/assessment-guides.js';
import RaterOpenComments from './components/RaterOpenComments';
import { isSelf } from './utils/ownSubmissions.js';

const ORDINALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
// 草稿 key 要把「評誰、以什麼身分評」放進去：先評 A 再評 B、或自評之後再評別人，答案不能互相帶過去
// （v3：舊版共用同一個 key 且送出後不清除，捨棄舊草稿）。
const RATER_LABEL = { manager: '主管', peer: '同儕', subordinate: '部屬' };
const draftKey = (userId, assessmentId, rateeId, raterType) => (
  raterType && raterType !== 'self' && rateeId
    ? `aiassess_draft_${userId}_${assessmentId}_${raterType}_${rateeId}_v3`
    : `aiassess_draft_${userId}_${assessmentId}_v3`
);

export default function SurveyApp({ user = { id: 'guest', name: '訪客' }, assessmentId = 'ai-competency', rateeId, raterType, rateeName, onSubmitted }) {
  const baseConfig = useMemo(() => getAssessment(assessmentId), [assessmentId]);
  // 有「題集版本」的題庫（例如領導力羅盤：精簡版／完整版）用 selectForm 取得作答視圖，
  // 計分改走題庫自己的 SCORING；其他題庫維持原本的共用計分，行為完全不變。
  const [form, setForm] = useState(null);
  const activeForm = form ?? baseConfig?.DEFAULT_FORM ?? null;
  const config = useMemo(
    () => (baseConfig?.selectForm ? baseConfig.selectForm(activeForm) : baseConfig),
    [baseConfig, activeForm],
  );
  const rater = raterType && raterType !== 'self' ? 'other' : 'self';
  const scoring = useMemo(() => {
    const own = baseConfig?.SCORING;
    if (!own) return { answeredCount, isComplete, unansweredQuestionIds, buildResult };
    return {
      answeredCount: (a, c) => own.answeredCount(a, c, { rater }),
      isComplete: (a, c) => own.isComplete(a, c, { rater }),
      unansweredQuestionIds: (a, c) => own.unansweredQuestionIds(a, c, { rater }),
      buildResult: (a, c) => own.buildResult(a, c, { rater }),
    };
  }, [baseConfig, rater]);
  const navigate = useNavigate();
  const confirm = useConfirm();

  const storageKey = useMemo(() => draftKey(user.id, assessmentId, rateeId, raterType), [user.id, assessmentId, rateeId, raterType]);
  const [answers, setAnswers] = useState(() => readJSON(storageKey, {}));
  const [phase, setPhase] = useState('pre');
  // 這個評量若屬於某個班別，班別本身已經知道現在是課前還是課後——不必再讓學員自己
  // 選（S-04）。autoPhase 非 null 時代表已判定並鎖定，只顯示結果供確認；仍在載入
  // 或本來就不屬於任何班別（例如自主重測）時維持原本可手動切換的行為。
  const [autoPhase, setAutoPhase] = useState(null);
  // 做過這份評量才需要選「課前／課後」；第一次作答一律是課前，不讓新使用者面對看不懂的選項。
  const [hasPrior, setHasPrior] = useState(false);
  // 班級附加的問卷：這次的結果會提供給哪個班的教練（作答前就要說清楚）。
  const [requestedBy, setRequestedBy] = useState(null);
  // 360° 他評的開放題（選填，Sprint 46）。
  const [openComments, setOpenComments] = useState({ keep: '', change: '' });
  const [result, setResult] = useState(null);
  const [invalidIds, setInvalidIds] = useState([]);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submissionId, setSubmissionId] = useState(null);
  const [submitError, setSubmitError] = useState('');
  // 剛送出成功時放一次光斑。
  const [celebrate, setCelebrate] = useState(false);
  const endCelebration = useCallback(() => setCelebrate(false), []);
  // 長問卷（如 L9D 90 題）以構面分頁，避免一次攤開太多題目造成疲勞作答；
  // 題數較少的題庫（≤40 題）維持單頁，行為與過去完全相同。
  // 他評（一般 360°，非嚴格隱私題庫）才有開放題。
  const showOpenComments = Boolean(raterType && raterType !== 'self' && baseConfig?.SUPPORTS_360 && !baseConfig?.STRICT_RATER_PRIVACY);
  const paginated = !!config && config.DIMENSIONS.length > 1 && (baseConfig.PAGINATE ?? config.TOTAL_QUESTIONS > 40);
  const [pageIndex, setPageIndex] = useState(0);

  const questionRefs = useRef({});
  const resultRef = useRef(null);

  const answered = useMemo(() => (config ? scoring.answeredCount(answers, config) : 0), [answers, config, scoring]);

  useEffect(() => {
    if (raterType && raterType !== 'self') return undefined; // 評測他人與課前/課後無關，維持手動
    let active = true;
    api.assessments().then((list) => active && setRequestedBy(list.find((a) => a.id === assessmentId)?.requestedBy?.[0] ?? null)).catch(() => {});
    Promise.all([api.myGroups(), api.mySubmissions()])
      .then(([groups, subs]) => {
        if (!active) return;
        setHasPrior(subs.some((s) => isSelf(s) && (s.assessmentId ?? 'ai-competency') === assessmentId));
        const group = groups.find((g) => (g.assessmentId ?? 'ai-competency') === assessmentId);
        if (!group) return; // 不屬於任何班別：系統無從判斷，保留手動切換
        const done = new Set(
          subs
            .filter((s) => isSelf(s) && s.groupId === group.id)
            .map((s) => s.phase ?? 'pre'),
        );
        const derived = done.has('pre') && !done.has('post') ? 'post' : 'pre';
        setAutoPhase(derived);
        setPhase(derived);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [assessmentId, raterType]);

  const handleChange = useCallback(
    (qid, value) => {
      setAnswers((prev) => {
        const next = { ...prev, [qid]: value };
        writeJSON(storageKey, next);
        return next;
      });
      setInvalidIds((prev) => (prev.length ? prev.filter((id) => id !== qid) : prev));
    },
    [storageKey],
  );

  // 捲動並聚焦到某一題（若跨頁，先切到該題所在分頁，等下一輪渲染完成再捲動——
  // ref 只有在該分頁真正被渲染出來後才會存在）。
  const focusQuestion = useCallback((qid) => {
    requestAnimationFrame(() => {
      const el = questionRefs.current[qid];
      if (el?.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }, []);

  const handleSubmit = useCallback(async () => {
    if (!config) return;
    const missing = [...scoring.unansweredQuestionIds(answers, config), ...missingBackground(baseConfig, answers)];
    if (!scoring.isComplete(answers, config) || missing.length > 0) {
      setInvalidIds(missing);
      const firstMissingId = missing[0];
      if (paginated) {
        const dimIdx = config.DIMENSIONS.findIndex((d) => d.questions.some((q) => q.id === firstMissingId));
        if (dimIdx !== -1 && dimIdx !== pageIndex) {
          setPageIndex(dimIdx);
          // 分頁切換後 DOM 要多一輪渲染才會出現該題目，rAF 兩層確保拿到最新的 ref。
          requestAnimationFrame(() => focusQuestion(firstMissingId));
          return;
        }
      }
      focusQuestion(firstMissingId);
      return;
    }
    setInvalidIds([]);
    setSubmitError('');
    setSubmitting(true);
    const r = scoring.buildResult(answers, config);
    try {
      const saved = await api.createSubmission({
        answers, result: r, assessmentId, phase, rateeId: rateeId || user.id, raterType: raterType || 'self',
        ...(showOpenComments ? { openComments } : {}),
      });
      // 送出成功後清掉草稿：否則下次（複測、課後）會預填上一次的答案，學員可能不看就送出。
      removeKey(storageKey);
      setSubmissionId(saved?.submission?.id ?? null);
      setResult(r);
      setCelebrate(true);
      onSubmitted?.(r);
      requestAnimationFrame(() => resultRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }));
    } catch (e) {
      setSubmitError(e.message || '送出失敗，請稍後再試');
    } finally {
      setSubmitting(false);
    }
  }, [answers, config, baseConfig, scoring, assessmentId, phase, rateeId, raterType, onSubmitted, user.id, paginated, pageIndex, focusQuestion, storageKey, showOpenComments, openComments]);

  const handleRetake = useCallback(async () => {
    if (!(await confirm('確定要重新作答嗎？目前畫面上的作答內容將被清空（先前已送出的紀錄不受影響）。'))) return;
    setAnswers({});
    writeJSON(storageKey, {});
    setResult(null);
    setInvalidIds([]);
    setCopied(false);
    setPageIndex(0);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [storageKey, confirm]);

  const handleCopy = useCallback(async () => {
    if (!result) return;
    const ok = await copyToClipboard(resultSummaryText(result));
    setCopied(ok);
    if (ok) setTimeout(() => setCopied(false), 2500);
  }, [result]);

  // 送出後先停在這頁看結果，使用者按下去才離開——不要一送出就被導頁，
  // 讓自己的分數／落點連一眼都看不到。
  const isRatingOthers = raterType && raterType !== 'self';
  const submitLabel = isRatingOthers ? '送出評測' : (<><span className="sm:hidden">送出評測</span><span className="hidden sm:inline">送出評測，立即查看落點分析</span></>);
  const handleContinue = useCallback(() => {
    navigate(isRatingOthers ? '/360' : `/analysis/${assessmentId}`);
  }, [navigate, isRatingOthers, assessmentId]);

  if (!config) {
    return <p className="py-20 text-center text-red-500">找不到評量設定（id: {assessmentId}）</p>;
  }

  const { DIMENSIONS, TOTAL_QUESTIONS } = config;
  const dimensionsToRender = DIMENSIONS
    .map((dim, di) => ({ dim, di }))
    .filter(({ di }) => !paginated || di === pageIndex);
  const visibleQuestionIds = dimensionsToRender.flatMap(({ dim }) => dim.questions.map((q) => q.id));
  const isLastPage = !paginated || pageIndex === DIMENSIONS.length - 1;

  // 鍵盤快速作答：選完分數後跳到「目前分頁內」的下一題；跨到下一段仍要靠
  // 「下一段」按鈕或分頁圓點手動切換，避免使用者按數字鍵不小心就翻頁。
  // 作答後自動帶到下一題（Sprint 8 驗收條件 8.5）：跳到「下一個還沒作答」的題目，
  // 不是單純的下一題——回頭補答中間漏掉的題目時，不會被拉回已經答過的地方。
  // 鍵盤作答（按數字鍵）同時移動焦點，讓人可以一路按數字鍵答完；滑鼠／觸控只捲動，
  // 不把焦點框帶過去。系統設定「減少動態效果」時改成瞬間定位。
  const handleAdvance = (qid, { viaKeyboard = false } = {}) => {
    const idx = visibleQuestionIds.indexOf(qid);
    if (idx === -1) return;
    const rest = visibleQuestionIds.slice(idx + 1);
    const nextId = rest.find((id) => answers[id] == null || answers[id] === '') ?? (viaKeyboard ? rest[0] : null);
    if (!nextId) return;
    const nextEl = questionRefs.current[nextId];
    if (viaKeyboard) nextEl?.querySelector('input[type="radio"]')?.focus({ preventScroll: true });
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    nextEl?.scrollIntoView?.({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
  };

  const goToPage = (i) => {
    setPageIndex(i);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const resultBlock = result && (
          <>
            {celebrate && <SubmitBurst onDone={endCelebration} />}
            {isRatingOthers ? (
              <RaterSubmittedNotice ref={resultRef} rateeName={rateeName} raterType={raterType} assessmentName={config.NAME} />
            ) : (
              <LearningScope assessmentId={assessmentId}><ResultPanel
                ref={resultRef}
                result={result}
                submissionId={submissionId}
                onRetake={handleRetake}
                onCopy={handleCopy}
                copied={copied}
              /></LearningScope>
            )}
            <div className="mt-6 flex justify-center">
              <button type="button" onClick={handleContinue} className="btn-primary px-7 py-3 text-base">
                {isRatingOthers ? '返回 360° 評測 →' : '查看完整分析 →'}
              </button>
            </div>
          </>
  );

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <div className="rounded-2xl bg-white px-5 py-7 shadow-lg shadow-slate-200/60 sm:px-8">
        <header className="text-center">
          <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">{config.NAME}</h1>
          {!result && <p className="mt-2 text-sm text-slate-400">{config.DESCRIPTION}</p>}
        </header>

        {baseConfig.REPORT === 'compass' && !result && <CompassIntro rater={rater} />}
        {baseConfig.REPORT !== 'compass' && GUIDES[assessmentId] && !result && !(raterType && raterType !== 'self') && (
          <p className="mt-4 text-center text-sm text-slate-500">
            第一次作答？<a href={guidePathFor(assessmentId, baseConfig)} target="_blank" rel="noreferrer" className="tap font-semibold text-brass-600 underline">先看這份評測在看什麼、結果怎麼讀</a>（新分頁開啟）
          </p>
        )}

        {requestedBy && !result && (
          <p className="mt-4 rounded-xl bg-brass-50 px-4 py-3 text-sm text-slate-700">「{requestedBy}」請你做這份問卷，送出後教練看得到這次的結果。</p>
        )}

        {/* 送出後只留標題與結果：作答說明、課前課後的選項都不再需要（走查：結果頁第一屏全是作答說明）。 */}
        {!result && (
        <div className="mt-5 rounded-xl bg-slate-50 p-4 text-[15px] leading-relaxed text-slate-600">
          歡迎填寫本評測系統。共 <strong className="text-slate-700">{TOTAL_QUESTIONS} 題</strong>
          {paginated && <>，分成 <strong className="text-slate-700">{DIMENSIONS.length} 段</strong>，可分段作答</>}
          ，請依真實狀況勾選。
          <br />
          <span className="mt-1 inline-block font-medium text-slate-700">
            {baseConfig.SCALE_LABELS
              ? `評分標準：${baseConfig.SCALE_LABELS[0].value} 分（${baseConfig.SCALE_LABELS[0].label}）～ ${baseConfig.SCALE_LABELS.at(-1).value} 分（${baseConfig.SCALE_LABELS.at(-1).label}）`
              : '評分標準：1 分（非常不同意）～ 5 分（非常同意）'}
          </span>
          {baseConfig.SCALE_HINT && <span className="mt-1 block text-sm text-slate-500">{baseConfig.SCALE_HINT}</span>}
        </div>
        )}

        {baseConfig.FORMS && !result && (
          <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="題集版本">
            <span className="text-sm font-medium text-slate-500">題集版本：</span>
            {baseConfig.FORMS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => { setForm(f.id); setPageIndex(0); setInvalidIds([]); }}
                aria-pressed={activeForm === f.id}
                className={`rounded-full px-4 py-1.5 text-sm font-semibold transition-colors ${
                  activeForm === f.id
                    ? 'bg-ink-700 text-white shadow-sm'
                    : 'border border-[color:var(--border-strong)] bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {f.name}
              </button>
            ))}
            <span className="text-xs text-slate-400">
              {baseConfig.FORMS.find((f) => f.id === activeForm)?.description}
            </span>
          </div>
        )}

        {rater === 'other' && baseConfig.RATER_NOTICE && (
          <div role="note" className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-600">
            <p className="font-semibold text-slate-700">關於你的匿名</p>
            <p className="mt-1">{baseConfig.RATER_NOTICE[raterType] ?? baseConfig.RATER_NOTICE.default}</p>
          </div>
        )}

        {rater === 'other' && !result && <RaterPrivacyNote assessmentId={assessmentId} className="mt-4" />}
        {raterType && raterType !== 'self' && rateeName && (
          <div className="mt-4 rounded-xl border border-brass-200 bg-brass-50 px-4 py-3 text-sm">
            <span className="font-semibold text-brass-600">你正在評估「{rateeName}」</span>
            <span className="ml-1 text-brass-600">{config.RATER_PROMPT ?? '的日常行為表現'}</span>
          </div>
        )}

        {!result && (!raterType || raterType === 'self') && <SinceLastCard assessmentId={assessmentId} enabled={phase === 'post'} />}

        {result ? null : autoPhase ? (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 px-4 py-2.5">
            <span className="text-sm font-medium text-slate-500">本次填答屬於：</span>
            <span className="rounded-full bg-ink-700 px-4 py-1.5 text-sm font-semibold text-white shadow-sm">
              {autoPhase === 'post' ? '課後複測' : '課前評測'}
            </span>
            <span className="text-xs text-slate-400">依所屬班別目前階段自動判定</span>
          </div>
        ) : !hasPrior ? null : (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-slate-500">本次填答屬於：</span>
            {[
              { id: 'pre', label: '課前評測' },
              { id: 'post', label: '課後複測' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPhase(opt.id)}
                aria-pressed={phase === opt.id}
                className={`rounded-full px-4 py-1.5 text-sm font-semibold transition-colors ${
                  phase === opt.id
                    ? 'bg-ink-700 text-white shadow-sm'
                    : 'border border-[color:var(--border-strong)] bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
            <span className="text-xs text-slate-400">課後複測可在「我的分析」看到學習增益</span>
          </div>
        )}

        {/* 結果出來後，結果放最上面、題目收進「查看我的作答」（手機上結果頁不再接著整份題目）。 */}
        {resultBlock}
        {!result && <ProgressBar answered={answered} total={TOTAL_QUESTIONS} />}
        {!result && (
          <p className="mt-1 flex items-center justify-end gap-1 text-xs text-slate-400">
            <Check className="h-3 w-3" />
            {answered > 0 ? '作答進度已自動儲存於本機，離開後可繼續填寫' : '進度會自動儲存在這個瀏覽器，可以隨時離開、之後繼續'}
          </p>
        )}

        {paginated && !result && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-4 py-2.5">
            <span className="text-sm font-semibold text-slate-600">
              第 {pageIndex + 1} / {DIMENSIONS.length} 段：{DIMENSIONS[pageIndex].subtitle}
            </span>
            <div className="flex flex-wrap gap-1">
              {DIMENSIONS.map((d, i) => {
                const done = d.questions.every((q) => answers[q.id] !== undefined);
                const active = i === pageIndex;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => goToPage(i)}
                    aria-label={`第 ${i + 1} 段：${d.subtitle}${done ? '（已完成）' : ''}`}
                    aria-current={active ? 'step' : undefined}
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                      active
                        ? 'bg-ink-700 text-white'
                        : done
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-white text-slate-400 ring-1 ring-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {done && !active ? <Check className="h-3.5 w-3.5" /> : i + 1}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {result ? (
          <details className="mt-6 rounded-xl border border-slate-200 bg-white px-4 py-1">
            <summary className="tap cursor-pointer text-sm font-semibold text-slate-600">查看我的作答（{answered} 題）</summary>
            <div className="pb-4">
        <form onSubmit={(e) => { e.preventDefault(); handleSubmit(); }}>
          {dimensionsToRender.map(({ dim, di }) => (
            <section key={dim.id} className="mt-7 first:mt-2">
              <h2 className="flex items-center gap-3 border-b border-slate-200 pb-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brass-200 text-base font-bold text-slate-900" aria-hidden="true">
                  {ORDINALS[di] || di + 1}
                </span>
                <span className="min-w-0">
                  <span className="sr-only">{ORDINALS[di] || di + 1}、</span>
                  <span className="block text-lg font-semibold leading-snug text-slate-900">{dim.name}</span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-sm font-normal text-slate-500">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: dim.color }} aria-hidden="true" />
                    {dim.subtitle}・{dim.questions.length} 題
                  </span>
                </span>
              </h2>
              <div className="mt-3 space-y-3">
                {dim.questions.map((q, qi) => (
                  <QuestionCard
                    key={q.id}
                    number={DIMENSIONS.slice(0, di).reduce((s, d) => s + d.questions.length, 0) + qi + 1}
                    question={q}
                    text={rater === 'other' ? q.textOther : undefined}
                    scale={baseConfig.SCALE_LABELS}
                    naLabel={(rater === 'other' && q.observability === 'low') || q.optional ? baseConfig.NA_LABEL : undefined}
                    naValue={baseConfig.NA_VALUE}
                    value={answers[q.id]}
                    onChange={handleChange}
                    onAdvance={handleAdvance}
                    invalid={invalidIds.includes(q.id)}
                    inputRef={(el) => (questionRefs.current[q.id] = el)}
                  />
                ))}
              </div>
            </section>
          ))}

          {baseConfig.BACKGROUND && isLastPage && (
            <BackgroundQuestions questions={baseConfig.BACKGROUND} answers={answers} onChange={handleChange} invalidIds={invalidIds} refs={questionRefs} />
          )}

          {invalidIds.length > 0 && (
            <p role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-600">
              還有 {invalidIds.length} 題尚未作答，已為你標示並捲動至第一題，請補齊後再送出。
            </p>
          )}
          {showOpenComments && (!paginated || isLastPage) && (
            <RaterOpenComments value={openComments} onChange={setOpenComments} rateeName={rateeName} />
          )}
          {submitError && (
            <p role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-600">
              {submitError}
            </p>
          )}

          {isLastPage && (
            <p className="mt-4 text-center text-xs text-slate-400">
              {isRatingOthers
                ? `將以「${RATER_LABEL[raterType] ?? '他評'}」身份送出，對方看不到是誰評的。`
                : autoPhase
                  ? `將以「${phase === 'post' ? '課後複測' : '課前評測'}」身份送出。`
                  : `將以「${phase === 'post' ? '課後複測' : '課前評測'}」身份送出，如需變更請至上方調整。`}
            </p>
          )}

          {paginated ? (
            <div className="mt-4 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => goToPage(pageIndex - 1)}
                disabled={pageIndex === 0}
                className="btn-secondary disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" /> 上一段
              </button>
              {isLastPage ? (
                // 刻意用 type="button" + 直接呼叫 handleSubmit，不用 type="submit" 交給表單
                // 原生送出：這顆按鈕跟上面的「下一段」共用同一個 DOM 位置，只有 type 不同——
                // 點「下一段」切到最後一段那一下，React 會在同一次點擊事件內把這顆按鈕的
                // type 從 button 同步改成 submit，瀏覽器原生的表單送出判定抓到的是「事件
                // 處理當下」的 type，於是同一下點擊反而立刻誤觸送出（用還沒切換過去的舊
                // answers 送出，導致假的「還有 90 題未答」）。改成 type="button" 完全避開
                // 這個瀏覽器原生表單行為與 React 同步重渲染之間的競態。
                <button
                  type="button"
                  onClick={handleSubmit}
                  aria-busy={submitting} disabled={submitting}
                  className="btn-primary flex-1 py-3.5 text-lg"
                >
                  {submitting ? '送出中…' : submitLabel}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => goToPage(pageIndex + 1)}
                  className="btn-primary flex-1"
                >
                  下一段：{DIMENSIONS[pageIndex + 1].subtitle} <ChevronRight className="h-4 w-4" />
                </button>
              )}
            </div>
          ) : (
            <button
              type="submit"
              aria-busy={submitting} disabled={submitting}
              className="btn-primary mt-2 w-full py-3.5 text-lg"
            >
              {submitting ? '送出中…' : submitLabel}
            </button>
          )}
        </form>
            </div>
          </details>
        ) : (
        <form onSubmit={(e) => { e.preventDefault(); handleSubmit(); }}>
          {dimensionsToRender.map(({ dim, di }) => (
            <section key={dim.id} className="mt-7 first:mt-2">
              <h2
                className="rounded-lg px-4 py-2.5 text-[15px] font-bold text-white"
                style={{ background: badgeBg(dim.color) }}
              >
                {ORDINALS[di] || di + 1}、{dim.name}
                <span className="ml-1 font-normal">（{dim.subtitle}）</span>
              </h2>
              <div className="mt-3 space-y-3">
                {dim.questions.map((q, qi) => (
                  <QuestionCard
                    key={q.id}
                    number={DIMENSIONS.slice(0, di).reduce((s, d) => s + d.questions.length, 0) + qi + 1}
                    question={q}
                    text={rater === 'other' ? q.textOther : undefined}
                    scale={baseConfig.SCALE_LABELS}
                    naLabel={(rater === 'other' && q.observability === 'low') || q.optional ? baseConfig.NA_LABEL : undefined}
                    naValue={baseConfig.NA_VALUE}
                    value={answers[q.id]}
                    onChange={handleChange}
                    onAdvance={handleAdvance}
                    invalid={invalidIds.includes(q.id)}
                    inputRef={(el) => (questionRefs.current[q.id] = el)}
                  />
                ))}
              </div>
            </section>
          ))}

          {baseConfig.BACKGROUND && isLastPage && (
            <BackgroundQuestions questions={baseConfig.BACKGROUND} answers={answers} onChange={handleChange} invalidIds={invalidIds} refs={questionRefs} />
          )}

          {invalidIds.length > 0 && (
            <p role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-600">
              還有 {invalidIds.length} 題尚未作答，已為你標示並捲動至第一題，請補齊後再送出。
            </p>
          )}
          {showOpenComments && (!paginated || isLastPage) && (
            <RaterOpenComments value={openComments} onChange={setOpenComments} rateeName={rateeName} />
          )}
          {submitError && (
            <p role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-600">
              {submitError}
            </p>
          )}

          {isLastPage && (
            <p className="mt-4 text-center text-xs text-slate-400">
              {isRatingOthers
                ? `將以「${RATER_LABEL[raterType] ?? '他評'}」身份送出，對方看不到是誰評的。`
                : autoPhase
                  ? `將以「${phase === 'post' ? '課後複測' : '課前評測'}」身份送出。`
                  : `將以「${phase === 'post' ? '課後複測' : '課前評測'}」身份送出，如需變更請至上方調整。`}
            </p>
          )}

          {paginated ? (
            <div className="mt-4 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => goToPage(pageIndex - 1)}
                disabled={pageIndex === 0}
                className="btn-secondary disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" /> 上一段
              </button>
              {isLastPage ? (
                // 刻意用 type="button" + 直接呼叫 handleSubmit，不用 type="submit" 交給表單
                // 原生送出：這顆按鈕跟上面的「下一段」共用同一個 DOM 位置，只有 type 不同——
                // 點「下一段」切到最後一段那一下，React 會在同一次點擊事件內把這顆按鈕的
                // type 從 button 同步改成 submit，瀏覽器原生的表單送出判定抓到的是「事件
                // 處理當下」的 type，於是同一下點擊反而立刻誤觸送出（用還沒切換過去的舊
                // answers 送出，導致假的「還有 90 題未答」）。改成 type="button" 完全避開
                // 這個瀏覽器原生表單行為與 React 同步重渲染之間的競態。
                <button
                  type="button"
                  onClick={handleSubmit}
                  aria-busy={submitting} disabled={submitting}
                  className="btn-primary flex-1 py-3.5 text-lg"
                >
                  {submitting ? '送出中…' : submitLabel}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => goToPage(pageIndex + 1)}
                  className="btn-primary flex-1"
                >
                  下一段：{DIMENSIONS[pageIndex + 1].subtitle} <ChevronRight className="h-4 w-4" />
                </button>
              )}
            </div>
          ) : (
            <button
              type="submit"
              aria-busy={submitting} disabled={submitting}
              className="btn-primary mt-2 w-full py-3.5 text-lg"
            >
              {submitting ? '送出中…' : submitLabel}
            </button>
          )}
        </form>
        )}

      </div>

      {/* 手機上題目很長：作答到一半時，固定一顆「還有 N 題未作答」捷徑，點了捲到第一題沒答的。
          分頁的長問卷不放（未答題可能在別頁）；桌機不顯示。 */}
      {!result && !paginated && config && answered > 0 && answered < TOTAL_QUESTIONS && (
        <button
          type="button"
          onClick={() => focusQuestion(scoring.unansweredQuestionIds(answers, config)[0])}
          className="fixed bottom-4 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink-700 px-5 text-sm font-semibold text-white shadow-cta ring-2 ring-brass-300/70 sm:hidden print:hidden"
        >
          還有 {TOTAL_QUESTIONS - answered} 題未作答 · 跳到下一題
        </button>
      )}

      <footer className="mt-6 text-center text-xs text-slate-400">{isRatingOthers ? '你的回饋會幫助對方看見自己的盲點，謝謝你撥空填寫。' : '本評測結果僅供自我檢視與學習路徑參考。'}</footer>
    </main>
  );
}
