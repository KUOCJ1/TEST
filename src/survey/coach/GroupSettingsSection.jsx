import { useRef, useState, useEffect } from 'react';
import { Target, Star, Download, Search, UserPlus, X } from 'lucide-react';
import { api } from '../api/client';
import { getAssessment } from '../data/assessments/index.js';
import { latestPerUser } from '../utils/analytics';
import { exportGroupCsv } from '../utils/csvExport';
import InfoTip from '../components/InfoTip';
import GroupTimelineCard from '../components/GroupTimelineCard';
import QrCodeCard from '../components/QrCodeCard';
import RaterInvitePanel from '../components/compass/RaterInvitePanel.jsx';
import MemberInvitesPanel from './MemberInvitesPanel';
import RosterWorkflow from './RosterWorkflow';
import { CourseSurveyToggle } from './CourseSurveyPanel';
import AutoRemindToggle from './AutoRemindToggle';
import LearningOptionsCard from './LearningOptionsCard';
import ExtraAssessmentsCard from './ExtraAssessmentsCard';
import ManagersPanel from './ManagersPanel';
import { noGuard } from '../hooks/useUnsavedGuard';
import { headcountOf } from '../utils/headcount';

// 「成員與設定」分頁（Sprint B2 重組）：原本一頁 11 個區塊（約 4,200px），改成三個子分頁——
//   報到與名單：報到 QR Code、報到限制、客戶名單（比對、邀請、排除）、目前成員、搜尋加入、學員邀請
//   施測與提醒：施測時間軸、自動提醒、課後問卷
//   評量設定：專屬班級、目標人數、重點構面、學習發展方式、360° 評分者安排
// 儲存方式統一：開關類（專屬班級、自動提醒、課後問卷…）按一下就存並跳 toast；表單類有「尚未儲存」狀態，
// 切子分頁、切分頁、切班級、關掉頁面前都會先確認（見 hooks/useUnsavedGuard.js），不再默默丟掉改動。

const TABS = [
  { id: 'join', label: '報到與名單' },
  { id: 'schedule', label: '施測與提醒' },
  { id: 'assessment', label: '評量設定' },
];

function HeadcountLine({ group, memberInvites, invites }) {
  const h = headcountOf(group, memberInvites, invites);
  return (
    <p className="text-sm text-slate-600" data-testid="headcount">
      已加入 <span className="font-bold text-brass-600">{h.joined}</span> 人
      <span className="mx-1.5 text-slate-300">／</span>邀請中 <span className="font-bold text-blue-700">{h.invited}</span> 人
      {h.target != null && (
        <>
          <span className="mx-1.5 text-slate-300">／</span>目標 {h.target} 人
          <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${h.reached ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
            {h.reached ? '已達標' : `尚缺 ${h.missing} 人（只算已加入）`}
          </span>
        </>
      )}
    </p>
  );
}

/**
 * 掃碼報到的保護（客戶專案）：人數上限與限定 Email 網域。額滿或網域不符的人，註冊時就會被擋下並說明原因，
 * 不會建立帳號、也不會進班。邀請連結不受影響（它本來就綁定名單上的 Email）。
 */
function JoinSafeguards({ group, onGroupUpdated, showToast, guard }) {
  const [max, setMax] = useState(group.maxMembers ? String(group.maxMembers) : '');
  const [domains, setDomains] = useState((group.joinEmailDomains ?? []).join(', '));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dirty = max !== (group.maxMembers ? String(group.maxMembers) : '') || domains !== (group.joinEmailDomains ?? []).join(', ');
  useEffect(() => { guard.setDirty('join-safeguards', dirty); return () => guard.setDirty('join-safeguards', false); }, [dirty, guard]);
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const updated = await api.updateGroup(group.id, { maxMembers: max.trim() === '' ? null : Number(max), joinEmailDomains: domains });
      onGroupUpdated(updated);
      setMax(updated.maxMembers ? String(updated.maxMembers) : '');
      setDomains((updated.joinEmailDomains ?? []).join(', '));
      showToast?.('已儲存報到限制');
    } catch (e) {
      setError(e.message || '儲存失敗');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="panel-secondary" aria-label="報到限制">
      <h3 className="mb-1 font-semibold text-slate-700">報到限制（掃碼報到用）</h3>
      <p className="mb-3 text-sm text-slate-400">客戶專案建議設定：只讓公司信箱的人掃碼加入，並在人數收齊後自動擋下多出來的人。留空＝不限制。</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="mb-1 block font-semibold text-slate-700">限定 Email 網域</span>
          <input value={domains} onChange={(e) => setDomains(e.target.value)} className="input" placeholder="例如 example.com.tw（多個用逗號分隔）" />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-semibold text-slate-700">人數上限</span>
          <input type="number" min="1" value={max} onChange={(e) => setMax(e.target.value)} className="input" placeholder="例如 30" />
        </label>
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
      <div className="mt-3 flex items-center gap-3">
        <button type="button" onClick={save} aria-busy={saving} disabled={saving || !dirty} className="btn-primary btn-sm">{saving ? '儲存中…' : '儲存報到限制'}</button>
        {dirty && <span className="text-xs font-semibold text-amber-700">有尚未儲存的變更</span>}
      </div>
    </div>
  );
}

