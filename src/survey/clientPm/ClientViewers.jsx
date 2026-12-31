import { Link } from 'react-router-dom';
import { useFeatures } from '../hooks/useFeatures';
import { useClientViewers } from './useClientPm';

const names = (viewers) => [...new Set(viewers.map((v) => v.name))].join('、');

/** 「我的評量」上方的告知：公司的窗口看得到什麼。不能關掉，開放期間一直顯示。 */
export function ClientViewersNotice() {
  const viewers = useClientViewers();
  if (!viewers.length) return null;
  return (
    <p role="note" aria-label="公司窗口看得到什麼" className="mb-4 rounded-lg bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-700 ring-1 ring-slate-200">
      你公司的窗口「{names(viewers)}」看得到你是否完成，看不到你的分數與作答。<Link to="/profile#client-viewers" className="ml-1 inline-block py-1 font-semibold text-ink-700 underline underline-offset-2">看完整說明</Link>
    </p>
  );
}

/** 「個人設定」：完整說明。 */
export function ClientViewersCard() {
  const viewers = useClientViewers();
  const { clientPmManage } = useFeatures();
  if (!viewers.length) return null;
  return (
    <section id="client-viewers" className="card scroll-mt-20" aria-label="公司窗口可以看到什麼">
      <h3 className="text-base font-bold text-slate-700">公司窗口可以看到什麼</h3>
      <ul className="mt-2 space-y-1 text-sm text-slate-700">{viewers.map((v, i) => <li key={i}>{v.name}（{v.groupName}）</li>)}</ul>
      <p className="mt-2 text-sm leading-relaxed text-slate-500">看得到：你的姓名、Email、是否加入、是否完成這個班的主要評量、最後一次提醒的日期。窗口可以請平台寄信提醒你，同一個人 7 天最多 1 次。</p>
      {viewers.some((v) => v.manages) && <p className="mt-2 text-sm leading-relaxed text-slate-500">{[...new Set(viewers.filter((v) => v.manages).map((v) => v.name))].join('、')}另外可以管理這個班的名單，並指定你的直屬主管。</p>}
      {clientPmManage && <p className="mt-2 text-sm leading-relaxed text-slate-500">課程結束後，教練可以把全班的彙總報告給窗口（3 人以上的平均，沒有任何人的姓名與個人分數）。</p>}
      <p className="mt-2 text-sm leading-relaxed text-slate-500">看不到：你的分數、作答內容、完成的日期時間、360° 評分、問卷、發展目標與發展計畫、教練會談、和 AI 小幫手的對話。</p>
      <p className="mt-2 text-sm leading-relaxed text-slate-500">窗口已同意：完成狀態只用於課程推動，不作考績或人事決定。</p>
    </section>
  );
}
