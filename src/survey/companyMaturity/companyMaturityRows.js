import { formatDate } from '../utils/format';
import { csvSafe } from '../admin/campaignLeads';

// 企業 AI 成熟度評測：顧問聯繫名單的 CSV 欄位。自由文字與公司名稱都來自使用者，一律過 csvSafe 防公式注入。
export function contactsToRows(list) {
  const head = ['送出時間', '公司', '姓名', '職稱', '員工人數', '產業', 'Email', '版本', '階段', '總分', '同意預約'];
  return [head, ...list.map((r) => [
    formatDate(r.submittedAt), r.company, r.name, r.title, r.headcount, r.industry, r.email,
    r.version === 'starter' ? '起步版' : '完整版', r.stage?.sub ? `${r.stage.label}（${r.stage.sub}）` : r.stage?.label, `${r.total}/${r.max}`, r.consentContact ? '是' : '否',
  ].map(csvSafe))];
}
