import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { formatDate, formatDay } from '../utils/format';

// 管理員工作台（Sprint D1）：進管理後台第一眼看到的「今天要處理什麼」。
// 只有數字與少量清單，細節在各分頁；每張卡片有一個「前往」按鈕。測試資料（A5）不計入。
// 顏色：綠＝正常、琥珀＝該留意、紅＝出錯（紅色只給錯誤）。
const TONE = {
  ok: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  warn: 'bg-amber-50 text-amber-900 ring-amber-200',
  error: 'bg-red-50 text-red-800 ring-red-200',
  info: 'bg-slate-50 text-slate-700 ring-slate-200',
};
const TONE_LABEL = { ok: '正常', warn: '請留意', error: '有問題', info: '' };

function Card({ title, tone = 'info', badge, children, actionLabel, onAction }) {
  return (
    <section aria-label={title} data-tone={tone} className="flex flex-col rounded-2xl bg-white px-4 py-4 shadow-sm ring-1 ring-slate-100">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-bold text-slate-800">{title}</h3>
        {(badge ?? TONE_LABEL[tone]) && <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${TONE[tone]}`}>{badge ?? TONE_LABEL[tone]}</span>}
      </div>
      <div className="mt-2 flex-1 text-sm text-slate-700">{children}</div>
      {onAction && (
        <button type="button" onClick={onAction} className="mt-3 min-h-[44px] self-start text-sm font-semibold text-ink-700 underline underline-offset-2">{actionLabel}</button>
      )}
    </section>
  );
}

const Big = ({ n, unit }) => <p><span className="text-3xl font-extrabold text-slate-900">{n}</span><span className="ml-1 text-slate-500">{unit}</span></p>;

export default function AdminWorkbench({ onGoto }) {
  const [w, setW] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    api.adminWorkbench().then((d) => alive && setW(d)).catch((e) => alive && setError(e.message || '載入失敗'));
    return () => { alive = false; };
  }, []);
  if (error) return <p role="alert" className="text-sm text-red-700">{error}</p>;
  if (!w) return <p className="text-sm text-slate-500">載入中…</p>;

  const { funnel, closableGroups, retestRisk = { count: 0, groups: [], minGapDays: 14 }, mail, backup, admins, ai, assessments, aiOperator = null } = w;
  // 只有敬業度待核准（或舊版伺服器沒給種類）時維持原本的名稱。
  const surveyLabel = (w.engagementPendingTypes ?? []).some((t) => t !== 'engagement') ? '匿名調查' : '敬業度調查';
  const noTwoFactor = admins.filter((a) => !a.twoFactor);

  // 備份：失敗／過期是錯誤；沒設定異地副本、還沒有紀錄是提醒。
  let backupTone = 'ok'; let backupBadge;
  if (!backup.known) { backupTone = 'warn'; backupBadge = '尚無紀錄'; }
  else if (backup.stale || backup.offsite === 'failed') backupTone = 'error';
  else if (backup.offsite !== 'ok') backupTone = 'warn';
  const mailTone = !mail.configured ? 'warn' : mail.last7d > 0 ? 'error' : 'ok';
  const aiTone = !ai.configured ? 'warn' : ai.consecutiveFailures > 0 ? 'error' : 'ok';

  return (
    <div className="space-y-4" aria-label="管理員工作台">
      <p className="text-xs text-slate-400">更新於 {formatDate(w.generatedAt)}・測試資料不計入</p>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="新名單" tone={funnel.newAccounts > 0 ? 'warn' : 'ok'} badge={funnel.newAccounts > 0 ? '待聯絡' : '都處理過了'} actionLabel="前往名單" onAction={() => onGoto('leads')}>
          <Big n={funnel.newAccounts} unit="家還沒聯絡" />
          <p className="mt-1 text-xs text-slate-500">活動名單與企業評測「同意顧問聯繫」的人，同一家公司合併計算；目前共 {funnel.total} 家。</p>
        </Card>

        <Card title="今天要聯繫" tone={funnel.dueToday > 0 ? 'warn' : 'ok'} badge={funnel.dueToday > 0 ? '有到期' : '沒有到期'} actionLabel="前往名單" onAction={() => onGoto('leads')}>
          <Big n={funnel.dueToday} unit="家到期" />
          {funnel.due.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-xs">
              {funnel.due.map((d) => <li key={`${d.company}-${d.nextContactAt}`}>{d.company}（預定 {formatDay(d.nextContactAt)}）</li>)}
            </ul>
          )}
        </Card>

        <Card title="可以結案的班" tone={closableGroups.count > 0 ? 'warn' : 'ok'} badge={closableGroups.count > 0 ? '可結案' : '沒有'} actionLabel="前往班別與發佈" onAction={() => onGoto('groups')}>
          <Big n={closableGroups.count} unit="個班" />
          {closableGroups.groups.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-xs">
              {closableGroups.groups.map((g) => <li key={g.id}>{g.name}{g.companyName ? `（${g.companyName}）` : ''}・截止後 {g.endedDaysAgo} 天</li>)}
            </ul>
          )}
          <p className="mt-1 text-xs text-slate-500">截止日過 30 天、沒有待辦的班。結案由該班教練在教練後台按「結案並封存」。</p>
        </Card>

        <Card title="前後測間隔太短的班" tone={retestRisk.count > 0 ? 'warn' : 'ok'} badge={retestRisk.count > 0 ? '要留意' : '沒有'} actionLabel="前往班別與發佈" onAction={() => onGoto('groups')}>
          <Big n={retestRisk.count} unit="個班" />
          {retestRisk.groups.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-xs">
              {retestRisk.groups.map((g) => <li key={g.id}>{g.name}{g.companyName ? `（${g.companyName}）` : ''}・{g.risky}／{g.preDone} 人</li>)}
            </ul>
          )}
          <p className="mt-1 text-xs text-slate-500">進行中的班，有人的課後複測開放日距離課前完成日不到 {retestRisk.minGapDays} 天，前後測分數變化參考價值低。只有人數，沒有名單。</p>
        </Card>

        <Card title="寄信" tone={mailTone} badge={!mail.configured ? '尚未設定' : undefined} actionLabel="前往系統狀態" onAction={() => onGoto('system')}>
          {!mail.configured ? (
            <p>尚未設定寄信（SMTP）：驗證信、提醒信、報告信都寄不出去。</p>
          ) : (
            <>
              <Big n={mail.last7d} unit="封近 7 天寄失敗" />
              {mail.last7d > 0 && <p className="mt-1 text-xs">最近一次：{formatDate(mail.lastAt)}・{mail.lastError}</p>}
            </>
          )}
        </Card>

        <Card title="資料庫備份" tone={backupTone} badge={backupBadge} actionLabel="前往系統狀態" onAction={() => onGoto('system')}>
          {!backup.known ? (
            <p>還沒有備份紀錄。部署新版後，下一次備份（每天凌晨）跑完就會出現；也可以在 VPS 上手動執行 <code>bash deploy/backup.sh</code>。</p>
          ) : (
            <>
              <p>最近一次備份：<strong>{formatDate(backup.lastBackupAt)}</strong>（{backup.ageHours} 小時前）{backup.stale && <span className="font-semibold text-red-700">・超過 26 小時沒備份</span>}</p>
              <p className="mt-1">本機保留 {backup.localCount ?? '—'} 份；異地副本：{backup.offsite === 'ok' ? <strong>已上傳</strong> : backup.offsite === 'failed' ? <strong className="text-red-700">上傳失敗</strong> : backup.offsite === 'not_configured' ? '沒有設定（建議設定，擋不住整機損毀）' : '狀態不明'}</p>
            </>
          )}
        </Card>

        <Card title="管理員帳號的兩步驟驗證" tone={noTwoFactor.length > 0 ? 'warn' : 'ok'} badge={noTwoFactor.length > 0 ? `${noTwoFactor.length} 個沒開` : '都已啟用'} actionLabel="前往用戶管理" onAction={() => onGoto('users')}>
          <ul className="space-y-0.5">
            {admins.map((a) => <li key={a.id}>{a.name}：{a.twoFactor ? '已啟用' : <strong>未啟用</strong>}</li>)}
          </ul>
          {noTwoFactor.length > 0 && <p className="mt-1 text-xs text-slate-500">在「個人設定 → 兩步驟驗證」啟用；啟用前請先確認伺服器已設定 <code>TOTP_ENC_KEY</code>。</p>}
        </Card>

        <Card title="AI 小幫手" tone={aiTone} badge={!ai.configured ? '尚未設定' : undefined} actionLabel="前往系統狀態" onAction={() => onGoto('system')}>
          {!ai.configured ? <p>尚未設定 OpenRouter 金鑰，小幫手無法回覆。</p> : ai.lastFailure ? (
            <p>最近一次失敗：{formatDate(ai.lastFailure.at)}（{ai.lastFailure.kind ?? '未知原因'}{ai.lastFailure.status ? `・HTTP ${ai.lastFailure.status}` : ''}）{ai.consecutiveFailures > 0 ? `・連續失敗 ${ai.consecutiveFailures} 次` : '・之後已恢復'}</p>
          ) : <p>最近沒有失敗紀錄。</p>}
          {ai.lastSuccess && <p className="mt-1 text-xs text-slate-500">最近一次成功：{formatDate(ai.lastSuccess.at)}</p>}
        </Card>

        {aiOperator && (aiOperator.enabled || aiOperator.pendingApprovals > 0 || aiOperator.keysExpiringSoon.length > 0) && (
          <Card
            title="AI 營運員"
            tone={aiOperator.pendingApprovals > 0 || aiOperator.keysExpiringSoon.length > 0 ? 'warn' : 'ok'}
            badge={aiOperator.pendingApprovals > 0 ? `待核准 ${aiOperator.pendingApprovals} 筆` : undefined}
            actionLabel="前往 AI 營運員"
            onAction={() => onGoto('operator')}
          >
            {aiOperator.pendingApprovals > 0 ? <Big n={aiOperator.pendingApprovals} unit="筆待核准" /> : <p>沒有待核准的項目。</p>}
            <p className="mt-1 text-xs text-slate-500">今天營運員呼叫 {aiOperator.callsToday} 次。</p>
            {aiOperator.keysExpiringSoon.map((k) => <p key={k.id} className="mt-1 font-semibold text-amber-900">金鑰「{k.name}」{k.daysLeft} 天後到期，請換新。</p>)}
          </Card>
        )}

        {w.engagementPending > 0 && (
          <Card title={surveyLabel} tone="warn" badge={`待核准 ${w.engagementPending} 場`}>
            <p>教練送出的受邀名單等您核准，核准後才會寄出邀請。</p>
            <a href="/engagement" className="tap mt-1 inline-flex items-center font-semibold underline underline-offset-2">前往{surveyLabel}</a>
          </Card>
        )}

        <Card title="題庫啟用狀態" tone="info" badge={`${assessments.enabled}／${assessments.total - assessments.retired} 啟用中`} actionLabel="前往調整" onAction={() => onGoto('analytics')}>
          <p>{assessments.enabled} 份啟用中。</p>
          <p className="mt-1 text-xs text-slate-500">啟用或停用在「各評量統計」分頁最上方，會影響全站學員。</p>
        </Card>
      </div>
    </div>
  );
}
