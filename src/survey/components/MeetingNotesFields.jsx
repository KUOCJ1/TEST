// 「筆記」與「下次焦點」兩個欄位（C3）。教練會談的「教練筆記」與管理員的「企業面談紀錄」共用這一個元件，
// 長度、字數提示、標籤一致；上限與伺服器的 lib/meetingNotes.js 相同（NOTES_MAX／NEXT_FOCUS_MAX）。
export const NOTES_MAX = 4000;
export const NEXT_FOCUS_MAX = 500;

export default function MeetingNotesFields({
  idPrefix, notes, nextFocus, onNotes, onNextFocus,
  notesLabel = '教練筆記', notesPlaceholder = '', nextFocusPlaceholder = '', nextFocusHint = '', rows = 4,
}) {
  return (
    <>
      <div className="mt-2">
        <label htmlFor={`${idPrefix}-body`} className="text-sm font-medium text-slate-700">{notesLabel}</label>
        <textarea id={`${idPrefix}-body`} className="input mt-1" rows={rows} maxLength={NOTES_MAX} value={notes} onChange={(e) => onNotes(e.target.value)} placeholder={notesPlaceholder} />
        <p className="mt-0.5 text-right text-xs text-slate-400">{notes.length}／{NOTES_MAX}</p>
      </div>
      <div className="mt-1">
        <label htmlFor={`${idPrefix}-next`} className="text-sm font-medium text-slate-700">下次焦點</label>
        <input id={`${idPrefix}-next`} className="input mt-1" maxLength={NEXT_FOCUS_MAX} value={nextFocus} onChange={(e) => onNextFocus(e.target.value)} placeholder={nextFocusPlaceholder} />
        {nextFocusHint && <p className="mt-0.5 text-xs text-slate-500">{nextFocusHint}</p>}
      </div>
    </>
  );
}
