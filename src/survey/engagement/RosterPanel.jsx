import { useState } from 'react';
import { GROUP_BY, parseRosterText } from './engagementText';
import WpvOptions from './WpvOptions';
import LeadersPanel from './LeadersPanel';
import { groupLabelOf, kindOf } from './surveyKinds';

const SAMPLE = '姓名\tEmail\t部門\t課別\t層級';
const save = (name, body, type) => { const url = URL.createObjectURL(new Blob([body], { type })); const a = Object.assign(document.createElement('a'), { href: url, download: name }); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000); };

export default function RosterPanel({ data, call, confirm }) {
  const { survey: s, invitees, sending, roster, isAdmin } = data; const draft = s.status === 'draft' || s.status === 'pending';
  const [text, setText] = useState(''); const [errors, setErrors] = useState([]); const [error, setError] = useState(''); const [note, setNote] = useState(''); const [busy, setBusy] = useState(''); const [links, setLinks] = useState(null);
  const teamOnly = Boolean(kindOf(s.surveyType).teamOnly);
  const [endDate, setEndDate] = useState(s.endDate);
  const run = async (name, fn) => { setBusy(name); setError(''); setNote(''); setErrors([]); try { await fn(); } catch (e) { setError(e.message); setErrors(e.data?.errors ?? []); } finally { setBusy(''); } };
  const blocked = s.launchable !== undefined ? s.launchable : roster.total < 5 ? '名單要滿 5 人才能發出。' : null; // 理由由伺服器決定
  const live = s.status === 'open' || s.status === 'scheduled';

  const saveRoster = () => run('save', async () => {
    const rows = parseRosterText(text);
    if (invitees.length && !(await confirm({ title: '取代目前名單', message: `目前的 ${invitees.length} 人會換成貼上的 ${rows.length} 人。`, confirmLabel: '取代' }))) return;
    await call('/roster', 'PUT', { rows }); setText(''); setNote(`已儲存 ${rows.length} 人。`);
  });
  const launch = async () => {
    if (!(await confirm(isAdmin ? { title: '核准名單並開放發送', message: `名單共 ${roster.total} 人，結果${groupLabelOf(s)}看。核准後不能再改名單與分法。`, confirmLabel: '核准名單' }
      : { title: '鎖定名單並送審', message: `名單共 ${roster.total} 人，結果${groupLabelOf(s)}看。管理員核准後才能寄信或產生連結；送審後改名單要重新核准。`, confirmLabel: '送審' }))) return;
    run('launch', () => call('/launch', 'POST', { rosterRev: roster.rev }));
  };
  const send = async () => {
    if (!(await confirm({ title: '寄出邀請', message: `會寄給 ${sending.withEmail} 人，每人一封、一個專屬連結。寄出後連結不能補發。`, confirmLabel: '寄出' }))) return;
    run('send', async () => {
      let sent = 0; let failed = 0; let r;
      do { r = await call('/send'); sent += r.sent; failed += r.failed; setNote(`已寄出 ${sent} 封…`); } while (r.remaining && r.sent && !r.failed);
      setNote(`已寄出 ${sent} 封。${failed ? `有 ${failed} 封沒有寄成功，可以再按一次重寄。` : ''}`);
    });
  };
  const remind = async () => {
    if (!(await confirm({ title: '提醒全體', message: `會寄給收到邀請信的 ${sending.toRemind} 人，每人一封。系統不知道誰還沒填，所以已經填過的人也會收到。信裡不含連結，請對方找原本的邀請信。提醒只能寄一次。`, confirmLabel: '寄出提醒' }))) return;
    run('remind', async () => {
      let sent = 0; let failed = 0; let r;
      do { r = await call('/remind'); sent += r.sent; failed += r.failed; setNote(`已寄出 ${sent} 封提醒…`); } while (r.remaining && r.sent && !r.failed);
      setNote(`已寄出 ${sent} 封提醒。${failed ? `有 ${failed} 封沒有寄成功，可以再按一次重寄。` : ''}`);
    });
  };
  const paper = async () => {
    if (!(await confirm({ title: '產生匿名連結', message: '這些連結只會顯示這一次。離開前請先下載，並依標示的單位或層級，隨機發給同仁。', confirmLabel: '產生' }))) return;
    run('paper', async () => { const r = await call('/paper-links'); setLinks(r.links); await call('', 'GET'); });
  };
  const close = async () => {
    if (!(await confirm({ title: '提前截止', message: '截止後就看得到結果，但不能再開放填答。', confirmLabel: '截止' }))) return;
    run('close', () => call('/close'));
  };
  const removeOne = async (i) => { if (await confirm({ title: '刪除受邀者資料', message: `會從邀請名單刪除「${i.name}」。如果已經填答，匿名的答案無法找出來刪除。`, confirmLabel: '刪除', danger: true })) run(i.id, () => call(`/invitees/${i.id}`, 'DELETE')); };
  const exportOne = (i) => run(i.id, async () => save(`受邀者資料_${i.name}.json`, JSON.stringify(await call(`/invitees/${i.id}/export`, 'GET'), null, 2), 'application/json'));

  return (
    <div className="space-y-5">
      {draft && (
        <section aria-label="匯入名單" className="card">
          <h3 className="text-lg font-bold text-slate-900">1. 匯入名單</h3>
          <p className="mt-1 text-sm text-slate-600">從 Excel 複製後貼上，欄位依序是{teamOnly ? '姓名、Email、團隊' : '姓名、Email、部門、課別、層級'}。沒有 Email 可以留白，之後改用匿名連結。{teamOnly ? '不到 5 人的團隊只計入全公司，不會併入別的團隊。' : '單位不到 5 人會併入上一層，層級不到 5 人會合併。'}{s.status === 'pending' ? '名單正在等管理員核准，現在改名單要重新送審。' : ''}</p>
          <label className="mt-3 block text-sm font-medium text-slate-700">名單<textarea className="input mt-1 text-sm" rows={6} placeholder={teamOnly ? '姓名\tEmail\t團隊' : SAMPLE} value={text} onChange={(e) => setText(e.target.value)} /></label>
          <button type="button" className="btn-secondary mt-3" disabled={!text.trim() || Boolean(busy)} onClick={saveRoster}>儲存名單</button>
        </section>)}
      {data.leaders && <LeadersPanel key={`${roster.rev}:${s.status}`} data={data} busy={Boolean(busy)} run={run} call={call} setNote={setNote} />}
      {draft && (
        <section aria-label="發出" className="card">
          <h3 className="text-lg font-bold text-slate-900">2. {isAdmin ? '核准名單' : '鎖定名單並送審'}</h3>
          {!teamOnly && <fieldset className="mt-2" disabled={Boolean(busy) || Boolean(s.previousId)}><legend className="text-sm font-medium text-slate-700">結果怎麼分（發出後不能改{s.previousId ? '；複測沿用上一場' : ''}）</legend>
            <div className="flex flex-wrap gap-x-6">{Object.entries(GROUP_BY).map(([k, name]) => <label key={k} className="inline-flex min-h-[44px] items-center gap-2 text-sm text-slate-800"><input type="radio" name="groupBy" value={k} checked={s.groupBy === k} onChange={() => run('groupBy', () => call('', 'PATCH', { groupBy: k }))} />{name}</label>)}</div></fieldset>}
          {s.surveyType === 'wpv' && <WpvOptions survey={s} busy={Boolean(busy)} onSave={(b) => run('options', async () => { await call('', 'PATCH', b); setNote('已儲存。'); })} />}
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3" aria-label="名單摘要">
            <div><dt className="text-slate-600">受邀人數</dt><dd className="font-semibold text-slate-900">{roster.total} 人</dd></div>
            <div><dt className="text-slate-600">沒有 Email</dt><dd className="font-semibold text-slate-900">{roster.withoutEmail} 人</dd></div>
            <div className="min-w-0"><dt className="text-slate-600">Email 網域</dt><dd className="font-semibold text-slate-900">{roster.domains.length ? <ul className="max-h-40 overflow-y-auto">{roster.domains.map((d) => <li key={d.domain} className="break-all">{d.domain}：{d.n} 人</li>)}</ul> : '無'}</dd></div>
          </dl>
          {isAdmin && <p className="mt-3 text-sm text-slate-600">核准前請確認這些是真實的員工。不認得的網域、免費信箱，或很多人沒有 Email，都請先向客戶窗口核對：名單裡如果混入別人控制的信箱，就可能推出真人的答案。</p>}
          <p className="mt-3 text-sm text-slate-700">{!s.bankApproved ? '題庫還是草稿。管理員在調查清單頁核可後才能發出。' : blocked ? blocked : s.status === 'pending' ? (isAdmin ? '教練已經送審，等您核准。' : '已經送審，等管理員核准。核准後才能寄信或產生連結。') : isAdmin ? '可以核准。' : '可以送審。'}</p>
          <div className="mt-3 flex flex-wrap gap-3">
            {(isAdmin || s.status === 'draft') && <button type="button" className="btn-primary" disabled={!s.bankApproved || Boolean(blocked) || Boolean(busy)} onClick={launch}>{isAdmin ? '核准名單並準備發送' : '鎖定名單並送審'}</button>}
            {s.status === 'pending' && <button type="button" className="btn-secondary" disabled={Boolean(busy)} onClick={() => run('return', () => call('/return'))}>{isAdmin ? '退回修改' : '收回送審'}</button>}
          </div>
        </section>)}
      {live && (
        <section aria-label="發送" className="card">
          <h3 className="text-lg font-bold text-slate-900">發送與截止</h3>
          <p className="mt-1 text-sm text-slate-600">為了保護匿名，系統不會顯示誰填了、誰沒填。</p>
          <div className="mt-3 flex flex-wrap gap-3">
            {sending.withEmail > 0 && <button type="button" className="btn-primary" disabled={Boolean(busy) || !sending.mailConfigured} onClick={send}>{busy === 'send' ? '寄送中…' : `寄出邀請（${sending.withEmail} 人）`}</button>}
            {sending.withoutEmail > 0 && <button type="button" className="btn-secondary" disabled={Boolean(busy)} onClick={paper}>產生匿名連結（{sending.withoutEmail} 人沒有 Email）</button>}
            {s.status === 'open' && sending.toRemind > 0 && <button type="button" className="btn-secondary" disabled={Boolean(busy) || !sending.mailConfigured} onClick={remind}>{busy === 'remind' ? '寄送中…' : `提醒全體（${sending.toRemind} 人）`}</button>}
            <button type="button" className="btn-secondary" disabled={Boolean(busy)} onClick={close}>提前截止</button>
          </div>
          {(sending.withEmail > 0 || sending.toRemind > 0) && !sending.mailConfigured && <p className="mt-2 text-sm text-amber-700">寄信功能尚未設定，暫時不能寄邀請或提醒。</p>}
          <div className="mt-4 flex flex-wrap items-end gap-3"><label className="text-sm font-medium text-slate-700">截止日<input type="date" className="input mt-1" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></label><button type="button" className="btn-secondary" disabled={Boolean(busy) || endDate === s.endDate} onClick={() => run('date', async () => { await call('', 'PATCH', { endDate }); setNote('已更新截止日。'); })}>更新截止日</button></div>
        </section>)}
      {links && (
        <section aria-label="匿名連結" className="card">
          <h3 className="text-lg font-bold text-slate-900">匿名連結（{links.length} 個，只顯示這一次）</h3>
          <button type="button" className="btn-primary mt-3" onClick={() => save('匿名連結.csv', `\ufeff單位或層級,連結\r\n${links.map((l) => [l.group, l.url].map((v) => `"${String(v).replace(/^([=+\-@])/, "'$1").replaceAll('"', '""')}"`).join(',')).join('\r\n')}`, 'text/csv;charset=utf-8')}>下載連結清單</button>
          <ul className="mt-3 max-h-64 space-y-2 overflow-y-auto text-sm">{links.map((l) => <li key={l.url}><span className="block text-slate-600">{l.group}</span><span className="block break-all text-slate-900">{l.url}</span></li>)}</ul>
        </section>)}
      {note && <p role="status" className="text-sm font-semibold text-slate-800">{note}</p>}
      {error && <div role="alert" className="text-sm text-red-600"><p>{error}</p>{errors.length > 0 && <ul className="mt-1 list-disc pl-5">{errors.map((e) => <li key={e.line}>第 {e.line} 列：{e.error}</li>)}</ul>}</div>}
      <section aria-label="受邀名單" className="card">
        <h3 className="text-lg font-bold text-slate-900">受邀名單（{invitees.length} 人）</h3>
        <p className="mt-1 text-sm text-slate-600">{s.rosterPurged ? '名單已在截止 30 天後自動清除。' : '截止 30 天後自動清除。本人提出個資請求時，可以在這裡下載或刪除。'}</p>
        <ul className="mt-3 max-h-96 divide-y divide-slate-200 overflow-y-auto">{invitees.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><span className="min-w-0"><span className="font-semibold text-slate-900">{i.name}</span> <span className="break-all text-slate-600">{i.email || '沒有 Email'}</span><span className="block text-slate-600">{[i.dept, i.team, i.level].filter(Boolean).join('．') || '未填單位'}{!draft ? `．${i.sent ? '已發連結' : '尚未發連結'}` : ''}</span></span>
            <span className="flex gap-1"><button type="button" className="btn-ghost btn-sm min-h-[44px]" aria-label={`下載 ${i.name} 的資料`} disabled={Boolean(busy)} onClick={() => exportOne(i)}>下載</button><button type="button" className="btn-ghost btn-sm min-h-[44px]" aria-label={`刪除 ${i.name}`} disabled={Boolean(busy)} onClick={() => removeOne(i)}>刪除</button></span></li>))}</ul>
      </section>
    </div>);
}
