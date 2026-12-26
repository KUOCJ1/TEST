import { previousOf } from '../utils/focusReport.js';
import { selfSubmissions } from '../utils/ownSubmissions.js';
import { benchmarkIfEnough } from '../utils/privacyThreshold.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart3, FileText, Users, AlertCircle } from 'lucide-react';
import { api } from '../api/client';
import { getAssessment } from '../data/assessments/index.js';
import ResultPanel from '../components/ResultPanel';
import LearningScope from '../learning/LearningScope';
import PrintableReport from '../components/PrintableReport';
import TrendChart from '../components/charts/TrendChart';
import JourneyTimeline from '../components/JourneyTimeline';
import { buildGrowthEvents } from '../utils/growthTimeline';
import { CoachCommentPanel, GroupCommentPanel } from '../components/CoachCommentPanel';
import { computePercentile } from '../utils/analytics';
import { buildJourneyNarrative } from '../utils/narrative';
import { resultSummaryText, copyToClipboard, formatDateShort } from '../utils/format';
import InfoTip from '../components/InfoTip';
import LoadingState from '../components/LoadingState';
import { badgeBg, dimTextStyle } from '../utils/color';
import { badgeText } from '../utils/levelBadge';
import { isComparable, benchmarkFor, oldVersionNote } from '../utils/comparable.js';

