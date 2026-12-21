import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { buildCsvBlob } from '../utils/csvExport';
import { formatDate, formatDay, toDateInputValue } from '../utils/format';
import { useConfirm } from '../components/useConfirm';
import { useToast } from '../components/useToast';
import { FUNNEL_STATUS, SOURCE_LABEL, funnelToRows, recipientsToRows } from './funnelRows';

// 名單（Sprint D3）：「中小企業 AI 成熟度快速評估」（/ai-check）的名單，與「企業 AI 成熟度評測」中
// 勾了「同意顧問聯繫」的人，合併成一家公司一列。狀態、備註、下次聯繫日都是公司層級。只有管理員看得到。
// 顧問聯繫（預約諮詢）與行銷寄送是兩件事：未勾「同意活動資訊」的人不會出現在「行銷寄送名單」。
function AccountCard({ account, onChange, onToggleTest, onDeleteLead }) {
  const [note, setNote] = useState(account.note ?? '');
  const hasCampaign = account.entries.some((e) => e.source === 'campaign');
  const label = account.company;
  return (
    <li className={`surface rounded-xl px-4 py-3 text-sm ${account.dueToday ? 'ring-2 ring-brass-300' : ''}`} data-testid="funnel-account">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">
          {label}
          {account.dueToday && <span className="ml-2 rounded-full bg-brass-100 px-2 py-0.5 text-xs font-semibold text-brass-800">今天要聯繫</span>}
          {account.isTest && <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-600">測試資料</span>}
        </p>
        <span className="text-xs text-slate-500">最近活動 {formatDate(account.lastActivityAt)}</span>
      </div>
      <ul className="mt-1 space-y-0.5">
        {account.people.map((p) => (
          <li key={`${p.email}-${p.name}`}>
            {[p.name, p.title].filter(Boolean).join('・')}{p.email ? `・${p.email}` : ''}{p.phone ? `・${p.phone}` : ''}
            <span className="ml-1 text-xs text-slate-500">{p.marketing ? '（同意活動資訊）' : '（未同意活動資訊）'}</span>
          </li>
        ))}
      </ul>
      <ul className="mt-2 space-y-0.5 text-xs text-slate-600">
        {account.entries.map((e) => (
          <li key={`${e.source}-${e.id}`}>
            {SOURCE_LABEL[e.source]}・{formatDay(e.at)}{e.level ? `・${e.level}` : ''}{e.score != null ? `（${e.score} 分）` : ''}{e.size ? `・${e.size}` : ''}{e.industry ? `・${e.industry}` : ''}
            {e.painPoint ? <span className="block text-slate-700">痛點：{e.painPoint}</span> : null}
            {e.source === 'campaign' && (
              <button type="button" className="ml-2 font-semibold text-red-700 hover:underline" onClick={() => onDeleteLead(account, e)}>刪除這筆活動名單</button>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium text-slate-600">狀態
          <select aria-label={`${label} 的狀態`} value={account.status} onChange={(e) => onChange(account, { status: e.target.value })} className="input mt-0.5 block w-auto text-sm">
            {Object.entries(FUNNEL_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-slate-600">下次聯繫日
          <input type="date" aria-label={`${label} 的下次聯繫日`} value={account.nextContactAt ?? ''} onChange={(e) => onChange(account, { nextContactAt: e.target.value || null })} className="input mt-0.5 block w-auto text-sm" />
        </label>
        <label className="min-w-[12rem] flex-1 text-xs font-medium text-slate-600">備註
          <input aria-label={`${label} 的備註`} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} onBlur={() => { if (note.trim() !== (account.note ?? '')) onChange(account, { note }); }} placeholder="備註（失焦後自動儲存）" className="input mt-0.5 block w-full text-sm" />
        </label>
        {hasCampaign && (
          <button type="button" onClick={() => onToggleTest(account)} className="text-xs font-semibold text-slate-600 hover:underline">{account.isTest ? '取消測試標記' : '標記為測試'}</button>
        )}
      </div>
    </li>
  );
}

export default function FunnelTab({ showTest = false }) {
  const confirm = useConfirm();
  const showToast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [dueOnly, setDueOnly] = useState(false);

  useEffect(() => {
    let alive = true;
    api.adminFunnel(showTest).then((d) => alive && setData(d)).catch((e) => alive && setError(e.message || '載入失敗'));
    return () => { alive = false; };
  }, [showTest]);

  const reload = () => api.adminFunnel(showTest).then(setData);
  const change = async (account, body) => {
    try {
      const updated = await api.adminUpdateFunnelAccount({ keys: account.keys, ...body });
      await reload().catch(() => {});
      showToast('已儲存');
      return updated;
    } catch (e) { showToast(e.message || '儲存失敗', 'error'); return null; }
  };
  const toggleTest = async (account) => {
    const next = !account.isTest;
    try {
      for (const e of account.entries.filter((x) => x.source === 'campaign')) await api.updateCampaignLead(e.id, { isTest: next });
      await reload();
      showToast(next ? '已標記為測試資料' : '已取消測試標記');
    } catch (e) { showToast(e.message || '操作失敗', 'error'); }
  };
  const deleteLead = async (account, entry) => {
    if (!(await confirm({ title: '刪除這筆活動名單？', message: `${account.company} 在 ${formatDay(entry.at)} 留下的活動名單會永久刪除（例如當事人要求刪除時使用）。`, confirmLabel: '刪除', danger: true }))) return;
    try { await api.deleteCampaignLead(entry.id); await reload(); showToast('已刪除'); } catch (e) { showToast(e.message || '刪除失敗', 'error'); }
  };
  const exportMarketing = async () => {
    try {
      const recipients = await api.adminMarketingRecipients();
      if (recipients.length === 0) { showToast('目前沒有同意活動資訊的人', 'error'); return; }
      buildCsvBlob(recipientsToRows(recipients), `行銷寄送名單_${toDateInputValue(new Date())}.csv`);
    } catch (e) { showToast(e.message || '匯出失敗', 'error'); }
  };

  if (error) return <p role="alert" className="text-sm text-red-700">{error}</p>;
  if (!data) return <p className="text-sm text-slate-500">載入中…</p>;
  const { accounts, summary } = data;
  const shown = accounts.filter((a) => (filter === 'all' || a.status === filter) && (!dueOnly || a.dueToday));
  return (
    <section aria-label="名單" className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm">
          共 {summary.total} 家{Object.entries(FUNNEL_STATUS).map(([k, v]) => `・${v} ${summary.byStatus[k] ?? 0}`).join('')}
          {summary.dueToday > 0 && <strong className="ml-2 text-brass-800">今天要聯繫 {summary.dueToday} 家</strong>}
        </p>
        <select aria-label="依狀態篩選" value={filter} onChange={(e) => setFilter(e.target.value)} className="input w-auto text-sm max-sm:max-w-full">
          <option value="all">全部狀態</option>
          {Object.entries(FUNNEL_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-sm text-slate-600"><input type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} />只看今天到期</label>
        <button type="button" disabled={!shown.length} onClick={() => buildCsvBlob(funnelToRows(shown), `名單_${toDateInputValue(new Date())}.csv`)} className="btn-primary rounded-full px-4 py-2 text-sm font-semibold disabled:opacity-50">匯出 CSV</button>
        <button type="button" onClick={exportMarketing} className="btn-secondary rounded-full px-4 py-2 text-sm font-semibold" title="只含明確勾選「同意活動資訊」的人">匯出行銷寄送名單</button>
        <a href="/ai-check" target="_blank" rel="noreferrer" className="text-sm underline">開啟活動頁</a>
      </div>
      <p className="text-xs text-slate-500">同一家公司（公司名稱相同，或公司信箱網域相同）的快速評估與企業評測合併成一列；Gmail 這類通用信箱不會被當成同一家公司。「行銷寄送名單」只含明確勾選「同意活動資訊」的人；顧問聯繫的同意不等於同意收行銷信。</p>
      {shown.length === 0 ? <p className="text-sm text-slate-500">目前沒有名單。</p> : (
        <ul className="space-y-3">
          {shown.map((a) => <AccountCard key={a.id} account={a} onChange={change} onToggleTest={toggleTest} onDeleteLead={deleteLead} />)}
        </ul>
      )}
    </section>
  );
}
