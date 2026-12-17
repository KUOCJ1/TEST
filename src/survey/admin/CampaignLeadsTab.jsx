import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { buildCsvBlob } from '../utils/csvExport';
import { STATUS, leadsToRows } from './campaignLeads';
import { formatDate, toDateInputValue } from '../utils/format';
import { useConfirm } from '../components/useConfirm';

// 行銷活動名單（中小企業 AI 成熟度快速評估，/ai-check）。只有管理員看得到。
export default function CampaignLeadsTab() {
  const confirm = useConfirm();
  const [leads, setLeads] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  useEffect(() => {
    let alive = true;
    api.campaignLeads().then((xs) => alive && setLeads(xs)).catch((e) => alive && setError(e.message || '載入失敗'));
    return () => { alive = false; };
  }, []);
  if (error) return <p role="alert" className="text-sm text-red-700">{error}</p>;
  if (!leads) return <p className="text-sm text-slate-500">載入中…</p>;
  const shown = filter === 'all' ? leads : leads.filter((l) => l.status === filter);
  const update = async (id, body) => {
    const lead = await api.updateCampaignLead(id, body);
    setLeads((xs) => xs.map((x) => (x.id === id ? lead : x)));
  };
  const remove = async (l) => {
    if (!(await confirm({ title: '刪除這筆名單？', message: `${l.contact.company} ${l.contact.name} 的資料會永久刪除（例如當事人要求刪除時使用）。`, confirmLabel: '刪除', danger: true }))) return;
    await api.deleteCampaignLead(l.id);
    setLeads((xs) => xs.filter((x) => x.id !== l.id));
  };
  return (
    <section aria-label="活動名單" className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm">共 {leads.length} 筆{Object.entries(STATUS).map(([k, v]) => `・${v} ${leads.filter((l) => l.status === k).length}`).join('')}</p>
        <select aria-label="依狀態篩選" value={filter} onChange={(e) => setFilter(e.target.value)} className="input w-auto text-sm">
          <option value="all">全部</option>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button type="button" disabled={!shown.length} onClick={() => buildCsvBlob(leadsToRows(shown), `AI成熟度活動名單_${toDateInputValue(new Date())}.csv`)} className="btn-primary rounded-full px-4 py-2 text-sm font-semibold disabled:opacity-50">匯出 CSV（Excel 可開）</button>
        <a href="/ai-check" target="_blank" rel="noreferrer" className="text-sm underline">開啟活動頁</a>
      </div>
      {shown.length === 0 ? <p className="text-sm text-slate-500">目前沒有名單。</p> : (
        <ul className="space-y-3">
          {shown.map((l) => (
            <li key={l.id} className="surface rounded-xl px-4 py-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-semibold">{l.contact.company}・{l.contact.name}（{l.contact.title}）</p>
                <span className="text-xs text-slate-500">{formatDate(l.createdAt)}</span>
              </div>
              <p className="mt-1">{l.contact.size}・{l.contact.email}・{l.contact.phone}{l.contact.industry ? `・${l.contact.industry}` : ''}</p>
              {l.contact.painPoint && <p className="mt-1">痛點：{l.contact.painPoint}</p>}
              <p className="mt-1">成熟度：<strong>{l.result.level.name}</strong>（{l.result.score} 分）・{l.result.dimensions.map((d) => `${d.name} ${d.average}`).join('、')}</p>
              <p className="mt-1 text-xs text-slate-500">同意活動資訊：{l.consent?.marketing ? '是' : '否'}{Object.keys(l.source ?? {}).length ? `・來源 ${Object.entries(l.source).map(([k, v]) => `${k}=${v}`).join(' ')}` : ''}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select aria-label={`${l.contact.company} 的狀態`} value={l.status} onChange={(e) => update(l.id, { status: e.target.value })} className="input w-auto text-sm">
                  {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <input aria-label={`${l.contact.company} 的備註`} defaultValue={l.note ?? ''} onBlur={(e) => { if (e.target.value !== (l.note ?? '')) update(l.id, { note: e.target.value }); }} placeholder="備註（例如預約時間）" className="input min-w-0 flex-1 text-sm" />
                <button type="button" onClick={() => remove(l)} className="text-xs font-semibold text-red-700 hover:underline">刪除</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
