import { previousOf } from '../utils/focusReport.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { benchmarkIfEnough } from '../utils/privacyThreshold.js';
import { FileText, Copy, Presentation, Archive } from 'lucide-react';
import { api } from '../api/client';
import { displayNameOf, getAssessment } from '../data/assessments/index.js';
import PhaseBadge from '../components/PhaseBadge';
import { formatDay } from '../utils/format';
import { pickDefaultGroup } from '../utils/groups';
import { aggregateStats, latestPerUser } from '../utils/analytics';
import { selfSubmissions, othersSummary, othersCounts } from '../utils/groupRows';
import PrintableReport from '../components/PrintableReport';
import CompassGroupReport from './CompassGroupReport.jsx';
import BatchPrintableReport from '../components/BatchPrintableReport';
import GroupPrintableReport from '../components/GroupPrintableReport';
import GroupListPanel from './GroupListPanel';
import { closeGroupFlow } from './closeGroupFlow';
import GroupOverviewSection from './GroupOverviewSection';
import ExtraAssessmentView from './ExtraAssessmentView';
import ClassroomMode from './ClassroomMode';
import CoachingSessionsSection from './CoachingSessionsSection';
import GroupSettingsSection from './GroupSettingsSection';
import { LearningContext, learningFromGroup } from '../learning/learningContext';
import MemberDrawer from './MemberDrawer';
import CohortCompare from './CohortCompare';
import { useToast } from '../components/useToast';
import { useConfirm } from '../components/useConfirm';
import { useUnsavedGuard } from '../hooks/useUnsavedGuard';
import { isComparable } from '../utils/comparable.js';

// 教練後台「班級管理」主頁。這支元件原本超過 900 行，把「班別列表 + 建立班別」
// （GroupListPanel）、「總覽」分頁內容（GroupOverviewSection）、「成員與設定」
// 分頁內容（GroupSettingsSection）拆成獨立元件後（Sprint 5.6），這裡只剩下：
// 選中哪個班、班級明細資料的抓取／刷新、跨分頁共用的衍生資料（memberRows／
// groupStats／groupBenchmark），以及各個 modal（成員抽屜、PDF 報告、梯次比較）
// 的開關狀態。各分頁自己的表單輸入狀態已下放到對應的子元件裡，用
// key={groupDetail.group.id} 讓切換班別時自動重置，行為與拆分前一致。

const SECTIONS = [
  { id: 'overview', label: '總覽' },
  { id: 'sessions', label: '會談' },
  { id: 'settings', label: '成員與設定' },
];
// 領導力羅盤的班級多一個「組織診斷」分頁（依 REPORT 旗標判斷，其他評量不受影響）。
const DIAGNOSIS_SECTION = { id: 'diagnosis', label: '組織診斷' };

// 選中班別的標題列（Sprint 11）：以前右側直接是「總覽／成員與設定」分頁，看不出現在看的是哪個班。
function GroupHeader({ group, memberCount, onClose }) {
  const assessmentName = displayNameOf(group.assessmentId);
  const range = group.startDate
    ? `${formatDay(group.startDate)} – ${group.endDate ? formatDay(group.endDate) : '未設定截止日'}`
    : '尚未設定施測日期';
  return (
    <div className="mb-4 border-b border-slate-100 pb-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-xl font-bold text-slate-900">{group.name}</h3>
        <PhaseBadge phase={group.phase} />
        {group.templateId && <span className="chip bg-ink-700 text-white" title="這個班使用專案範本，評量已鎖定">專案範本・評量已鎖定</span>}
        {/* 結案入口放在班級自己的標題列：手機與平板的班級列表是下拉選單、看不到卡片上的入口（Sprint C 驗收）。 */}
        <button type="button" onClick={onClose} className="btn-secondary btn-sm ml-auto whitespace-nowrap" title="結案並封存：資料全部保留，班級變唯讀，不能再產報告或寄信" aria-label={`結案並封存 ${group.name}`}>
          <Archive className="h-3.5 w-3.5" aria-hidden="true" /> 結案並封存
        </button>
      </div>
      <p className="mt-1 text-sm text-slate-500">
        {group.companyName && <>{group.companyName} · </>}{assessmentName} · {memberCount} 人 · {range}
      </p>
    </div>
  );
}

