// 360° 他評的開放題（Sprint 46）：選填，最後一段送出前填寫。
// 文字比分數更容易洩漏身分，所以題目旁直接提醒；伺服器另外套匿名門檻（server/src/lib/raterComments.js）。
export const MAX_OPEN_COMMENT = 300;

export default function RaterOpenComments({ value, onChange, rateeName }) {
  const set = (key) => (e) => onChange({ ...value, [key]: e.target.value.slice(0, MAX_OPEN_COMMENT) });
  const who = rateeName ? `「${rateeName}」` : '他';
  return (
    <fieldset className="mt-6 rounded-xl border border-slate-200 p-4">
      <legend className="px-1 text-sm font-semibold text-slate-700">具體回饋（選填）</legend>
      <p className="mb-3 text-xs leading-relaxed text-slate-500">
        請寫具體的行為與情境，不要寫出能辨認你是誰的內容（例如特定專案或只有你們兩人知道的事）。
        回饋會匿名呈現；同類評分者不足 3 位時不標出你的身分類別，全部評分者不足 3 位時不會出現在報告中。
      </p>
      <label htmlFor="open-keep" className="mb-1 block text-sm font-medium text-slate-700">{who}做得好、希望繼續的一件事</label>
      <textarea id="open-keep" rows={3} value={value.keep ?? ''} onChange={set('keep')} className="input" placeholder="例如：每次開會前都先寄議程，討論很聚焦。" />
      <p className="mb-3 mt-0.5 text-right text-xs text-slate-400">{(value.keep ?? '').length}／{MAX_OPEN_COMMENT}</p>
      <label htmlFor="open-change" className="mb-1 block text-sm font-medium text-slate-700">希望{who}開始或調整的一件事</label>
      <textarea id="open-change" rows={3} value={value.change ?? ''} onChange={set('change')} className="input" placeholder="例如：交辦工作時多說明背景和期待的成果。" />
      <p className="mt-0.5 text-right text-xs text-slate-400">{(value.change ?? '').length}／{MAX_OPEN_COMMENT}</p>
    </fieldset>
  );
}
