import { INTERNAL_REPORT_NOTE, MIN_GROUP } from '../utils/privacyThreshold.js';
import { belowMinNote } from '../utils/clientThreshold.js';
import { learnerCountOf } from '../utils/learnerCount.js';
import { MIN_GROUP_SHOWN, MIN_OTHERS_SHOWN } from '../utils/report360.js';
import { coachingLine } from '../utils/groupSummary.js';
import { GROUPS } from './threesixty/groups.js';
import RadarChart from './RadarChart';
import ResultPanel from './ResultPanel';
import GroupNarrativeReport from './GroupNarrativeReport';
import { formatDate } from '../utils/format';
import { badgeBg, dimTextStyle } from '../utils/color';
import { dimLabel } from '../utils/dimensionLabel';
import { badgeText } from '../utils/levelBadge';
import { useState } from 'react';
import { RATER_LABELS } from '../constants/raterTypes';

// 手機上的「閱讀版」報告（手機 App 化 M6）。
// 手機螢幕上把整份 A4 報告縮到 390px 寬，字級只剩一半，要雙指放大才讀得到（M3 的縮放預覽）。
// 閱讀版改成單欄、正常字級，內容沿用畫面上本來就是響應式的元件（個人：ResultPanel；班級：GroupNarrativeReport），
// 不另寫一套計分或敘事。列印／存 PDF 仍然是原本的 A4 版面（見 PrintableReport／GroupPrintableReport）。
// 閱讀版沒有 A4 版獨有的「執行摘要」「發展計畫」頁；要看完整文件用工具列的「看 A4 原版」。

function Header({ kind, title, sub }) {
  return (
    <header className="mb-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{kind}</p>
      <h2 className="mt-0.5 text-xl font-extrabold text-slate-800">{title}</h2>
      {sub && <p className="mt-1 text-sm text-slate-500">{sub}</p>}
    </header>
  );
}

