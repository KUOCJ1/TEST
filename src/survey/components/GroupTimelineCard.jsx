import { useState, useId, useEffect } from 'react';
import PhaseBadge from './PhaseBadge';
import { useToast } from './useToast';
import { api } from '../api/client';
import { toDateInputValue } from '../utils/format';
import GroupStagesEditor from './GroupStagesEditor';
import { hasCustomStages } from '../utils/stages.js';

// 教練輸入的是純日期（YYYY-MM-DD，原樣回填）；系統自動帶入的開課日是含時間的 ISO，要換成當地日期（台灣不能直接切 UTC 前 10 碼）。
const dateInput = (v) => (!v ? '' : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : toDateInputValue(v));

export default function GroupTimelineCard({ group, onUpdated, showHeader = false, guard = null }) {
  // 管理後台一頁會有好幾張這個卡片，標籤與欄位的關聯 id 必須唯一。
  const idBase = useId();
  const [startDate, setStartDate] = useState(dateInput(group.startDate));
  const [endDate, setEndDate] = useState(dateInput(group.endDate));
  const [saving, setSaving] = useState(false);
  const [stageMode, setStageMode] = useState(false); // 舊班按「改用階段管理時程」之後
  const [error, setError] = useState('');
  const showToast = useToast();
  // 日期有改但還沒儲存：登記給「未儲存變更」守門（教練後台切分頁／切班前會先確認；管理後台沒有守門就略過）。
  const useStages = hasCustomStages(group) || stageMode;
  const dirty = !useStages && (startDate !== dateInput(group.startDate) || endDate !== dateInput(group.endDate));
  useEffect(() => { guard?.setDirty('schedule-dates', dirty); return () => guard?.setDirty('schedule-dates', false); }, [dirty, guard]);

  const handleSaveDates = async () => {
    setSaving(true);
    setError('');
    try {
      const updated = await api.updateGroup(group.id, { startDate: startDate || null, endDate: endDate || null });
      onUpdated(updated);
      showToast('已儲存日期');
    } catch (e) {
      setError(e.message || '儲存失敗');
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    setSaving(true);
    setError('');
    try {
      const updated = await api.publishGroup(group.id);
      onUpdated(updated);
      // 落點是 published 才代表學員真的看得到；施測還沒截止時發佈只是「預約」，
      // 必須講清楚，否則教練會以為按了沒反應。
      showToast(updated.phase === 'published'
        ? '已發佈成果，學員現在可查看報告'
        : '已設定發佈，將於施測截止後自動開放給學員');
    } catch (e) {
      setError(e.message || '發佈失敗');
    } finally {
      setSaving(false);
    }
  };

  const handleUnpublish = async () => {
    setSaving(true);
    setError('');
    try {
      const updated = await api.unpublishGroup(group.id);
      onUpdated(updated);
      showToast('已取消發佈');
    } catch (e) {
      setError(e.message || '取消發佈失敗');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        {showHeader ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-700">{group.name}</span>
            {group.companyName && <span className="text-xs text-slate-400">{group.companyName}</span>}
          </div>
        ) : (
          <h3 className="font-semibold text-slate-700">施測時間軸</h3>
        )}
        <PhaseBadge phase={group.phase} />
      </div>

      {error && (
        <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
          {error}
        </p>
      )}

      {useStages ? (
        <div className="mb-3"><GroupStagesEditor group={group} onUpdated={onUpdated} guard={guard} startEditing={stageMode} /></div>
      ) : (
        <>
      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:max-w-sm">
        <div>
          <label htmlFor={`${idBase}-start`} className="mb-1 block text-xs font-medium text-slate-500">開始日期</label>
          <input
            id={`${idBase}-start`}
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="input"
          />
        </div>
        <div>
          <label htmlFor={`${idBase}-end`} className="mb-1 block text-xs font-medium text-slate-500">截止日期</label>
          <input
            id={`${idBase}-end`}
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="input"
          />
        </div>
      </div>

          <p className="mb-3 text-xs text-slate-500">
            想把課前、上課、課後、追蹤各自排日期？
            <button type="button" className="ml-1 font-semibold text-ink-700 underline" onClick={() => setStageMode(true)}>改用階段管理時程</button>
          </p>
        </>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {!useStages && (
          <button type="button" onClick={handleSaveDates} aria-busy={saving} disabled={saving} className="btn-secondary btn-sm">
            {saving ? '處理中…' : '儲存日期'}
          </button>
        )}
        {group.publishedAt ? (
          <button type="button" onClick={handleUnpublish} disabled={saving} className="btn-warning btn-sm">
            取消發佈
          </button>
        ) : (
          <button type="button" onClick={handlePublish} disabled={saving} className="btn-primary btn-sm">
            發佈成果（開放閱覽）
          </button>
        )}
        {group.publishedAt && (
          <span className="text-xs text-slate-400">
            發佈於 {new Date(group.publishedAt).toLocaleDateString('zh-TW')}
          </span>
        )}
      </div>

      {!group.publishedAt && (
        <p className="mt-2 text-xs text-slate-500">
          「發佈成果」＝讓這個班的學員可以查看自己的 <strong>360° 報告</strong>（主管、同儕、部屬對他的評分結果，他人評分一律匿名呈現）。
          發佈前學員看不到；要等施測截止日之後才會生效。學員自己填的評測結果不受影響，送出後就看得到。
        </p>
      )}

      {/* 發佈只有在施測截止後才生效（phase 由日期與 publishedAt 共同決定）。
          已按發佈但尚未截止時，若不說明，教練會誤以為發佈失敗。 */}
      {group.publishedAt && group.phase !== 'published' && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          已設定發佈，但施測尚未截止，學員目前仍看不到報告。
          {group.endDate
            ? `將於截止日（${new Date(group.endDate).toLocaleDateString('zh-TW')}）之後自動開放。`
            : '請先設定截止日期，否則不會開放。'}
          若要立即開放，請將截止日期改為今天之前。
        </p>
      )}
    </div>
  );
}