/** 評量設定：專屬班級（開關，即時儲存）＋目標人數與重點構面（表單，有未儲存狀態）。 */
function AssessmentSettings({ group, memberInvites, invites, onGroupUpdated, showToast, guard }) {
  const [targetHeadcount, setTargetHeadcount] = useState(group.targetHeadcount == null ? '' : String(group.targetHeadcount));
  const [focusDims, setFocusDims] = useState(group.focusDimensionIds ?? []);
  const [dimNotes, setDimNotes] = useState(group.dimensionNotes ?? {});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dims = getAssessment(group.assessmentId)?.DIMENSIONS ?? [];
  const savedNotes = group.dimensionNotes ?? {};
  const sameList = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
  const dirty = targetHeadcount !== (group.targetHeadcount == null ? '' : String(group.targetHeadcount))
    || !sameList(focusDims, group.focusDimensionIds ?? [])
    || focusDims.some((id) => (dimNotes[id] ?? '').trim() !== (savedNotes[id] ?? ''));
  useEffect(() => { guard.setDirty('assessment', dirty); return () => guard.setDirty('assessment', false); }, [dirty, guard]);

  const toggleFocus = (dimId) => setFocusDims((prev) => (prev.includes(dimId) ? prev.filter((id) => id !== dimId) : [...prev, dimId]));
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const updated = await api.updateGroup(group.id, {
        targetHeadcount: targetHeadcount === '' ? null : Number(targetHeadcount),
        focusDimensionIds: focusDims,
        dimensionNotes: Object.fromEntries(focusDims.map((id) => [id, (dimNotes[id] ?? '').trim()]).filter(([, v]) => v)),
      });
      onGroupUpdated(updated);
      showToast('已儲存評量設定');
    } catch (e) {
      setError(e.message || '儲存失敗');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-brass-200 bg-brass-50/50 p-4">
      <h3 className="mb-3 flex items-center gap-1.5 font-semibold text-brass-600">
        <Target className="h-4 w-4" /> 評量設定
      </h3>

      {error && <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>}

      <label className="mb-3 flex items-start gap-2 text-sm text-slate-600">
        <input
          type="checkbox"
          checked={Boolean(group.exclusive)}
          onChange={async (e) => {
            const next = e.target.checked; // 受控勾選框：await 之後再讀會被還原
            try {
              const updated = await api.updateGroup(group.id, { exclusive: next });
              onGroupUpdated(updated);
              showToast(next ? '已設為專屬班級' : '已取消專屬班級');
            } catch (err) {
              setError(err.message || '儲存失敗');
            }
          }}
          className="mt-1 h-4 w-4 shrink-0 accent-ink-700"
        />
        <span>
          <strong className="font-semibold text-slate-700">專屬班級</strong>（客戶專案適用，按一下就儲存）：成員的「選擇評量」只會出現本班指定的評量，
          不會看到其他評量，導覽也會簡化。
        </span>
      </label>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label htmlFor="target-headcount" className="text-sm font-medium text-slate-600">目標人數</label>
        <input id="target-headcount" type="number" min="0" value={targetHeadcount} onChange={(e) => setTargetHeadcount(e.target.value)} placeholder="未設定" className="input w-28" />
        <HeadcountLine group={{ ...group, targetHeadcount: targetHeadcount === '' ? null : Number(targetHeadcount) }} memberInvites={memberInvites} invites={invites} />
      </div>

      {dims.length > 0 && (
        <>
          <p className="mb-1.5 text-xs font-semibold text-brass-600">重點構面（可複選）</p>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {dims.map((d) => (
              <button key={d.id} type="button" onClick={() => toggleFocus(d.id)} aria-pressed={focusDims.includes(d.id)}
                className={`chip gap-1 transition-colors ${focusDims.includes(d.id) ? 'bg-ink-700 text-white' : 'bg-white text-slate-500 ring-1 ring-brass-200 hover:bg-brass-100'}`}>
                <Star className="h-3 w-3" fill={focusDims.includes(d.id) ? 'currentColor' : 'none'} />
                {d.name}
              </button>
            ))}
          </div>
          {focusDims.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-brass-600">重點構面內容</p>
              {focusDims.map((id) => {
                const dim = dims.find((d) => d.id === id);
                if (!dim) return null;
                return (
                  <div key={id}>
                    <label className="mb-0.5 flex items-center gap-1 text-xs font-medium text-slate-600">
                      <Star className="h-3 w-3" fill="currentColor" /> {dim.name}
                    </label>
                    <textarea rows={2} value={dimNotes[id] ?? ''} onChange={(e) => setDimNotes((prev) => ({ ...prev, [id]: e.target.value }))}
                      placeholder={`針對「${dim.name}」的培訓目標…`} className="input" />
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      <div className="mt-3 flex items-center gap-3">
        <button type="button" onClick={save} aria-busy={saving} disabled={saving || !dirty} className="btn-primary btn-sm">{saving ? '儲存中…' : '儲存評量設定'}</button>
        {dirty && <span className="text-xs font-semibold text-amber-700">有尚未儲存的變更</span>}
      </div>
    </div>
  );
}

export default function GroupSettingsSection({
  group, members, invites = [], memberInvites = [], mailConfigured = false, users, patchedSubmissions, onGroupUpdated, refreshSubmissions, showToast,
  confirm = async () => true, guard = noGuard, tab: fixedTab = null,
}) {
  const [innerTab, setTab] = useState('join');
  const tab = fixedTab ?? innerTab; // 教練後台的子頁面指定看哪一塊時，不顯示子分頁列
  const [selectedMembers, setSelectedMembers] = useState(group.memberIds ?? []);
  // 姓名／Email 的對照：目前班上的人，加上這次搜尋加入的人（搜尋結果點「加入」時補進來）。
  const [known, setKnown] = useState(() => Object.fromEntries((members ?? []).map((m) => [m.id, m])));
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null); // null＝還沒搜尋；[]＝沒有結果
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const searchTimer = useRef(null);
  const searchSeq = useRef(0);
  const [savingMembers, setSavingMembers] = useState(false);
  const [membersError, setMembersError] = useState('');

  const removeMember = (userId) => setSelectedMembers((prev) => prev.filter((id) => id !== userId));
  const addMember = (user) => {
    setKnown((prev) => ({ ...prev, [user.id]: user }));
    setSelectedMembers((prev) => (prev.includes(user.id) ? prev : [...prev, user.id]));
  };

  // 成員搜尋（Sprint 11）：不再一次列出全站名單。至少 2 個字才查、停手 300ms 後才送出，
  // 用序號丟掉過期的回應（慢的舊請求不能蓋掉新結果）。
  const SEARCH_MIN = 2;
  const handleQueryChange = (value) => {
    setQuery(value);
    setSearchError('');
    clearTimeout(searchTimer.current);
    const q = value.trim();
    if (q.length < SEARCH_MIN) { searchSeq.current += 1; setResults(null); setSearching(false); return; }
    setSearching(true);
    const seq = ++searchSeq.current;
    searchTimer.current = setTimeout(() => {
      api.coachUserSearch(q)
        .then((list) => { if (seq === searchSeq.current) { setResults(list); setSearching(false); } })
        .catch((e) => { if (seq === searchSeq.current) { setSearchError(e.message || '搜尋失敗'); setSearching(false); } });
    }, 300);
  };

  const handleSaveMembers = async () => {
    setSavingMembers(true);
    setMembersError('');
    try {
      const updated = await api.updateGroup(group.id, { memberIds: selectedMembers });
      onGroupUpdated(updated);
      // 已有帳號的人不會被直接加入：教練送出的是「邀請」，對方接受後才成為成員。
      const invitedCount = selectedMembers.filter((id) => !(updated.memberIds ?? []).includes(id)).length;
      setSelectedMembers(updated.memberIds ?? []);
      await refreshSubmissions();
      showToast(invitedCount > 0 ? `已儲存；已送出 ${invitedCount} 份邀請，對方接受後才會加入班級` : '已儲存成員名單');
    } catch (e) {
      setMembersError(e.message || '儲存失敗');
    } finally {
      setSavingMembers(false);
    }
  };

  const toggleExcluded = async (m) => {
    setMembersError('');
    try {
      const updated = await api.setGroupExclusion(group.id, m.id, !m.excluded);
      onGroupUpdated(updated);
      showToast(m.excluded ? `已恢復 ${m.name}` : `已排除 ${m.name}（不列入統計，資料保留）`);
      await refreshSubmissions();
    } catch (e) {
      setMembersError(e.message || '操作失敗，請稍後再試');
    }
  };

  const membersDirty = selectedMembers.length !== (group.memberIds ?? []).length
    || selectedMembers.some((id) => !(group.memberIds ?? []).includes(id));
  useEffect(() => { guard.setDirty('members', membersDirty); return () => guard.setDirty('members', false); }, [membersDirty, guard]);
  const candidates = (results ?? []).filter((u) => !selectedMembers.includes(u.id));
  const excludedIds = new Set((members ?? []).filter((m) => m.excluded).map((m) => m.id));

  const goTab = async (id) => {
    if (id === tab) return;
    if (!(await guard.confirmLeave())) return;
    setTab(id);
  };

  return (
    <div className="flex flex-col gap-5 sm:block sm:space-y-5">
      {!fixedTab && <div role="group" aria-label="成員與設定的子分頁" className="flex w-full gap-1 rounded-lg bg-slate-100 p-1 text-sm font-semibold sm:w-fit">
        {TABS.map(({ id, label }) => (
          <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => goTab(id)}
            className={`min-h-[44px] flex-1 whitespace-nowrap rounded-md px-3 py-1.5 transition-colors sm:flex-none sm:px-4 ${tab === id ? 'bg-white text-ink-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
            {label}
          </button>
        ))}
      </div>}

      {tab === 'join' && (
        <>
          {/* 手機：QR Code 排在最上面（教練最常做的事是開 QR 給學員掃）。 */}
          <QrCodeCard group={group} onUpdated={onGroupUpdated} />

          <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200"><HeadcountLine group={group} memberInvites={memberInvites} invites={invites} /></div>

          <JoinSafeguards group={group} onGroupUpdated={onGroupUpdated} showToast={showToast} guard={guard} />

          <RosterWorkflow
            group={group}
            members={members ?? []}
            memberInvites={memberInvites}
            onGroupUpdated={onGroupUpdated}
            onChanged={refreshSubmissions}
            showToast={showToast}
            confirm={confirm}
            guard={guard}
          />

          <div className="panel-secondary">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-700">目前成員</h3>
              <button type="button" onClick={() => exportGroupCsv(group, patchedSubmissions, users, getAssessment, latestPerUser)} className="btn-secondary btn-sm">
                <Download className="h-3.5 w-3.5" /> 匯出班級成績 CSV
              </button>
            </div>

            {membersError && <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">{membersError}</p>}

            <p className="mb-1.5 text-xs font-semibold text-slate-600">
              目前成員（{selectedMembers.length}）
              {membersDirty && <span className="ml-2 font-semibold text-amber-700">· 有尚未儲存的變更</span>}
            </p>
            {selectedMembers.length === 0 ? (
              <p className="mb-3 rounded-lg bg-white px-3 py-3 text-sm text-slate-500">還沒有成員。給學員報到 QR Code、貼上客戶名單，或用下方搜尋加入已註冊的人。</p>
            ) : (
              <ul className="mb-3 max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-lg bg-white px-3">
                {selectedMembers.map((id) => {
                  const m = known[id];
                  const staff = members?.find((x) => x.id === id)?.staff === true; // X2：管理員、教練
                  const excluded = excludedIds.has(id) && !staff;
                  return (
                    <li key={id} className="flex items-center justify-between gap-3 py-2">
                      <div className="min-w-0">
                        <span className={`text-sm font-medium ${excluded ? 'text-slate-400 line-through' : 'text-slate-700'}`}>{m?.name ?? '（未知用戶）'}</span>
                        {m?.disabled && <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">已停用</span>}
                        {excluded && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">已排除（不列入統計）</span>}
                        {staff && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">非受測帳號（管理員／教練，不列入統計）</span>}
                        <span className="ml-2 break-all text-xs text-slate-500">{m?.email}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {!staff && members?.some((x) => x.id === id) && (
                          <button type="button" onClick={() => toggleExcluded(members.find((x) => x.id === id))} aria-label={excluded ? `恢復 ${m?.name}` : `排除 ${m?.name}（不列入統計）`}
                            className="rounded px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100">{excluded ? '恢復' : '排除'}</button>
                        )}
                        <button type="button" onClick={() => removeMember(id)} aria-label={`移除 ${m?.name ?? '成員'}`}
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-50">
                          <X aria-hidden="true" className="h-3.5 w-3.5" /> 移除
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* 次要入口：已註冊的人用搜尋加入（客戶名單流程才是主要入口）。 */}
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <label htmlFor="member-search" className="mb-1 block text-xs font-semibold text-slate-600">搜尋並加入已註冊的用戶</label>
              <div className="relative">
                <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input id="member-search" type="search" value={query} onChange={(e) => handleQueryChange(e.target.value)}
                  placeholder="輸入姓名或 Email（至少 2 個字）" className="input py-1.5 pl-8 text-sm" autoComplete="off" />
              </div>
              <div aria-live="polite" className="mt-2 text-sm">
                {query.trim().length < SEARCH_MIN && (
                  <p className="text-xs text-slate-500">為了保護用戶隱私，不會列出全部用戶；輸入至少 {SEARCH_MIN} 個字才會搜尋，一次最多顯示 10 筆。</p>
                )}
                {searching && <p className="text-xs text-slate-500">搜尋中…</p>}
                {searchError && <p role="alert" className="text-xs text-red-600">{searchError}</p>}
                {!searching && results && results.length === 0 && (
                  <p className="text-sm text-slate-500">找不到符合的已註冊用戶。要邀請還沒註冊的人，請用上方「客戶名單」，或讓他掃報到 QR Code。</p>
                )}
                {!searching && results && results.length > 0 && candidates.length === 0 && (
                  <p className="text-xs text-slate-500">符合的用戶都已經在這個班了。</p>
                )}
                {candidates.length > 0 && (
                  <ul className="mt-1 divide-y divide-slate-100">
                    {candidates.map((u) => (
                      <li key={u.id} className="flex items-center justify-between gap-3 py-2">
                        <div className="min-w-0">
                          <span className="font-medium text-slate-700">{u.name}</span>
                          <span className="ml-2 break-all text-xs text-slate-500">{u.email}</span>
                        </div>
                        <button type="button" onClick={() => addMember(u)} aria-label={`加入 ${u.name}`} className="btn-secondary btn-sm shrink-0 whitespace-nowrap">
                          <UserPlus aria-hidden="true" className="h-3.5 w-3.5" /> 加入
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {invites.length > 0 && (
              <div className="mt-3 border-t border-slate-100 pt-3">
                <p className="mb-1.5 flex items-center text-xs font-semibold text-blue-600">
                  等待對方接受邀請
                  <InfoTip text="已有帳號的人不能被直接加進班級，要由本人在『我的評量』接受邀請後才會成為成員。" />
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {invites.map((i) => (
                    <span key={i.id} className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-700">
                      {i.name}
                      <button type="button" aria-label={`取消對 ${i.name} 的邀請`} className="hover:text-red-500"
                        onClick={async () => { await api.coachCancelGroupInvite(group.id, i.id).catch(() => {}); await refreshSubmissions(); }}>
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <MemberInvitesPanel group={group} invites={memberInvites} mailConfigured={mailConfigured} onChanged={refreshSubmissions} onGroupUpdated={onGroupUpdated} showToast={showToast} />

            <div className="mt-3 flex items-center gap-3">
              <button type="button" onClick={handleSaveMembers} aria-busy={savingMembers} disabled={savingMembers || !membersDirty} className="btn-primary btn-sm">
                {savingMembers ? '儲存中…' : '儲存成員名單'}
              </button>
              {membersDirty && <span className="text-xs font-semibold text-amber-700">有尚未儲存的變更</span>}
            </div>
          </div>
          <ManagersPanel group={group} showToast={showToast} />
        </>
      )}

      {tab === 'schedule' && (
        <>
          <GroupTimelineCard group={group} onUpdated={onGroupUpdated} guard={guard} />
          <AutoRemindToggle group={group} onGroupUpdated={onGroupUpdated} showToast={showToast} />
          <CourseSurveyToggle group={group} onGroupUpdated={onGroupUpdated} showToast={showToast} />
        </>
      )}

      {tab === 'assessment' && (
        <>
          <AssessmentSettings group={group} memberInvites={memberInvites} invites={invites} onGroupUpdated={onGroupUpdated} showToast={showToast} guard={guard} />

          <ExtraAssessmentsCard group={group} onGroupUpdated={onGroupUpdated} showToast={showToast} />

          <LearningOptionsCard group={group} onGroupUpdated={onGroupUpdated} showToast={showToast} guard={guard} />

          {/* 嚴格隱私題庫（領導力羅盤）：他評必須先有邀請；教練可替班上的人安排評分者。 */}
          {getAssessment(group.assessmentId)?.STRICT_RATER_PRIVACY && (
            <div className="panel-secondary">
              <h3 className="mb-1 font-semibold text-slate-700">安排 360° 評分者</h3>
              <p className="mb-3 text-xs text-slate-400">受評者也可以自己邀請同班成員。這裡只列出誰被邀請，不顯示誰已完成，也看不到任何個別評分，以保護匿名。</p>
              <RaterInvitePanel assessmentId={group.assessmentId} groupId={group.id} members={members ?? []} rateeOptions={members ?? []} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
