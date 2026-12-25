import AssessmentOptions from '../components/AssessmentOptions';
import { groupByCategory } from '../utils/assessmentGroups.js';
import { useMemo, useState } from 'react';
import { Download, ChevronUp, ChevronDown, Search } from 'lucide-react';
import { getAssessment } from '../data/assessments/index.js';
import { aggregateStats, latestPerUser, snapshotConfig } from '../utils/analytics';
import { selfSubmissions } from '../utils/groupRows';
import { exportAdminCsv } from '../utils/csvExport';
import { useAssessmentFilter } from '../hooks/useAssessmentFilter';
import RadarChart from '../components/RadarChart';
import BarList from '../components/charts/BarList';
import LevelDistribution from '../components/charts/LevelDistribution';
import { formatDate } from '../utils/format';
import InfoTip from '../components/InfoTip';
import LearningResourceStatsPanel from './LearningResourceStatsPanel';
import DevelopmentFunnelPanel from './DevelopmentFunnelPanel';
import CohortTrendSection from './CohortTrendSection';
import { badgeBg } from '../utils/color';
import { badgeText } from '../utils/levelBadge';
import { useIsMobile } from '../hooks/useIsMobile';
import Collapsible from '../components/Collapsible';
import { oldVersionNote } from '../utils/comparable.js';

function Kpi({ label, value, suffix, tip }) {
  return (
    <div className="rounded-xl bg-white px-4 py-4 shadow-sm ring-1 ring-slate-100">
      <p className="flex items-center text-xs font-medium uppercase tracking-wide text-slate-400">
        {label}
        {tip && <InfoTip text={tip} />}
      </p>
      {/* 數字用大字；文字值（例如風格名稱「魅力領導者」）用 3xl 會擠爆卡片。 */}
      <p className={`mt-1 font-extrabold text-slate-800 ${typeof value === 'number' ? 'text-3xl' : 'text-xl leading-snug'}`}>
        {value}
        {suffix && <span className="ml-1 text-base font-semibold text-slate-400">{suffix}</span>}
      </p>
    </div>
  );
}

function compareRows(a, b, key, dir) {
  const mul = dir === 'asc' ? 1 : -1;
  if (key === 'level') return mul * a.level.badge.localeCompare(b.level.badge);
  if (key === 'when') return mul * (new Date(a.when).getTime() - new Date(b.when).getTime());
  const av = a[key];
  const bv = b[key];
  if (typeof av === 'string') return mul * av.localeCompare(bv);
  return mul * ((av ?? 0) - (bv ?? 0));
}

