import { useState } from 'react';

/** 團隊負責人設定（心理安全感盤點）：每個團隊一位，發出後不能改。 */
export default function LeadersPanel({ data, busy, run, call, setNote }) {
  const { survey: s, invitees, leaders, sending } = data; const draft = s.status === 'draft' || s.status === 'pending';
  const teams = [...invitees.reduce((m, i) => m.set(i.dept, (m.get(i.dept) ?? 0) + 1), new Map())];
  const [emails, setEmails] = useState(() => Object.fromEntries(leaders.map((l) => [l.team, l.email])));
  const gone = leaders.filter((l) => !teams.some(([t]) => t === l.team));
  const save = () => run('leaders', async () => { await call('/leaders', 'PUT', { rows: teams.map(([team]) => ({ team, email: (emails[team] ?? '').trim() })).filter((r) => r.email) }); setNote('已儲存團隊負責人。'); });
  const notify = () => run('notify', async () => { const r = await call('/leaders/notify'); setNote(`已通知 ${r.sent} 位負責人。${r.failed ? `有 ${r.failed} 封沒有寄成功，可以再按一次。` : ''}`); });
  const small = teams.filter(([, n]) => n < 5).reduce((a, [, n]) => a + n, 0); // 小團隊合計
  const waiting = leaders.filter((l) => !l.notified).length; const live = s.status === 'open' || s.status === 'scheduled';
  if (!draft && !leaders.length) return null;
  return (
    <section aria-label="團隊負責人" className="card">
      <h3 className="text-lg font-bold text-slate-900">團隊負責人（選填）</h3>
      <p className="mt-1 text-sm text-slate-600">負責人用這個 Email 登入，填記名的主管版；截止後只看得到自己團隊 5 人以上的彙總。負責人不能在成員名單裡。</p>
      {draft ? <>
        {teams.length === 0 && <p className="mt-3 text-sm text-slate-700">請先匯入名單，再設定各團隊的負責人。</p>}
        <div className="mt-3 grid gap-3 sm:grid-cols-2">{teams.map(([team, n]) => <label key={team} className="block text-sm font-medium text-slate-700">{team}（{n} 人）<input type="email" className="input mt-1" maxLength={200} placeholder="負責人的 Email" value={emails[team] ?? ''} onChange={(e) => setEmails((x) => ({ ...x, [team]: e.target.value }))} />{n < 5 && <span className="mt-1 block text-slate-600">不到 5 人：只計入全公司，負責人看不到結果。</span>}</label>)}</div>
        {small > 0 && small < 5 && teams.some(([, n]) => n >= 5) && <p className="mt-3 text-sm text-amber-700">不到 5 人的團隊合計只有 {small} 人。為了避免用相減推算出他們的答案，人數最少的另一個團隊也會一起不顯示。建議先把小團隊合併成 5 人以上，再匯入名單。</p>}
        {gone.length > 0 && <p className="mt-3 text-sm text-amber-700">名單裡已經沒有：{gone.map((l) => l.team).join('、')}。請重新儲存負責人。</p>}
        {teams.length > 0 && <button type="button" className="btn-secondary mt-3" disabled={busy} onClick={save}>儲存負責人</button>}
      </> : <>
        <ul className="mt-3 divide-y divide-slate-200 text-sm">{leaders.map((l) => <li key={l.team} className="py-2"><span className="font-semibold text-slate-900">{l.team}</span> <span className="break-all text-slate-600">{l.email}</span><span className="block text-slate-600">{l.notified ? '已通知' : '尚未通知'}．{l.submitted ? '已填主管版' : '還沒填主管版'}</span></li>)}</ul>
        {live && waiting > 0 && <button type="button" className="btn-secondary mt-3" disabled={busy || !sending.mailConfigured} onClick={notify}>通知負責人（{waiting} 位）</button>}
        {live && waiting > 0 && !sending.mailConfigured && <p className="mt-2 text-sm text-amber-700">寄信功能尚未設定，請自行告知負責人登入平台填寫。</p>}
      </>}
    </section>);
}