export function PersonalReadView({ result, benchmark, percentile, user, submittedAt, comments = [], previous = null, submissionId = null }) {
  return (
    <div className="px-4 pb-8 pt-5">
      <Header
        kind="個人評測報告"
        title={user?.name ?? '受測者'}
        sub={`${result.assessmentName ?? ''}${submittedAt ? ` · 評測日期 ${formatDate(submittedAt)}` : ''}`}
      />
      <ResultPanel
        result={result}
        readOnly
        previous={previous}
        submissionId={submissionId}
        percentile={percentile}
        benchmarkDims={benchmark?.dimensionAverages ?? null}
      />
      {comments.length > 0 && (
        <section className="mt-6" aria-label="指導教練回饋">
          <h3 className="mb-2 font-bold text-slate-700">指導教練回饋</h3>
          <div className="space-y-3">
            {comments.map((c) => (
              <div key={c.id} className="rounded-xl border border-brass-200 bg-brass-50 px-4 py-3 text-sm leading-relaxed text-slate-700">
                <p className="mb-1 flex justify-between text-xs font-semibold text-brass-600">
                  <span>{c.coachName ?? '教練'}</span>
                  {c.updatedAt && <span>{formatDate(c.updatedAt)}</span>}
                </p>
                <p className="whitespace-pre-wrap">{c.text}</p>
                {c.tips?.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-5">
                    {c.tips.map((t, i) => <li key={i}>{t}</li>)}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export function GroupReadView({ group, stats, rows, results, config, date, summary = null, prePostChapter = null, courseSummary = null, showRanking = true, belowMin = false, minRequired = MIN_GROUP, extra = null, clientBody, internal = false }) {
  const dims = stats?.dimensionAverages ?? [];
  const generic = clientBody === undefined && !belowMin; // 以構面為主的評量，客戶版只有專屬內容
  const sorted = [...dims].sort((a, b) => b.percent - a.percent);
  return (
    <div className="px-4 pb-8 pt-5">
      <Header
        kind="班級整體分析報告"
        title={group.name}
        sub={`${group.companyName ? `${group.companyName} · ` : ''}${config?.NAME ?? group.assessmentId} · ${date}`}
      />
      {internal && <p className="mb-3 inline-block rounded bg-brass-50 px-3 py-1 text-sm font-bold text-slate-800 ring-1 ring-brass-200">{INTERNAL_REPORT_NOTE}</p>}

      <dl className="grid grid-cols-2 gap-2" aria-label="班級關鍵數字">
        {[
          ['已填答', `${stats.completed ?? stats.respondents}／${learnerCountOf(group) || rows.length} 人`],
          // 完成人數不足門檻（與 A4 版同一個 belowMin）：只給參與人數，不給任何平均或強弱構面。
          ...(!generic ? [] : [
            ['平均總分', stats.respondents > 0 ? String(stats.avgTotal) : '—'],
            ['平均達成率', stats.respondents > 0 ? `${stats.avgPercent}%` : '—'],
            ['最強／待強化', sorted.length ? `${dimLabel(sorted[0])}／${dimLabel(sorted[sorted.length - 1])}` : '—'],
          ]),
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-100">
            <dt className="text-xs text-slate-400">{label}</dt>
            <dd className="mt-0.5 text-lg font-extrabold text-slate-800">{value}</dd>
          </div>
        ))}
      </dl>

      {belowMin && <p role="note" className="mt-4 rounded-xl bg-white px-4 py-3 text-sm text-slate-600 ring-1 ring-slate-100">{belowMinNote(minRequired)}</p>}
      {clientBody ?? extra}

      {generic && stats.respondents > 0 && (
        <>
          <section className="mt-6" aria-label="班級整體能力雷達">
            <h3 className="mb-2 text-center font-bold text-slate-700">班級整體能力雷達</h3>
            <div className="flex flex-col items-center"><RadarChart dimensions={dims} friendly /></div>
          </section>

          <section className="mt-6 space-y-3" aria-label="各構面平均">
            <h3 className="font-bold text-slate-700">各構面平均</h3>
            {sorted.map((d) => (
              <div key={d.id}>
                <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-semibold dim-text" style={dimTextStyle(d.color)}>{dimLabel(d)}</span>
                  <span className="shrink-0 font-semibold text-slate-600">{d.percent}%</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full" style={{ width: `${d.percent}%`, background: d.color }} />
                </div>
              </div>
            ))}
          </section>
        </>
      )}

      {generic && summary && stats.respondents > 0 && (
        <section className="mt-6 space-y-3" aria-label="管理者摘要">
          <h3 className="font-bold text-slate-700">給管理者的一頁摘要</h3>
          <p className="text-sm text-slate-600">參與率 {summary.participation}%（{summary.respondents}／{summary.memberCount} 人）{summary.change ? `；課前課後平均變化 ${summary.change.meanDelta > 0 ? '+' : ''}${summary.change.meanDelta} 分（${summary.change.n} 人配對）` : ''}</p>
          <ListCard title="三個優勢構面" tone="border-emerald-200 bg-emerald-50 read-card-ok" items={summary.strengths.map((d) => ({ id: d.id, name: dimLabel(d), v: `${d.percent}%` }))} valueKey="v" empty="資料不足" />
          <ListCard title="三個優先發展構面" tone="border-brass-200 bg-brass-50 read-card-dev" items={summary.priorities.map((d) => ({ id: d.id, name: dimLabel(d), v: `${d.percent}%` }))} valueKey="v" empty="資料不足" />
          {summary.coaching && <p className="text-sm text-slate-600"><strong>教練會談：</strong>{coachingLine(summary.coaching)}</p>}
          {summary.goals && <p className="text-sm text-slate-600"><strong>行動成果：</strong>{summary.goals.members} 位成員中，{summary.goals.withGoal} 位已設定發展目標，近 {summary.goals.recentDays} 天有 {summary.goals.recentCheckin} 位回報進度。</p>}
          {summary.nextSteps.length > 0 && (
            <div className="rounded-xl border border-slate-100 bg-white px-4 py-3 text-sm leading-relaxed text-slate-600">
              <p className="mb-1 font-bold text-slate-800">建議的下一步</p>
              {summary.nextSteps.map((x) => <p key={x.dim} className="mt-1"><strong>{x.dim}：</strong>{x.action}</p>)}
            </div>
          )}
        </section>
      )}

      {generic && prePostChapter && (
        <section className="mt-6" aria-label="課前課後比較">
          <h3 className="mb-1 font-bold text-slate-700">課前課後比較</h3>
          <p className="mb-2 text-xs text-slate-500">只比較兩次都有作答的 {prePostChapter.n} 人（描述性比較）。平均 {prePostChapter.preTotal} → {prePostChapter.postTotal}（{prePostChapter.delta > 0 ? '+' : ''}{prePostChapter.delta} 分）{prePostChapter.improved != null && `；進步 ${prePostChapter.improved}、持平 ${prePostChapter.same}、退步 ${prePostChapter.declined} 人`}。</p>
          <ul className="space-y-1.5 text-sm">
            {prePostChapter.dimensions.map((d) => (
              <li key={d.id} className="flex items-baseline justify-between gap-3">
                <span className="font-semibold text-slate-700">{dimLabel(d)}</span>
                <span className="shrink-0 text-slate-600">{d.pre.toFixed(1)} → {d.post.toFixed(1)}（{d.delta > 0 ? '+' : ''}{d.delta}）</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {generic && results.length >= 2 && (
        <section className="mt-6">
          <GroupNarrativeReport results={results} assessmentId={group.assessmentId} focusDimensionIds={group.focusDimensionIds ?? []} />
        </section>
      )}

      {!belowMin && courseSummary && (
        <section className="mt-6" aria-label="課後問卷">
          <h3 className="mb-1 font-bold text-slate-700">課後學習成效問卷</h3>
          <p className="text-sm text-slate-600">已完成 {courseSummary.completed}／{courseSummary.expected} 人（{courseSummary.completionRate}%）；推薦指數 NPS {courseSummary.nps?.score ?? '—'}。</p>
          <ul className="mt-2 space-y-1.5 text-sm">
            {(courseSummary.dimensions ?? []).map((d) => (
              <li key={d.id} className="flex items-baseline justify-between gap-3"><span className="font-semibold text-slate-700">{d.name}</span><span className="shrink-0 text-slate-600">{d.before} → {d.now}（{d.gain > 0 ? '+' : ''}{d.gain}）</span></li>
            ))}
          </ul>
        </section>
      )}

      {showRanking && rows.length > 0 && (
        <section className="mt-6" aria-label="成員排名">
          <h3 className="mb-2 font-bold text-slate-700">成員排名</h3>
          <ol className="space-y-2">
            {rows.map((r, i) => (
              <li key={r.userId} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 px-4 py-3">
                <span className="min-w-0">
                  <span className="mr-2 text-sm text-slate-400">{i + 1}</span>
                  <span className="font-semibold text-slate-800">{r.name}</span>
                  <span className="ml-2 text-sm text-slate-500">{r.total} 分</span>
                </span>
                <span className="shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold text-white" style={{ background: badgeBg(r.level.color) }}>
                  {badgeText(r.level.badge)}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {internal && <p className="mt-6 text-center text-xs font-bold text-slate-700">{INTERNAL_REPORT_NOTE}</p>}
    </div>
  );
}

const f1 = (n) => (typeof n === 'number' ? n.toFixed(1) : '—');
const signed = (n) => (n > 0 ? `+${n.toFixed(1)}` : n.toFixed(1));
const KIND_LABEL = { blind: '自評高於他評', hidden: '他評高於自評' };

function ListCard({ title, tone, items, valueKey, empty }) {
  return (
    <section className={`rounded-xl border px-4 py-3 ${tone}`}>
      <h4 className="mb-2 text-sm font-bold text-slate-800">{title}</h4>
      {items.length === 0 ? <p className="text-xs text-slate-500">{empty}</p> : (
        <ul className="space-y-1.5 text-sm">
          {items.map((d) => (
            <li key={d.id} className="flex items-baseline justify-between gap-3">
              <span className="font-semibold text-slate-700">{d.name}</span>
              <span className="shrink-0 text-slate-600">
                {valueKey === 'gap' ? `自 ${f1(d.self)}／他 ${f1(d.others)}（${signed(d.gap)}）` : f1(d[valueKey])}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// 360° 閱讀版：整體評價、自評 vs 他評、各構面、發展建議、討論題。圖表細節（各群組橫條、子能力排名）請看 A4 原版。
export function ThreeSixtyReadView({ report: r, name, date }) {
  const basisKey = r.basis === 'others' ? 'others' : 'self';
  const dims = r.dimensions ?? [];
  const pct = (v) => (typeof v === 'number' ? Math.round((v / 5) * 100) : 0);
  const radarSelf = dims.map((d) => ({ id: d.id, name: d.name, subtitle: d.subtitle, color: d.color, percent: pct(d.self ?? d.others) }));
  const extraSeries = r.shownTypes.map((t) => ({ id: t, label: RATER_LABELS[t], color: GROUPS[t].color, values: dims.filter((d) => typeof d[t] === 'number').map((d) => ({ id: d.id, percent: pct(d[t]) })) }));
  const groupTypes = r.shownTypes;
  const counts = ['manager', 'peer', 'subordinate'].filter((t) => r.counts[t]).map((t) => `${RATER_LABELS[t]} ${r.counts[t]} 位`);
  return (
    <div className="px-4 pb-8 pt-5">
      <Header kind="360° 完整回饋報告" title={name} sub={`${r.assessmentName} · ${date}`} />
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-100">
          <p className="text-xs text-slate-400">自評</p>
          <p className="text-lg font-extrabold text-slate-800">{r.self ? r.self.total : '—'}</p>
          <p className="text-xs text-slate-500">{r.self ? badgeText(r.self.level?.badge ?? '') : '尚無自評'}</p>
        </div>
        {['manager', 'peer', 'subordinate'].filter((t) => r.groupSummaries?.[t]).map((t) => (
          <div key={t} className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-100">
            <p className="text-xs text-slate-400">{RATER_LABELS[t]}（{r.groupSummaries[t].count} 位）</p>
            <p className="text-lg font-extrabold text-slate-800">{r.groupSummaries[t].total}</p>
            <p className="text-xs text-slate-500">{badgeText(r.groupSummaries[t].level?.badge ?? '')}</p>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-500">評分者：{r.hasSelf ? '自評 1 份' : '無自評'}{counts.map((c) => `、${c}`).join('')}</p>
      {r.othersSuppressed && <p className="mt-1 text-xs text-slate-500">他評共 {r.counts.manager + r.counts.peer + r.counts.subordinate} 位，少於 {MIN_OTHERS_SHOWN} 位，為保護評分者匿名，暫不顯示他評結果；補齊後會自動出現。</p>}
      {!r.othersSuppressed && r.hiddenTypes?.length > 0 && <p className="mt-1 text-xs text-slate-500">{r.hiddenTypes.map((t) => RATER_LABELS[t]).join('、')}不單獨呈現（每類至少 {MIN_GROUP_SHOWN} 位，且不能讓剩下的合計少於 {MIN_GROUP_SHOWN} 位），只併入「他評合計」。</p>}

      {r.summaryText && <p className="mt-5 text-sm leading-relaxed text-slate-700">{r.summaryText}</p>}

      <div className="mt-4 space-y-3">
        <ListCard title={r.basis === 'others' ? '他人眼中的三大強項' : '三大強項（自評）'} tone="border-emerald-200 bg-emerald-50 read-card-ok" items={r.strengths} valueKey={basisKey} empty="資料不足" />
        <ListCard title="優先發展的三個構面" tone="border-brass-200 bg-brass-50 read-card-dev" items={r.develop} valueKey={basisKey} empty="資料不足" />
        {r.hasSelf && r.hasOthers && (
          <>
            <ListCard title="可能的盲點（自評高於他評）" tone="border-red-200 bg-red-50 read-card-blind" items={r.blind} valueKey="gap" empty="沒有明顯高估的構面" />
            <ListCard title="被低估的優勢（他評高於自評）" tone="border-sky-200 bg-sky-50 read-card-hidden" items={r.hidden} valueKey="gap" empty="沒有明顯低估的構面" />
          </>
        )}
      </div>

      <section className="mt-6" aria-label="各構面雷達">
        <h3 className="mb-2 text-center font-bold text-slate-700">各構面：自評與各類評分者</h3>
        <div className="flex flex-col items-center"><RadarChart dimensions={radarSelf} extraSeries={extraSeries} friendly /></div>
        {extraSeries.length > 0 && (
          <p className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
            <span>■ 自評（色塊）</span>
            {extraSeries.map((x) => <span key={x.id} style={{ color: x.color }} className="font-bold">━ {x.label}</span>)}
          </p>
        )}
      </section>

      <section className="mt-6 space-y-3" aria-label="構面詳述">
        <h3 className="font-bold text-slate-700">各構面詳述</h3>
        {dims.map((d) => (
          <article key={d.id} className="rounded-xl border border-slate-100 bg-white px-4 py-3">
            <div className="flex items-baseline justify-between gap-3">
              <h4 className="font-bold text-slate-800"><span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: d.color }} />{d.name}</h4>
              {groupTypes.length === 0 && <span className="shrink-0 text-sm text-slate-600">自 {f1(d.self)}／他 {f1(d.others)}</span>}
            </div>
            {/* 主管／同儕／部屬分開呈現（與 A4 版一致）；沒有該類評分者的不列。 */}
            {groupTypes.length > 0 && (
              <dl className="mt-2 grid gap-1.5 text-center" style={{ gridTemplateColumns: `repeat(${groupTypes.length + 1}, minmax(0, 1fr))` }}>
                {[['self', '自評', d.self], ...groupTypes.map((t) => [t, RATER_LABELS[t], d[t]])].map(([t, label, v]) => (
                  <div key={t} className="rounded-lg bg-slate-50 px-1 py-1.5" style={{ borderTop: `3px solid ${GROUPS[t].color}` }}>
                    <dt className="text-xs text-slate-500">{label}</dt>
                    <dd className="text-base font-extrabold text-slate-800">{f1(v)}</dd>
                  </div>
                ))}
              </dl>
            )}
            {d.gap != null && KIND_LABEL[d.kind] && <p className="mt-1 text-xs font-semibold text-slate-500">{KIND_LABEL[d.kind]} {signed(d.gap)}</p>}
            {r.dimTexts?.[d.id] && <p className="mt-2 text-sm font-semibold leading-relaxed text-slate-800">{r.dimTexts[d.id]}</p>}
            {r.narratives?.[d.id] && <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{r.narratives[d.id]}</p>}
          </article>
        ))}
      </section>

      {/* 他人的具體回饋（Sprint 46）：伺服器已套匿名門檻；與 A4 版同一份資料。 */}
      {r.openComments?.length > 0 && (
        <section className="mt-6 space-y-3" aria-label="他人的具體回饋">
          <h3 className="font-bold text-slate-700">他人的具體回饋</h3>
          {[['keep', '做得好、希望繼續的'], ['change', '希望開始或調整的']].map(([field, title]) => {
            const items = r.openComments.filter((c) => c.field === field);
            if (items.length === 0) return null;
            return (
              <article key={field} className="rounded-xl border border-slate-100 bg-white px-4 py-3">
                <h4 className="text-sm font-bold text-slate-700">{title}</h4>
                <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">
                  {items.map((c, i) => <li key={`${c.text}-${i}`}>{c.text}<span className="ml-1.5 text-xs text-slate-400">（{c.type ? RATER_LABELS[c.type] : '他評'}）</span></li>)}
                </ul>
              </article>
            );
          })}
        </section>
      )}

      {r.plan?.length > 0 && (
        <section className="mt-6 space-y-3" aria-label="發展建議">
          <h3 className="font-bold text-slate-700">發展建議</h3>
          {r.plan.map((p) => (
            <article key={p.id} className="rounded-xl border border-slate-100 bg-white px-4 py-3">
              <p className="text-xs font-semibold text-brass-600">{p.horizon}</p>
              <h4 className="mb-1 font-bold text-slate-800">{p.title}</h4>
              <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-600">{p.actions.map((a) => <li key={a}>{a}</li>)}</ul>
            </article>
          ))}
        </section>
      )}
      <p className="mt-6 text-xs leading-relaxed text-slate-400">
        360° 回饋反映「他人觀察到的行為頻率與感受」，不是能力的絕對評定；評分者以類別呈現，不列姓名。各群組橫條與子能力排名請看「A4 原版」。
      </p>
    </div>
  );
}

function BatchMember({ m, benchmark }) {
  const [open, setOpen] = useState(false);
  const res = m.submission.result;
  return (
    <li className="rounded-xl border border-slate-100 bg-white">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left">
        <span className="min-w-0">
          <span className="font-semibold text-slate-800">{m.name}</span>
          <span className="ml-2 text-sm text-slate-500">{res.total} 分</span>
        </span>
        <span className="shrink-0 text-xs font-semibold text-ink-700">{open ? '收合' : '展開'}</span>
      </button>
      {open && (
        <div className="border-t border-slate-100">
          <PersonalReadView result={res} benchmark={benchmark} user={{ name: m.name, email: m.email }} submittedAt={m.submission.createdAt} comments={m.submission.comments} submissionId={m.submission.id} />
        </div>
      )}
    </li>
  );
}

// 批次報告閱讀版：成員清單，點開才載入該員個人閱讀版（避免一次渲染整班）。
export function BatchReadView({ members, benchmark }) {
  return (
    <div className="px-4 pb-8 pt-5">
      <Header kind="整班個人報告（批次）" title={`共 ${members.length} 份`} sub="點選成員展開個人報告；要整批列印請用上方按鈕（印出的是 A4 版）。" />
      <ol className="space-y-2">
        {members.map((m) => <BatchMember key={m.submission.id} m={m} benchmark={benchmark} />)}
      </ol>
    </div>
  );
}