export default function AnalyticsTab({ submissions, users, adminAssessments: assessmentList, retiredIds = new Set(), groups = [] }) {
  // 已下架題庫：留在選單最後、標「已下架・唯讀」（可看可匯出，交接用）；不再參與跨評量比較。
  const adminAssessments = useMemo(() => [...assessmentList.filter((a) => !retiredIds.has(a.id)), ...assessmentList.filter((a) => retiredIds.has(a.id)).map((a) => ({ ...a, name: `${a.name}（已下架・唯讀）` }))], [assessmentList, retiredIds]);
  const mobile = useIsMobile();
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState('total');
  const [sortDir, setSortDir] = useState('desc');
  const initialId = adminAssessments[0]?.id ?? null;
  // 統計的單位是「受評者」：360° 的他評（userId 是評分者）不能當成評分者本人的成績，只算自評。
  const selfOnly = useMemo(() => selfSubmissions(submissions), [submissions]);
  const { activeId: selectedId, setSelectedId, filtered: filteredSubs } =
    useAssessmentFilter(selfOnly, initialId);

  // 已下架題庫沒有構面設定：構面與等級改從作答當下存的結果重建，統計與匯出照舊。
  const activeConfig = useMemo(() => {
    const cfg = selectedId ? getAssessment(selectedId) : null;
    return cfg?.RETIRED ? snapshotConfig(cfg, filteredSubs) : cfg;
  }, [selectedId, filteredSubs]);
  // 風格型題庫（DISC、識己®）沒有高低之分：不顯示「達成率」「總分」這類暗示越高
  // 越好的數字，改用中性的「傾向強度」「風格」（Sprint 7 驗收條件 7.8，沿用
  // Sprint 1 起的呈現原則；跨梯次區塊在 Sprint 6 已經這樣處理）。
  const profileMode = Boolean(activeConfig?.PROFILE_MODE);
  // 風格型題庫隱藏了總分／達成率欄位，預設的「依總分排序」就改成依最近作答。
  const effectiveSortKey = profileMode && (sortKey === 'total' || sortKey === 'percent') ? 'when' : sortKey;

  const stats = useMemo(
    () => (activeConfig ? aggregateStats(filteredSubs, activeConfig) : null),
    [filteredSubs, activeConfig],
  );

  const rows = useMemo(() => {
    if (!stats || !filteredSubs.length) return [];
    const latest = latestPerUser(filteredSubs);
    const countByUser = filteredSubs.reduce((m, s) => {
      m[s.userId] = (m[s.userId] || 0) + 1;
      return m;
    }, {});
    return latest
      .map((s) => {
        const u = users.find((x) => x.id === s.userId);
        return {
          id: s.userId,
          name: u?.name ?? s.userName ?? '（已移除）',
          email: u?.email ?? '—',
          total: s.result.total,
          percent: s.result.percent,
          level: s.result.level,
          attempts: countByUser[s.userId] || 1,
          when: s.createdAt,
          _latestSub: s,
        };
      })
      .sort((a, b) => b.total - a.total);
  }, [filteredSubs, users, stats]);

  // 填答者明細整張表沒有搜尋、排序，累積人數一多就只能靠瀏覽器 Ctrl-F（A-02）。
  const displayRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = rows;
    if (q) list = list.filter((r) => r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q));
    return [...list].sort((a, b) => compareRows(a, b, effectiveSortKey, sortDir));
  }, [rows, search, effectiveSortKey, sortDir]);

  const toggleSort = (key) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortKey(key); setSortDir(key === 'name' || key === 'email' ? 'asc' : 'desc'); }
  };

  const sortIcon = (column) =>
    effectiveSortKey === column ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : null;

  const memberCount = users.filter((u) => u.role !== 'admin').length;
  const dimCount = activeConfig?.DIMENSIONS?.length ?? 0;
  const topStyle = profileMode && stats
    ? [...stats.levelDistribution].sort((a, b) => b.count - a.count).find((d) => d.count > 0)
    : null;
  const columns = [
    { key: 'name', label: '姓名' },
    { key: 'email', label: 'Email' },
    ...(profileMode ? [] : [{ key: 'total', label: '總分' }, { key: 'percent', label: '達成率' }]),
    { key: 'level', label: profileMode ? '風格' : '落點等級' },
    { key: 'attempts', label: '次數' },
    { key: 'when', label: '最近作答' },
  ];

  return (
    <div>
      {/* 啟用／停用題庫是會影響全站學員的寫入操作，已移到管理後台頁首常駐區塊，
          這裡只留「選擇要看哪個題庫的分析」這個單純的篩選功能（A-03）。 */}
      {adminAssessments.length > 0 && (
        <section className="mb-5 rounded-2xl bg-white px-5 py-4 shadow-sm ring-1 ring-slate-100">
          <h3 className="mb-3 text-sm font-semibold text-slate-500"><label htmlFor="admin-assessment-select">選擇題庫</label></h3>
          {/* 手機：下拉選單（八個按鈕會佔掉整個第一屏）；平板以上維持按鈕列。 */}
          <select
            id="admin-assessment-select"
            value={selectedId ?? ''}
            onChange={(e) => setSelectedId(e.target.value)}
            className="input sm:hidden"
          >
            <AssessmentOptions items={adminAssessments} />
          </select>
          <div className="hidden space-y-3 sm:block">
            {groupByCategory(adminAssessments).map((g) => (
            <div key={g.id} role="group" aria-label={g.label} className="flex flex-wrap items-center gap-3">
            <span className="w-24 shrink-0 text-sm text-slate-500">{g.label}</span>
            {g.items.map((a) => (
              <button
                key={a.id}
                type="button"
                aria-pressed={selectedId === a.id}
                onClick={() => setSelectedId(a.id)}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
                  selectedId === a.id
                    ? 'bg-ink-700 text-white'
                    : 'border border-[color:var(--border-strong)] bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {a.name}
              </button>
            ))}
            </div>
            ))}
          </div>
        </section>
      )}

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="註冊人數" value={memberCount} suffix="人" />
        <Kpi label="已填答人數" value={stats?.completed ?? 0} suffix="人" tip="依每位用戶最新一筆作答計算，重複作答只計算最新一次，避免數據失真。" />
        <Kpi label="總作答次數" value={stats?.totalSubmissions ?? 0} suffix="次" />
        {profileMode ? (
          <Kpi label="最常見風格" value={topStyle ? topStyle.badge : '—'} tip="所有填答者最新一筆作答中，人數最多的風格組合。風格沒有高低之分。" />
        ) : (
          <Kpi label="平均達成率" value={stats?.avgPercent ?? 0} suffix="%" tip="所有填答者最新一筆作答的達成率平均值（總分 / 滿分）。" />
        )}
      </section>
      {stats?.excludedOldVersion > 0 && <p className="mt-2 text-xs text-slate-500">{oldVersionNote(stats.excludedOldVersion)}</p>}

      {!stats || stats.respondents === 0 ? (
        <div className="mt-6 rounded-2xl bg-white px-6 py-12 text-center text-slate-500 shadow-lg shadow-slate-200/60">
          {selectedId ? '此題庫尚無任何填答資料。待使用者完成評測後，這裡會即時顯示整體分析。' : '請選擇一個題庫以查看分析。'}
        </div>
      ) : (
        <>
          <div className="mt-6 grid gap-5 lg:grid-cols-2">
            <section className="rounded-2xl bg-white px-5 py-6 shadow-lg shadow-slate-200/60">
              <h3 className="mb-2 text-center text-base font-bold text-slate-700">
                整體 {dimCount} 大構面平均落點
              </h3>
              <div className="flex flex-col items-center">
                <RadarChart dimensions={stats.dimensionAverages} friendly={mobile} />
              </div>
            </section>

            <section className="rounded-2xl bg-white px-5 py-6 shadow-lg shadow-slate-200/60">
              <h3 className="mb-4 text-base font-bold text-slate-700">
                {profileMode ? '各構面平均傾向強度' : '各構面平均達成率'}
              </h3>
              <BarList
                items={stats.dimensionAverages.map((d) => ({
                  id: d.id,
                  label: d.subtitle,
                  sublabel: d.subtitle?.includes(d.name) ? null : d.name,
                  percent: d.percent,
                  color: d.color,
                }))}
              />
            </section>
          </div>

          <section className="mt-5 rounded-2xl bg-white px-5 py-6 shadow-lg shadow-slate-200/60">
            <h3 className="mb-4 text-base font-bold text-slate-700">{profileMode ? '風格人數分佈' : '落點等級人數分佈'}</h3>
            <LevelDistribution distribution={stats.levelDistribution} />
          </section>

          <CohortTrendSection groups={groups} submissions={submissions} config={activeConfig} />

          <section className="mt-5 rounded-2xl bg-white px-5 py-6 shadow-lg shadow-slate-200/60">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-700">填答者明細</h3>
              <button
                type="button"
                onClick={() => exportAdminCsv(rows, activeConfig, activeConfig?.NAME)}
                className="btn-secondary btn-sm"
              >
                <Download className="h-3.5 w-3.5" /> 匯出 CSV
              </button>
            </div>
            <div className="mb-3 relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜尋姓名或 Email…"
                className="input py-1.5 pl-8 text-sm"
              />
            </div>
            {mobile ? (
              /* 手機：每位填答者一張卡片（姓名、落點、分數、次數與最近作答），排序改用下拉選單，不必左右滑。 */
              <div>
                <label className="mb-2 flex items-center gap-2 text-sm text-slate-600">
                  排序
                  <select
                    aria-label="排序方式"
                    value={`${effectiveSortKey}:${sortDir}`}
                    onChange={(e) => { const [k, d] = e.target.value.split(':'); setSortKey(k); setSortDir(d); }}
                    className="input flex-1 py-1.5"
                  >
                    {columns.flatMap(({ key, label }) => [
                      <option key={`${key}:desc`} value={`${key}:desc`}>{label}（高→低）</option>,
                      <option key={`${key}:asc`} value={`${key}:asc`}>{label}（低→高）</option>,
                    ])}
                  </select>
                </label>
                {displayRows.length === 0 && <p className="py-6 text-center text-sm text-slate-400">查無符合的填答者，請調整搜尋或篩選條件</p>}
                <ul className="space-y-2">
                  {displayRows.map((r) => (
                    <li key={r.id} className="rounded-xl border border-slate-100 px-4 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800">{r.name}</p>
                          <p className="break-all text-xs text-slate-500">{r.email}</p>
                        </div>
                        <span className="shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold text-white" style={{ background: badgeBg(r.level.color) }}>
                          {badgeText(r.level.badge)}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm text-slate-600">
                        {!profileMode && <>總分 <strong>{r.total}</strong>（{r.percent}%）· </>}作答 {r.attempts} 次 · {formatDate(r.when)}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    {columns.map(({ key, label }) => (
                      <th key={key} className="py-2 pr-3 font-medium">
                        <button type="button" onClick={() => toggleSort(key)} className="inline-flex items-center gap-1 hover:text-slate-700">
                          {label} {sortIcon(key)}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {displayRows.length === 0 && (
                    <tr><td colSpan={columns.length} className="py-6 text-center text-slate-400">查無符合的填答者，請調整搜尋或篩選條件</td></tr>
                  )}
                  {displayRows.map((r) => (
                    <tr key={r.id} className="border-b border-slate-100 last:border-0">
                      <td className="py-2.5 pr-3 font-medium text-slate-700">{r.name}</td>
                      <td className="py-2.5 pr-3 text-slate-500">{r.email}</td>
                      {!profileMode && <td className="py-2.5 pr-3 font-semibold text-slate-700">{r.total}</td>}
                      {!profileMode && <td className="py-2.5 pr-3 text-slate-600">{r.percent}%</td>}
                      <td className="py-2.5 pr-3">
                        <span
                          className="inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold text-white"
                          style={{ background: badgeBg(r.level.color) }}
                        >
                          {badgeText(r.level.badge)}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">{r.attempts}</td>
                      <td className="py-2.5 text-slate-500">{formatDate(r.when)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
              </>
            )}
          </section>
        </>
      )}

      {/* 低頻的跨評量與營運統計：預設收起，需要時再展開（管理後台總覽走查：頁面約 6000 像素）。 */}
      <div className="mt-6 space-y-3">
        <Collapsible id="admin-dev-funnel" variant="plain" title="發展閉環漏斗" summary="訂目標 → 行動 → 達成的轉換">
          <DevelopmentFunnelPanel />
        </Collapsible>
        <Collapsible id="admin-learning-stats" variant="plain" title="延伸閱讀使用情形" summary="各構面文章被點閱的次數">
          <LearningResourceStatsPanel />
        </Collapsible>
      </div>
    </div>
  );
}