// initialGroupId：工作台（Sprint 29）點「進入班級」時，父層用 key 重新掛載並指定要選的班。
export default function GroupWorkspace({ users, currentUserId, initialGroupId = null, initialOpenReport = false, page = null, onGoPage = null }) {
  const [groups, setGroups] = useState([]);
  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const [groupDetail, setGroupDetail] = useState(null);
  const [extraPick, setExtraPick] = useState(null); // { groupId, id }
  // 從教練後台進來時，看哪一塊由網址（page）決定；單獨使用時（測試）自己記。總覽裡的「組織診斷」仍是頁內分頁。
  const [innerSection, setSection] = useState('overview');
  const section = !page ? innerSection : (page.section === 'overview' ? (innerSection === 'diagnosis' ? 'diagnosis' : 'overview') : page.section);
  const showSection = (id) => {
    setSection(id);
    if (page && !(page.section === 'overview' && (id === 'overview' || id === 'diagnosis'))) onGoPage?.(id === 'sessions' ? 'sessions' : '');
  };
  const [error, setError] = useState('');
  const [commentPatch, setCommentPatch] = useState({});
  const [drawerIndex, setDrawerIndex] = useState(null);
  const [showGroupReport, setShowGroupReport] = useState(false);
  const [pdfMemberIndex, setPdfMemberIndex] = useState(null);
  const [showBatchReport, setShowBatchReport] = useState(false);
  const [showClassroom, setShowClassroom] = useState(false);
  // 從成員抽屜按「安排一對一會談」：切到「會談」分頁並帶入這位學員。
  const [sessionPrefill, setSessionPrefill] = useState(null);
  const [showCohortCompare, setShowCohortCompare] = useState(false);
  const showToast = useToast();
  const confirm = useConfirm();
  // 表單類的區塊有改動還沒儲存時，切分頁、切班級、關頁面前都先確認（B2）。
  const guard = useUnsavedGuard(confirm);
  const detailRef = useRef(null);
  const goSection = async (id) => {
    if (id === section) return;
    if (!(await guard.confirmLeave())) return;
    setSection(id);
  };

  const loadGroup = async (id) => {
    setSelectedGroupId(id);
    setSection('overview');
    setError('');
    setCommentPatch({});
    try {
      const { group, submissions: subs, members, invites, memberInvites, mailConfigured, sharedGoals, goalSummary, coachingSummary, warnings } = await api.getGroup(id);
      setGroupDetail({ group, warnings: warnings ?? [], submissions: subs, members: members ?? [], invites: invites ?? [], memberInvites: memberInvites ?? [], mailConfigured: Boolean(mailConfigured), sharedGoals: sharedGoals ?? [], goalSummary: goalSummary ?? null, coachingSummary: coachingSummary ?? null });
    } catch (e) {
      setError(e.message || '載入失敗');
    }
  };

  // 進頁面自動選一個班（Sprint 11）：以前右側是一大片空白，要自己點才有內容。優先選
  // 「進行中」的班（多個時選最近更新的），沒有就選最新建立的。
  useEffect(() => {
    let active = true;
    // 同時取工作台：預設開「待辦最多」的班（工作台失敗就退回原本的規則，不影響進頁面）。
    const workbench = Promise.resolve().then(() => api.coachWorkbench()).then((d) => d?.groups ?? []).catch(() => []);
    Promise.all([api.coachGroups(), workbench])
      .then(([list, wb]) => {
        if (!active) return;
        setGroups(list);
        const pick = list.find((g) => g.id === initialGroupId) ?? pickDefaultGroup(list, wb);
        if (pick) {
          loadGroup(pick.id).then(() => {
            if (!initialOpenReport || pick.id !== initialGroupId) return;
            if (getAssessment(pick.assessmentId)?.REPORT === 'compass') showToast('請在「總覽」按「列印報告」產出班級組織診斷，產出後再回來結案');
            else setShowGroupReport(true);
          });
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [initialGroupId, initialOpenReport, showToast]); // showToast 是穩定的（useCallback）；initialOpenReport 每次掛載固定

  // 使用者「自己點」班別時，窄螢幕（詳情排在清單下方）要自動捲到詳情，否則看起來沒反應。
  const handleSelectGroup = async (id) => {
    if (id !== selectedGroupId && !(await guard.confirmLeave())) return;
    await loadGroup(id);
    if (typeof window === 'undefined' || !window.matchMedia?.('(max-width: 1023px)').matches) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }));
  };

  // 結案前的檢查清單按「先產報告」：切到這個班的總覽，開班級報告（羅盤班沒有這個彈窗，
  // 組織診斷就在總覽裡，只提示在哪裡按）。切班被「未儲存的變更」擋下來時不動作。
  const handleOpenReport = async (id) => {
    if (id !== selectedGroupId && !(await guard.confirmLeave())) return;
    await loadGroup(id);
    showSection('overview');
    const target = groups.find((g) => g.id === id);
    if (getAssessment(target?.assessmentId)?.REPORT === 'compass') {
      showToast('請在「總覽」按「列印報告」產出班級組織診斷，產出後再回來結案');
      return;
    }
    setShowGroupReport(true);
  };

  // 結案並封存（班級標題列的按鈕）：和班別列表、工作台同一個流程與確認視窗（closeGroupFlow.js）。
  const handleCloseGroup = (id) => closeGroupFlow(id, {
    confirm, showToast,
    onError: setError,
    onOpenReport: handleOpenReport,
    onClosed: (gid) => { setGroups((prev) => prev.filter((g) => g.id !== gid)); handleGroupDeleted(gid); },
  });

  const handleGroupUpdated = (updated) => {
    setGroups((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
    // PUT 回來的班級沒有 stageProgress／learnerIds（只有 GET /groups/:id 才有）：階段沒變就沿用先前算好的，避免總覽的時間軸閃一下消失
    setGroupDetail((prev) => {
      if (!prev) return prev;
      const same = JSON.stringify(prev.group.stages ?? []) === JSON.stringify(updated.stages ?? []);
      return { ...prev, group: { ...updated, stageProgress: updated.stageProgress ?? (same ? prev.group.stageProgress : undefined), learnerIds: updated.learnerIds ?? prev.group.learnerIds } };
    });
  };

  const handleGroupDeleted = (id) => {
    if (selectedGroupId === id) { setSelectedGroupId(null); setGroupDetail(null); }
  };

  // 舊資料（groupId 為 null 的作答）是靠「目前成員名單」反查歸屬的，改成員名單
  // 後如果不重新抓一次 submissions，剛加入、之前就已作答過的人不會馬上出現在
  // 總覽的分析裡——要等下次重新選這個班別才會刷新，很容易被誤會成「沒抓到資料」。
  const refreshSubmissions = async () => {
    if (!selectedGroupId) return;
    try {
      const { submissions: subs, members, invites, memberInvites, mailConfigured, sharedGoals, goalSummary, coachingSummary, warnings } = await api.getGroup(selectedGroupId);
      setGroupDetail((prev) => (prev ? { ...prev, warnings: warnings ?? [], submissions: subs, members: members ?? prev.members, invites: invites ?? [], memberInvites: memberInvites ?? [], mailConfigured: Boolean(mailConfigured), sharedGoals: sharedGoals ?? [], goalSummary: goalSummary ?? null, coachingSummary: coachingSummary ?? null } : prev));
      setCommentPatch({});
    } catch {
      // 靜默失敗即可：使用者仍看得到已儲存的名單，只是分析要等下次重新整理。
    }
  };

  // 把新存的評語就地套用到目前的 submissions，畫面不必重新整個抓一次班級資料。
  const patchedSubmissions = useMemo(() => {
    if (!groupDetail) return [];
    if (Object.keys(commentPatch).length === 0) return groupDetail.submissions;
    return groupDetail.submissions.map((s) => (commentPatch[s.id] ? { ...s, comments: commentPatch[s.id] } : s));
  }, [groupDetail, commentPatch]);

  const handleCommentSaved = (subId, comment) => {
    setCommentPatch((prev) => {
      const base = patchedSubmissions.find((s) => s.id === subId)?.comments ?? [];
      const others = base.filter((c) => c.coachId !== comment.coachId);
      return { ...prev, [subId]: [comment, ...others] };
    });
    showToast('已儲存評語');
  };

  const config = groupDetail ? getAssessment(groupDetail.group.assessmentId) : null;

  // 成員成績只用「自評」：360° 的他評（含批次匯入）userId 是評分者，若算進來，評分者會被當成拿到成績的成員。
  const selfSubs = useMemo(() => selfSubmissions(patchedSubmissions), [patchedSubmissions]);
  const show360 = !!config?.SUPPORTS_360 && !config?.STRICT_RATER_PRIVACY;

  const memberRows = useMemo(() => {
    if (!groupDetail || !config) return [];
    const latest = latestPerUser(selfSubs);
    // 這個班的全部作答（不只最新一筆）依人分組，讓抽屜能顯示個人歷程趨勢，
    // 而不是只看得到單次成績——教練端本來看不到學員的成長軌跡。
    const historyByUser = new Map();
    for (const s of selfSubs) {
      const list = historyByUser.get(s.userId) ?? [];
      list.push(s);
      historyByUser.set(s.userId, list);
    }
    for (const list of historyByUser.values()) {
      list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)); // 新到舊
    }
    return latest
      .map((s) => {
        const u = users.find((x) => x.id === s.userId);
        return {
          submission: s,
          userId: s.userId,
          name: u?.name ?? s.userName ?? '（已移除）',
          email: u?.email ?? '—',
          total: s.result.total,
          percent: s.result.percent,
          level: s.result.level,
          history: historyByUser.get(s.userId) ?? [s],
          hasMyComment: (s.comments ?? []).some((c) => c.coachId === currentUserId),
          // 360° 題庫：這位成員（受評者）收到的他評摘要，供總覽對照自評。
          others: show360 ? othersSummary(patchedSubmissions, s.userId) : null,
          // 只有人數（給「360° 他評收齊狀況」面板；不含分數）。
          othersCounts: show360 ? othersCounts(patchedSubmissions, s.userId) : null,
        };
      })
      .sort((a, b) => b.total - a.total);
  }, [groupDetail, config, patchedSubmissions, selfSubs, show360, users, currentUserId]);

  const groupStats = useMemo(() => {
    if (!groupDetail || !config) return null;
    return aggregateStats(selfSubs, config);
  }, [groupDetail, config, selfSubs]);

  const groupBenchmark = useMemo(() => {
    if (!groupStats) return null;
    return { ...groupStats, totals: memberRows.filter((r) => isComparable(r.submission, groupStats)).map((r) => r.total), count: groupStats.respondents };
  }, [groupStats, memberRows]);
  // 放進個人報告（單份與批次）的全班常模：完成不足 3 人就不放（百分位與班級平均會洩漏同班同學的分數）。
  const reportBenchmark = benchmarkIfEnough(groupBenchmark);

  const strongestWeakest = useMemo(() => {
    if (!groupStats?.dimensionAverages?.length) return null;
    const sorted = [...groupStats.dimensionAverages].sort((a, b) => b.percent - a.percent);
    return { strongest: sorted[0], weakest: sorted[sorted.length - 1] };
  }, [groupStats]);

  const commentedCount = memberRows.filter((r) => r.hasMyComment).length;
  const learning = useMemo(() => learningFromGroup(groupDetail?.group), [groupDetail?.group]);
  const pdfMember = pdfMemberIndex != null ? memberRows[pdfMemberIndex] : null;

  // 一班多份問卷：總覽一次看一份。記住是哪個班選的，換班就回到主要評量。
  const extras = (groupDetail?.group.extraAssessmentIds ?? []).filter((id) => id !== groupDetail.group.assessmentId && getAssessment(id) && !getAssessment(id).CLASS_ONLY);
  const extraId = extraPick?.groupId === groupDetail?.group.id && extras.includes(extraPick?.id) ? extraPick.id : null;

  const compass = getAssessment(groupDetail?.group.assessmentId)?.REPORT === 'compass';
  const allSections = compass ? [SECTIONS[0], DIAGNOSIS_SECTION, ...SECTIONS.slice(1)] : SECTIONS;
  // 有子頁面時，頁內只留「總覽／組織診斷」這一組（其他走左側選單）。
  const sectionTabs = !page ? allSections : (page.section === 'overview' && compass ? [SECTIONS[0], DIAGNOSIS_SECTION] : []);

  return (
    <LearningContext.Provider value={learning}>
    <div className="grid gap-5 lg:grid-cols-[16rem_minmax(0,1fr)]">
      {/* 班別列表用固定窄欄（Sprint 8）：以前左右 2:3 分，列表大半空白，右側成員比較表
          卻窄到要橫向捲動才看得到「查看」按鈕。 */}
      {/* Left: group list */}
      {/* min-w-0：grid item 預設 min-width:auto，手機版沒有 lg:grid-cols-5 時仍會被
          底下熱力圖表格等內容的最小內容寬度撐開，導致整個頁面被推出可視範圍橫向
          捲動，而不是表格自己的 overflow-x-auto 生效（F-04）。 */}
      <GroupListPanel
        groups={groups}
        setGroups={setGroups}
        selectedGroupId={selectedGroupId}
        onSelectGroup={handleSelectGroup}
        onGroupDeleted={handleGroupDeleted}
        onOpenReport={handleOpenReport}
        showToast={showToast}
        confirm={confirm}
        onCompareCohorts={() => setShowCohortCompare(true)}
      />

      {/* Right: group detail */}
      <div ref={detailRef} className="min-w-0 scroll-mt-20">
        {error && (
          <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">
            {error}
          </p>
        )}
        {!groupDetail ? (
          <div className="flex items-center justify-center py-20 text-slate-400">
            選擇左側班別以查看詳情
          </div>
        ) : (
          <div>
            <GroupHeader group={groupDetail.group} memberCount={groupDetail.members.length} onClose={() => handleCloseGroup(groupDetail.group.id)} />
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              {/* 分頁標籤不換行（手機上「成員與設定」以前被切成三行）；放不下時整列可左右滑動。 */}
              {sectionTabs.length > 0 && <div className="flex max-w-full gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 text-sm font-semibold">
                {sectionTabs.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-current={section === s.id ? 'page' : undefined}
                    onClick={() => goSection(s.id)}
                    className={`shrink-0 whitespace-nowrap rounded-md px-4 py-1.5 transition-colors ${
                      section === s.id ? 'bg-white text-ink-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>}
              {section === 'overview' && !extraId && groupStats && groupStats.respondents > 0 && getAssessment(groupDetail.group.assessmentId)?.REPORT !== 'compass' && (
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button type="button" onClick={() => setShowClassroom(true)} className="btn-secondary btn-sm">
                    <Presentation className="h-3.5 w-3.5" /> <span aria-hidden="true" className="sm:hidden">課堂</span><span className="sr-only sm:not-sr-only">課堂模式</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBatchReport(true)}
                    className="btn-secondary btn-sm"
                  >
                    <Copy className="h-3.5 w-3.5" /> <span aria-hidden="true" className="sm:hidden">批次</span><span className="sr-only sm:not-sr-only">批次匯出個人報告</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowGroupReport(true)}
                    className="btn-primary btn-sm"
                  >
                    <FileText className="h-3.5 w-3.5" /> <span aria-hidden="true" className="sm:hidden">班級報告</span><span className="sr-only sm:not-sr-only">產出班級專業分析報告</span>
                  </button>
                </div>
              )}
            </div>

            {section === 'overview' && extras.length > 0 && (
              <div role="group" aria-label="看哪一份問卷" className="mb-4 flex flex-wrap gap-2">
                {[null, ...extras].map((id) => (
                  <button key={id ?? 'main'} type="button" aria-pressed={extraId === id} onClick={() => setExtraPick({ groupId: groupDetail.group.id, id })}
                    className={`min-h-[44px] rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors sm:min-h-[36px] ${extraId === id ? 'bg-ink-700 text-white' : 'border border-[color:var(--border-strong)] bg-white text-slate-600 hover:bg-slate-50'}`}>
                    {getAssessment(id ?? groupDetail.group.assessmentId)?.NAME}{id === null && '（主要）'}
                  </button>
                ))}
              </div>
            )}

            {section === 'overview' && extraId && <ExtraAssessmentView key={`${groupDetail.group.id}-${extraId}`} group={groupDetail.group} assessmentId={extraId} />}

            {section === 'overview' && !extraId && (
              <GroupOverviewSection
                key={`overview-${groupDetail.group.id}`}
                group={groupDetail.group}
                members={groupDetail.members.filter((m) => !m.excluded)}
                groupStats={groupStats}
                memberRows={memberRows}
                strongestWeakest={strongestWeakest}
                commentedCount={commentedCount}
                submissions={patchedSubmissions}
                onGroupUpdated={handleGroupUpdated}
                showToast={showToast}
                confirm={confirm}
                onOpenMember={setDrawerIndex}
                onPlanSession={(m) => { setSessionPrefill({ userId: m.userId, title: `一對一：${m.name}` }); showSection('sessions'); }}
                pendingInviteCount={(groupDetail.memberInvites ?? []).filter((i) => i.state === 'invited').length}
                sharedGoals={groupDetail.sharedGoals ?? []}
                goalSummary={groupDetail.goalSummary ?? null}
                coachingSummary={groupDetail.coachingSummary ?? null}
                mailConfigured={groupDetail.mailConfigured ?? false}
                warnings={groupDetail.warnings ?? []}
              />
            )}

            {section === 'diagnosis' && (
              <CompassGroupReport
                key={`diagnosis-${groupDetail.group.id}`}
                group={groupDetail.group}
                members={groupDetail.members}
                submissions={patchedSubmissions}
              />
            )}

            {section === 'sessions' && (
              <CoachingSessionsSection
                key={`sessions-${groupDetail.group.id}`}
                group={groupDetail.group}
                members={groupDetail.members}
                prefill={sessionPrefill}
                onPrefillUsed={() => setSessionPrefill(null)}
                showToast={showToast}
                guard={guard}
              />
            )}

            {section === 'settings' && (
              <GroupSettingsSection
                key={`settings-${groupDetail.group.id}-${page?.tab ?? ''}`}
                group={groupDetail.group}
                tab={page?.tab}
                members={groupDetail.members}
                invites={groupDetail.invites ?? []}
                memberInvites={groupDetail.memberInvites ?? []}
                mailConfigured={groupDetail.mailConfigured ?? false}
                users={users}
                patchedSubmissions={selfSubs}
                onGroupUpdated={handleGroupUpdated}
                refreshSubmissions={refreshSubmissions}
                showToast={showToast}
                confirm={confirm}
                guard={guard}
              />
            )}
          </div>
        )}
      </div>

      {drawerIndex != null && memberRows[drawerIndex] && (
        <MemberDrawer
          members={memberRows}
          selectedIndex={drawerIndex}
          onSelectIndex={setDrawerIndex}
          onClose={() => setDrawerIndex(null)}
          groupBenchmark={groupBenchmark}
          submissions={groupDetail?.submissions}
          focusDimensionIds={groupDetail?.group.focusDimensionIds ?? []}
          currentUserId={currentUserId}
          onCommentSaved={handleCommentSaved}
          onExportPdf={() => setPdfMemberIndex(drawerIndex)}
          groupId={groupDetail?.group.id}
          onPlanSession={(m, coachNotes = '') => { setSessionPrefill({ userId: m.userId, title: `一對一：${m.name}`, coachNotes }); showSection('sessions'); setDrawerIndex(null); }}
        />
      )}

      {pdfMember && (
        <PrintableReport
          result={pdfMember.submission.result}
          submissionId={pdfMember.submission.id}
          previous={previousOf(groupDetail?.submissions, pdfMember.submission)}
          benchmark={reportBenchmark}
          user={{ name: pdfMember.name, email: pdfMember.email }}
          submittedAt={pdfMember.submission.createdAt}
          comments={pdfMember.submission.comments}
          groupName={groupDetail?.group.name}
          onClose={() => setPdfMemberIndex(null)}
        />
      )}

      {showClassroom && groupDetail && groupStats && (
        <ClassroomMode group={groupDetail.group} groupStats={groupStats} onClose={() => setShowClassroom(false)} />
      )}

      {showGroupReport && groupDetail && (
        <GroupPrintableReport
          group={groupDetail.group}
          submissions={selfSubs}
          users={users}
          goalSummary={groupDetail.goalSummary ?? null}
          coachingSummary={groupDetail.coachingSummary ?? null}
          onPrinted={(variant) => { api.logReportExport(groupDetail.group.id, 0, variant === 'client' ? 'client' : 'coach').catch(() => {}); }}
          onClose={() => setShowGroupReport(false)}
        />
      )}

      {showBatchReport && memberRows.length > 0 && (
        <BatchPrintableReport
          members={memberRows}
          benchmark={reportBenchmark}
          groupName={groupDetail?.group.name}
          onClose={() => setShowBatchReport(false)}
        />
      )}

      {showCohortCompare && (
        <CohortCompare groups={groups} onClose={() => setShowCohortCompare(false)} />
      )}
    </div>
    </LearningContext.Provider>
  );
}
