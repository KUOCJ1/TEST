import { useState } from 'react';
import { api } from '../api/client';

/**
 * 班級的「自動提醒」開關（作答期限）。教練只看得到彙總次數，看不到「誰被提醒、誰還沒作答」的名單；
 * 每位學員每週最多收到 1 則（Email 或 LINE），並可在個人設定關閉。規則見 server/src/lib/autoReminders.js。
 */
export default function AutoRemindToggle({ group, onGroupUpdated, showToast }) {
  const [error, setError] = useState('');
  const enabled = group.autoRemind === true;
  const summary = group.reminderSummary;
  const change = async (checked) => {
    setError('');
    try {
      const updated = await api.updateGroup(group.id, { autoRemind: checked });
      // 更新回傳不含彙總，沿用目前畫面上的那份。
      onGroupUpdated?.({ ...updated, reminderSummary: summary ? { ...summary, enabled: checked } : undefined });
      showToast?.(checked ? '已開啟自動提醒' : '已關閉自動提醒');
    } catch (e) {
      setError(e.message || '儲存失敗');
    }
  };
  return (
    <div className="rounded-xl border border-[color:var(--border)] bg-white p-4">
      <label className="flex items-start gap-2 text-sm text-slate-600">
        <input type="checkbox" checked={enabled} onChange={(e) => change(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-ink-700" />
        <span>
          <span className="font-semibold text-slate-700">自動提醒還沒作答的學員</span>
          <span className="block text-xs text-slate-500">
            開班後第 2 天、截止前 3 天與前 1 天，系統自動提醒「還沒作答」的成員（要先設定開始與截止日）。每位學員每週最多收到 1 則，可在個人設定關閉；
            您只會看到寄出的次數，看不到名單。
          </span>
          {enabled && summary && (
            <span className="mt-1 block text-xs text-slate-500">
              {summary.sent > 0 ? `目前已自動提醒 ${summary.sent} 人次` : '目前還沒有寄出'}
              {summary.lastAt ? `，最近一次 ${new Date(summary.lastAt).toLocaleDateString('zh-TW')}` : ''}。
            </span>
          )}
        </span>
      </label>
      {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
    </div>
  );
}
