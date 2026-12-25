import { useEffect, useState } from 'react';
import { api } from '../../api/client';

/** 題庫專屬的附加區塊（個人報告）。目前這份題庫沒有。 */
export const FocusExtra = () => null;
export const FocusExtraPrint = () => null;

const list = (rows) => rows.filter((x) => x.percent > 0).sort((a, b) => b.percent - a.percent).map((x) => `${x.label} ${x.percent}%`).join('、');
/** 班級報告的附加彙總：個人 AI 應用力自評的職務、頻率、需求與 F4 整體比例。伺服器 5 人以上才給。 */
export function GroupExtra({ group, config }) {
  const [d, setD] = useState(null);
  useEffect(() => { if (config.ID !== 'ai-individual') return undefined; let alive = true; api.aiGroupSummary(group.id).then((x) => alive && setD(x)).catch(() => {}); return () => { alive = false; }; }, [config.ID, group.id]);
  if (!d || d.hidden) return null;
  return (<>
    <p><strong>最希望 AI 先改善的工作：</strong>{list(d.needs)}</p>
    <p><strong>過去一個月的使用頻率：</strong>{d.frequency.map((x) => `${x.label} ${x.percent}%`).join('、')}</p>
    {d.jobs.length > 0 && <p><strong>職務類別（5 人以上才列）：</strong>{d.jobs.map((x) => `${x.label} ${x.n} 人`).join('、')}</p>}
    {d.pastedPercent !== null && <p><strong>資料安全：</strong>{d.pastedPercent}% 的人表示曾為了趕時間，把公司內部資料貼進個人的 AI 帳號。這是全體的比例，不分部門與職務，請用來安排宣導，不要用來追查個人。</p>}
  </>);
}
