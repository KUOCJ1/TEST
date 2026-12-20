// 名單漏斗（D3）的匯出格式與標籤；給 FunnelTab 與測試用。
import { formatDay } from '../utils/format';
import { csvSafe } from './campaignLeads';

export const FUNNEL_STATUS = { new: '新名單', contacted: '已聯絡', booked: '已預約', closed: '結案' };
export const SOURCE_LABEL = { campaign: '快速評估（/ai-check）', company: '企業 AI 成熟度評測' };

const personLine = (p) => [p.name, p.title, p.email, p.phone].filter(Boolean).join('／');

/** 一家公司一列。公開表單來的值，開頭是 = + - @ 的在 Excel 會被當公式，csvSafe 加單引號。 */
export function funnelToRows(accounts) {
  const head = ['公司', '狀態', '下次聯繫日', '備註', '聯絡人（姓名／職稱／Email／電話）', '來源', '最近活動', '快速評估成熟度', '企業評測階段', '同意活動資訊的人數'];
  return [head, ...accounts.map((a) => {
    const quick = a.entries.find((e) => e.source === 'campaign');
    const full = a.entries.find((e) => e.source === 'company');
    return [
      a.company, FUNNEL_STATUS[a.status] ?? a.status, a.nextContactAt ?? '', a.note ?? '',
      a.people.map(personLine).join('；'),
      [...new Set(a.entries.map((e) => SOURCE_LABEL[e.source]))].join('、'),
      formatDay(a.lastActivityAt),
      quick ? `${quick.level ?? ''}${quick.score != null ? `（${quick.score} 分）` : ''}` : '',
      full ? `${full.level ?? ''}${full.score != null ? `（${full.score} 分）` : ''}` : '',
      a.people.filter((p) => p.marketing).length,
    ].map(csvSafe);
  })];
}

/** 行銷寄送名單（只含同意活動資訊的人；伺服器已過濾，這裡只負責格式）。 */
export function recipientsToRows(recipients) {
  return [['公司', '姓名', '職稱', 'Email'], ...recipients.map((r) => [r.company, r.name, r.title, r.email].map(csvSafe))];
}