export default function UserDashboard({ user, initialAssessmentId, onTakeSurvey, onResultLoad }) {
  const navigate = useNavigate();
  const [subs, setSubs] = useState(null);
  const [myGroups, setMyGroups] = useState([]);
  const [benchmark, setBenchmark] = useState(null);
  const [benchmarkLoading, setBenchmarkLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [selectedId, setSelectedId] = useState(initialAssessmentId ?? null);
  const [showReport, setShowReport] = useState(false);
  const [viewingSubId, setViewingSubId] = useState(null);
  const [growth, setGrowth] = useState({ goals: [], practice: null, sessions: [] });
  const benchmarkCache = useRef({});
  const [retryKey, setRetryKey] = useState(0);
  const loadData = useCallback(() => { setError(''); setRetryKey((k) => k + 1); }, []);

  useEffect(() => {
    let active = true;
    Promise.all([api.mySubmissions(), api.myGroups()])
      .then(([all, groups]) => {
        if (!active) return;
        // 班級限定的問卷（課後問卷）沒有分析頁，結果在問卷頁本身看；不要混進「我的分析」。
        // 只留自評：mySubmissions 也含「我評別人」的 360° 他評紀錄，混進來會讓最新結果、趨勢、進步幅度
        // 與傳給小幫手的結果變成剛評完的那位同事。
        const list = selfSubmissions(all).filter((s) => !getAssessment(s.assessmentId)?.CLASS_ONLY);
        setSubs(list);
        setMyGroups(groups);
        if (!selectedId && list.length > 0) {
          setSelectedId(list[0].assessmentId ?? 'ai-competency');
        }
      })
      .catch((e) => active && setError(e.message || '載入失敗'));
    return () => { active = false; };
  }, [retryKey]);  // eslint-disable-line react-hooks/exhaustive-deps

  // 成長紀錄的素材（目標、微練習、會談與反思）：任何一項失敗都只是少那一類事件，不影響分析頁。
  useEffect(() => {
    let active = true;
    Promise.all([
      api.myGoals?.().catch(() => []),
      api.myPractice?.().catch(() => null),
      api.myReflections?.().catch(() => []),
    ]).then(([goals, practice, sessions]) => {
      if (active) setGrowth({ goals: goals ?? [], practice: practice ?? null, sessions: sessions ?? [] });
    });
    return () => { active = false; };
  }, [retryKey]);

  // Notify parent of the currently displayed result for ChatBot context.
  useEffect(() => {
    if (!subs?.length || !onResultLoad) return;
    const activeId = selectedId ?? [...new Set(subs.map((s) => s.assessmentId ?? 'ai-competency'))][0];
    const latest = subs.filter((s) => (s.assessmentId ?? 'ai-competency') === activeId)[0];
    if (latest?.result) onResultLoad(latest.result);
  }, [subs, selectedId, onResultLoad]);

  // Benchmark fetch with in-memory cache per assessment id.
  useEffect(() => {
    if (!subs?.length) return undefined;
    const ids = [...new Set(subs.map((s) => s.assessmentId ?? 'ai-competency'))];
    const id = selectedId ?? ids[0];
    if (!id) return undefined;
    if (benchmarkCache.current[id]) {
      setBenchmark(benchmarkCache.current[id]);
      return undefined;
    }
    let active = true;
    setBenchmarkLoading(true);
    api.benchmark(id)
      .then((b) => {
        if (!active) return;
        benchmarkCache.current[id] = b;
        setBenchmark(b);
      })
      .catch(() => active && setBenchmark(null))
      .finally(() => active && setBenchmarkLoading(false));
    return () => { active = false; };
  }, [selectedId, subs]);

  if (subs === null && !error) return <LoadingState skeleton />;

  if (subs === null && error) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 text-center">
        <div className="rounded-2xl bg-white px-6 py-12 shadow-lg shadow-slate-200/60">
          <AlertCircle className="mx-auto h-12 w-12 text-red-300" />
          <h2 className="mt-4 text-xl font-bold text-slate-800">載入失敗</h2>
          <p className="mt-2 text-slate-500">{error}</p>
          <button type="button" onClick={loadData} className="btn-secondary mt-4">
            重試
          </button>
        </div>
      </main>
    );
  }

  if (!subs?.length) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 text-center">
        <div className="rounded-2xl bg-white px-6 py-12 shadow-lg shadow-slate-200/60">
          <BarChart3 className="mx-auto h-12 w-12 text-brass-300" />
          <h2 className="mt-4 text-xl font-bold text-slate-800">尚無評測紀錄</h2>
          <p className="mt-2 text-slate-500">完成一次評測後，這裡就會顯示你的能力落點與構面分析。</p>
          <button type="button" onClick={() => navigate('/home')} className="btn-primary mt-5 mx-auto">
            前往選擇評量
          </button>
        </div>
      </main>
    );
  }

  const assessmentIds = [...new Set(subs.map((s) => s.assessmentId ?? 'ai-competency'))];
  const activeId = selectedId ?? assessmentIds[0];
  const filtered = subs.filter((s) => (s.assessmentId ?? 'ai-competency') === activeId);
  const latest = filtered[0];
  // 題庫改版前的舊作答仍列在歷史裡，但不和新版的分數相減或畫在同一條趨勢線上。
  const sameVersion = filtered.filter((s) => isComparable(latest, s));
  const oldVersionCount = filtered.length - sameVersion.length;
  const oldest = sameVersion[sameVersion.length - 1];
  const myGroupForActive = myGroups.find((g) => g.assessmentId === activeId);

  const activeConfig = getAssessment(activeId);
  // 試用帳號不推 360°（首頁卡片也不顯示），與 AssessmentCard 一致。
  const isTrial = Boolean(user?.trial);
  const supports360 = !!activeConfig?.SUPPORTS_360 && !isTrial;
  // 風格輪廓型題庫（如 DISC）構面之間沒有優劣，總分／百分比／構面升降的「進步
  // 退步」語言在這裡沒有意義，整頁改用中性的「風格變化」呈現（見下方各區塊）。
  const profileMode = !!activeConfig?.PROFILE_MODE;

  // 全站常模：伺服器在樣本不足 3 人時已回空的；這裡再擋一次，舊快取或舊伺服器也不會印出百分位。
  const benchmarkForActive = benchmark?.assessmentId === activeId ? benchmarkFor(latest.result, benchmarkIfEnough(benchmark)) : null;
  const percentile = benchmarkForActive
    ? computePercentile(latest.result.total, benchmarkForActive.totals)
    : null;
  const isBenchmarkLoading = benchmarkLoading && !benchmarkForActive;

  const handleCopy = async () => {
    const ok = await copyToClipboard(resultSummaryText(latest.result));
    setCopied(ok);
    if (ok) setTimeout(() => setCopied(false), 2500);
  };

  const trendPoints = [...sameVersion].reverse().map((s) => ({
    label: formatDateShort(s.createdAt),
    value: s.result.total,
  }));

  const hasTrend = sameVersion.length > 1;
  const dimProgress = hasTrend
    ? latest.result.dimensions.map((d) => {
        const firstDim = oldest.result.dimensions.find((fd) => fd.id === d.id);
        const delta = firstDim ? d.score - firstDim.score : null;
        return { ...d, firstScore: firstDim?.score ?? null, firstMax: firstDim?.max ?? d.max, delta };
      })
    : [];

  // 課前 / 課後追蹤：優先採用明確標記的期別，否則退回「最早 vs 最新」。
  // filtered 為新到舊排序，故由尾端往前找最早的課前作答。
  const preSub = [...sameVersion].reverse().find((s) => s.phase === 'pre') ?? oldest;
  const postSub = sameVersion.find((s) => s.phase === 'post') ?? (hasTrend ? latest : null);
  const hasGain = preSub && postSub && preSub.id !== postSub.id;
  const labelledPhase = filtered.some((s) => s.phase === 'pre' || s.phase === 'post');
  const gain = hasGain
    ? {
        total: postSub.result.total - preSub.result.total,
        dims: postSub.result.dimensions
          .map((d) => {
            const pre = preSub.result.dimensions.find((p) => p.id === d.id);
            return { id: d.id, subtitle: d.subtitle, color: d.color, delta: pre ? d.score - pre.score : 0 };
          })
          .sort((a, b) => b.delta - a.delta),
      }
    : null;
  const topGain = gain?.dims?.[0] ?? null;

  const journeyNarrative = buildJourneyNarrative(sameVersion, profileMode);

  // 歷史紀錄可點開：預設看最新一筆，但點時間軸上任一節點就改看那一筆（S-03）。
  const viewingSub = viewingSubId ? filtered.find((s) => s.id === viewingSubId) : null;
  const reportSub = viewingSub ?? (showReport ? latest : null);
  const closeReport = () => { setShowReport(false); setViewingSubId(null); };

  return (
    <>
    {reportSub && (
      <LearningScope submissionId={reportSub.id}><PrintableReport
        result={reportSub.result}
        submissionId={reportSub.id}
        previous={previousOf(filtered, reportSub)}
        benchmark={benchmarkForActive}
        user={user}
        submittedAt={reportSub.createdAt}
        comments={reportSub.comments}
        onClose={closeReport}
      /></LearningScope>
    )}
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">

      {/* Screen header */}
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">我的能力分析</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            {user.name}，共完成 {subs.length} 次評測
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {/* 三種報告（個人分析／360°／PDF）互不相通，這裡先接上到 360° 的路
              （S-02），PDF 匯出維持原樣。 */}
          {supports360 && (
            <button
              type="button"
              onClick={() => navigate(`/360/${activeId}`)}
              className="btn-secondary"
            >
              <Users className="h-4 w-4" /> 前往 360° 評測
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowReport(true)}
            className="btn-secondary"
          >
            <FileText className="h-4 w-4" /> 產出 PDF 報告
          </button>
        </div>
      </header>

      {assessmentIds.length > 1 && (
        <div role="tablist" aria-label="選擇評量" className="mb-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap print:hidden">
          {assessmentIds.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeId === id}
              onClick={() => setSelectedId(id)}
              className={`rounded-lg px-4 py-2 text-left text-sm font-semibold transition-colors sm:text-center ${
                activeId === id
                  ? 'bg-ink-700 text-white'
                  : 'border border-[color:var(--border-strong)] bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {subs.find((s) => (s.assessmentId ?? 'ai-competency') === id)?.result?.assessmentName ?? id}
            </button>
          ))}
        </div>
      )}

      {latest && (
        <LearningScope submissionId={latest.id}>
          {isBenchmarkLoading && (
            <p className="mb-3 text-center text-xs text-slate-400">正在載入母體基準…</p>
          )}
          <ResultPanel
            result={latest.result}
            submissionId={latest.id}
            previous={previousOf(filtered, latest)}
            onRetake={() => onTakeSurvey(activeId)}
            onCopy={handleCopy}
            copied={copied}
            percentile={percentile}
            benchmarkDims={benchmarkForActive?.dimensionAverages ?? null}
          />

          <CoachCommentPanel comments={latest.comments} assessmentId={activeId} />
          <GroupCommentPanel group={myGroupForActive} />

          {oldVersionCount > 0 && <p className="mt-4 text-sm text-slate-500">{oldVersionNote(oldVersionCount, '次')}</p>}
          <JourneyTimeline
            narrative={journeyNarrative}
            submissions={filtered}
            onSelect={setViewingSubId}
            profileMode={profileMode}
            events={buildGrowthEvents({ ...growth, assessmentId: activeId })}
          />

          {/* 發展目標：報告上方已有「選一件事」可以直接訂目標，完整的目標清單在「我的學習」——
              這裡不再重複放一整塊目標面板（走查：我的分析頁超過一萬像素），只留一行入口。 */}
          <p className="mt-6 text-center text-sm text-slate-500">
            你的發展目標與微練習都在
            <button type="button" onClick={() => navigate('/learning')} className="tap ml-1 font-semibold text-brass-600 underline">我的學習</button>
          </p>

          {/* PROFILE_MODE（如 DISC）：構面沒有優劣，總分沒有心理計量意義，「增益」
              這個詞本身就暗示越高越好——改成中性的「風格變化」，比較課前／課後
              的主要風格徽章，而不是比較分數。 */}
          {gain && profileMode && (
            <section className="mt-6 rounded-2xl bg-white px-5 py-6 shadow-lg shadow-slate-200/60 sm:px-7">
              <h3 className="mb-1 flex items-center text-base font-bold text-slate-700">
                風格變化
                <InfoTip text="風格輪廓沒有好壞之分，這裡只是比較兩次評測落在哪一種風格組合，看看是否隨情境或刻意練習而有所不同。" />
              </h3>
              <p className="mb-4 text-xs text-slate-400">
                {labelledPhase ? '課前評測' : '首次'} → {labelledPhase ? '課後複測' : '最新'}
                （{formatDateShort(preSub.createdAt)} → {formatDateShort(postSub.createdAt)}）
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <span
                  className="rounded-full px-4 py-1.5 text-sm font-bold text-white"
                  style={{ background: badgeBg(preSub.result.level.color) }}
                >
                  {badgeText(preSub.result.level.badge)}
                </span>
                <span className="text-xl font-bold text-slate-300">→</span>
                <span
                  className="rounded-full px-4 py-1.5 text-sm font-bold text-white"
                  style={{ background: badgeBg(postSub.result.level.color) }}
                >
                  {badgeText(postSub.result.level.badge)}
                </span>
              </div>
              <p className="mt-4 text-center text-sm text-slate-500">
                {preSub.result.level.badge === postSub.result.level.badge
                  ? '兩次評測風格一致，看起來相當穩定。'
                  : '風格組合有所不同，這很正常——可能反映當下情境或角色的差異，不代表進步或退步。'}
              </p>
            </section>
          )}

          {gain && !profileMode && (
            <section className="mt-6 rounded-2xl bg-white px-5 py-6 shadow-lg shadow-slate-200/60 sm:px-7">
              <h3 className="mb-1 flex items-center text-base font-bold text-slate-700">
                學習增益
                <InfoTip text="第一次作答為「課前」基準，最新一次為「課後」，兩者相減即為學習成長幅度。可多次重測持續追蹤。" />
              </h3>
              <p className="mb-4 text-xs text-slate-400">
                {labelledPhase ? '課前評測' : '首次'} → {labelledPhase ? '課後複測' : '最新'}
                （{formatDateShort(preSub.createdAt)} → {formatDateShort(postSub.createdAt)}）
              </p>
              <div className="flex flex-wrap items-stretch gap-3">
                <div className="flex-1 rounded-xl bg-slate-50 px-4 py-3 text-center">
                  <p className="text-xs text-slate-400">課前總分</p>
                  <p className="mt-0.5 text-2xl font-extrabold text-slate-700">{preSub.result.total}</p>
                </div>
                <div className="flex items-center text-xl font-bold text-slate-300">→</div>
                <div className="flex-1 rounded-xl bg-slate-50 px-4 py-3 text-center">
                  <p className="text-xs text-slate-400">課後總分</p>
                  <p className="mt-0.5 text-2xl font-extrabold text-slate-700">{postSub.result.total}</p>
                </div>
                <div
                  className={`flex-1 rounded-xl px-4 py-3 text-center ${
                    gain.total > 0 ? 'bg-emerald-50' : gain.total < 0 ? 'bg-red-50' : 'bg-slate-50'
                  }`}
                >
                  <p className="text-xs text-slate-400">整體增益</p>
                  <p
                    className={`mt-0.5 text-2xl font-extrabold ${
                      gain.total > 0 ? 'text-emerald-600' : gain.total < 0 ? 'text-slate-600' : 'text-slate-500'
                    }`}
                  >
                    {gain.total > 0 ? `+${gain.total}` : gain.total}
                  </p>
                </div>
              </div>
              {topGain && topGain.delta > 0 && (
                <p className="mt-4 text-sm text-slate-500">
                  進步最多的構面是
                  <span className="mx-1 font-bold dim-text" style={dimTextStyle(topGain.color)}>{topGain.subtitle}</span>
                  （+{topGain.delta} 分），持續保持！
                </p>
              )}
            </section>
          )}

          {hasTrend && !profileMode && (
            <section className="mt-6 rounded-2xl bg-white px-5 py-6 shadow-lg shadow-slate-200/60 sm:px-7 print:hidden">
              <h3 className="mb-4 text-base font-bold text-slate-700">歷次總分趨勢</h3>
              <TrendChart
                points={trendPoints}
                min={latest.result.minScore}
                max={latest.result.maxScore}
              />
            </section>
          )}

          {hasTrend && (
            <section className="mt-6 rounded-2xl bg-white px-5 py-6 shadow-lg shadow-slate-200/60 sm:px-7 print:hidden">
              <h3 className="mb-4 text-base font-bold text-slate-700">
                {profileMode ? '構面位移追蹤' : '構面進步追蹤'}
                <span className="ml-2 text-sm font-normal text-slate-400">首次 vs 最新</span>
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4 text-left font-medium">構面</th>
                      <th className="py-2 pr-4 text-right font-medium">首次</th>
                      <th className="py-2 pr-4 text-right font-medium">最新</th>
                      <th className="py-2 text-right font-medium">{profileMode ? '位移' : '變化'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dimProgress.map((d) => (
                      <tr key={d.id} className="border-b border-slate-100 last:border-0">
                        <td className="py-2.5 pr-4">
                          <span className="font-semibold dim-text" style={dimTextStyle(d.color)}>{d.subtitle}</span>
                          <span className="ml-2 text-xs text-slate-400">{d.name}</span>
                        </td>
                        <td className="py-2.5 pr-4 text-right text-slate-500">
                          {d.firstScore}/{d.firstMax}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-semibold text-slate-700">
                          {d.score}/{d.max}
                        </td>
                        <td className="py-2.5 text-right font-bold">
                          {d.delta === null || d.delta === 0 ? (
                            <span className="text-slate-400">—</span>
                          ) : profileMode ? (
                            <span className="text-slate-500">{d.delta > 0 ? `← +${d.delta}` : `← ${d.delta}`}</span>
                          ) : d.delta > 0 ? (
                            <span className="text-emerald-600">+{d.delta} ↑</span>
                          ) : (
                            <span className="text-slate-600">{d.delta} ↓</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </LearningScope>
      )}
    </main>
    </>
  );
}
