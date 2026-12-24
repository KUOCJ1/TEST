import { api } from '../api/client';
import { formatDay } from '../utils/format';

/**
 * 「結案並封存」的完整流程（確認視窗內容與 C2 的報告檢查都在這裡，只有這一份）。
 * 入口有四處，全部走這支函式，確認視窗與行為一模一樣：
 *   班別列表卡片（桌機圖示、手機底部選單）、班級標題列的按鈕、工作台「可以結案了」每一列。
 *
 * @param {string} id 班級 id
 * @param {{confirm:Function, onClosed:Function, onError?:Function, onOpenReport?:Function, showToast?:Function}} deps
 * @returns {Promise<'closed'|'report'|'cancelled'|'failed'>}
 */
export async function closeGroupFlow(id, { confirm, onClosed, onError, onOpenReport, showToast }) {
  let line = '';
  let reportLine = '';
  try {
    const s = await api.groupCloseSummary(id);
    line = `這個班有 ${s.members} 位成員、${s.submissions} 筆作答、${s.sessions} 場會談、${s.openInvites} 筆未完成的邀請。${s.activePlans ? `還有 ${s.activePlans} 份進行中的個人發展計畫，封存後只能查看、不能再更新。` : ''}`;
    // 封存後不能再產報告，所以結案前先讓教練看到「客戶版報告最後是哪一天產的」（C2）。
    reportLine = s.lastClientReportAt
      ? `這班最後一次產出客戶版報告是 ${formatDay(s.lastClientReportAt)}（以按下列印／存為 PDF 為準）。`
      : '這班還沒有產出過客戶版報告。';
  } catch { /* 摘要失敗不擋結案，只是少一行說明 */ }
  const picked = await confirm({
    title: '結案並封存這個班？',
    message: `${line}${reportLine ? ` ${reportLine}` : ''} 封存後資料全部保留，但班級變成唯讀：不能再產出報告、匯出資料或寄信，報到 QR 與邀請連結失效，教練後台也不再列出。要還原請聯絡管理員。請先確認客戶要的最後一份報告已經產出。`,
    confirmLabel: '結案並封存',
    extraAction: onOpenReport ? { label: '先產報告' } : undefined,
  });
  if (picked === 'extra') { onOpenReport(id); return 'report'; }
  if (!picked) return 'cancelled';
  try {
    await api.closeGroup(id);
    onClosed(id);
    showToast?.('已結案並封存，資料保留');
    return 'closed';
  } catch (e) {
    onError?.(e.message || '結案失敗');
    return 'failed';
  }
}
