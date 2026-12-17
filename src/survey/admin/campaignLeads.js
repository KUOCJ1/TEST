// 活動名單（AI 成熟度評估）的匯出格式；給 CampaignLeadsTab 與測試用。
import { formatDate } from '../utils/format';

export const STATUS = { new: '新名單', contacted: '已聯絡', booked: '已預約', closed: '結案' };
export const DIMS = [['strategy', '策略與領導'], ['usecases', '應用場景'], ['data', '資料基礎'], ['people', '人才與文化'], ['tools', '工具與系統'], ['governance', '風險與治理']];

// 名單來自公開表單：開頭是 = + - @ 的值在 Excel 會被當成公式，加上單引號避免公式注入。
export const csvSafe = (v) => (/^[=+\-@\t\r]/.test(String(v ?? '')) ? `'${v}` : (v ?? ''));

export function leadsToRows(leads) {
  const head = ['時間', '公司', '姓名', '職稱', '員工人數', 'Email', '電話／LINE', '產業', 'AI 痛點', '成熟度', '分數', ...DIMS.map(([, n]) => n), '同意活動資訊', '來源', '狀態', '備註'];
  return [head, ...leads.map((l) => [
    formatDate(l.createdAt), l.contact.company, l.contact.name, l.contact.title, l.contact.size, l.contact.email, l.contact.phone,
    l.contact.industry, l.contact.painPoint, l.result.level.name, l.result.score,
    ...DIMS.map(([id]) => l.result.dimensions.find((d) => d.id === id)?.average ?? ''),
    l.consent?.marketing ? '是' : '否', Object.entries(l.source ?? {}).map(([k, v]) => `${k}=${v}`).join(' '), STATUS[l.status] ?? l.status, l.note ?? '',
  ].map(csvSafe))];
}

