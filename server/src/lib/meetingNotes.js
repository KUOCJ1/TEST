// 教練會談筆記與企業面談紀錄共用的欄位規則（C3）：兩邊的「筆記」「下次焦點」長度與驗證只有這一份，
// 前端畫面共用 MeetingNotesFields 元件，欄位一致不是靠複製貼上。
export const NOTES_MAX = 4000;
export const NEXT_FOCUS_MAX = 500;
export const MEETINGS_PER_RESPONSE_MAX = 200;

/**
 * 檢查一段筆記文字。回傳 { ok: true, value }（前後空白已去掉）或 { ok: false, error }。
 * 超過長度一律拒絕、不默默截斷——截掉的是顧問寫的字。
 */
export function checkNoteText(value, label, max) {
  if (typeof value !== 'string') return { ok: false, error: `${label}格式不正確` };
  const v = value.trim();
  if (v.length > max) return { ok: false, error: `${label}最多 ${max} 字` };
  return { ok: true, value: v };
}

export const checkNotes = (v) => checkNoteText(v, '教練筆記', NOTES_MAX);
export const checkNextFocus = (v) => checkNoteText(v, '下次焦點', NEXT_FOCUS_MAX);
export const checkMeetingNotes = (v) => checkNoteText(v, '面談筆記', NOTES_MAX);
