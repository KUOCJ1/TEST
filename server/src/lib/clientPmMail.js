import { appBaseUrl, formatTaipeiDate, isMailConfigured } from './mailer.js';
import { inviteLink } from './memberInvites.js';
import { isLineConfigured } from './line.js';
import { featureOn } from './features.js';
import { displayName, isVisible, livePms, NOTICE_DAYS, openRowsOf, progressOf, relationsFor } from './clientPms.js';

export const clientInviteLink = (code) => `${appBaseUrl()}/?client=${code}`;

export function buildClientInviteMail({ project, invite, coachName }) {
  return {
    subject: `【${project.name}】邀請您查看課程完成進度`,
    text: [
      `${invite.name} 您好：`, '',
      `${coachName || '授課教練'}邀請您擔任「${project.name}」的客戶窗口，可以查看各班的完成進度，並提醒還沒完成的同仁。`, '',
      '請點下面的連結，登入或註冊後，閱讀並同意保密聲明：', clientInviteLink(invite.code), '',
      `連結有效至 ${formatTaipeiDate(invite.expiresAt)}。`,
      `班級開放後，我們會先告知學員，滿 ${NOTICE_DAYS} 天您才看得到名單。您看不到任何人的分數與作答。`, '',
      '如果您不認識這個專案，請忽略這封信。',
    ].join('\n'),
  };
}

const noticeLine = (names) => `你公司的窗口（${names.join('、')}）看得到你是否完成，看不到你的分數與作答。`;
/** 開放班級給窗口時，先寄給全班的告知信（必要通知，關閉評測提醒的人也會收到）。 */
export function buildNoticeMail({ group, pmName, name }) {
  return {
    subject: `【${group.name}】貴公司窗口將看得到完成進度`,
    text: [
      `${name || '同學'} 你好：`, '',
      `從 ${formatTaipeiDate(Date.now() + NOTICE_DAYS * 86400000)} 起，${noticeLine([pmName])}`, '',
      '窗口看得到：你的姓名、Email、是否加入、是否完成這個班的主要評量、最後一次提醒的日期。',
      '窗口看不到：你的分數、作答內容、完成的日期時間、360° 評分、問卷、發展目標與發展計畫、教練會談、和 AI 小幫手的對話。',
      ...(featureOn('clientPmManage') ? ['課程結束後，教練可以把全班的彙總報告給窗口（3 人以上的平均，沒有任何人的姓名與個人分數）。'] : []),
      '窗口已同意：完成狀態只用於課程推動，不作考績或人事決定。', '',
      `有疑問請聯絡${group.coachName ? `教練 ${group.coachName}` : '你的教練'}。`,
      `登入後可以在「我的評量」和「個人設定」查看目前有哪些窗口：${appBaseUrl()}/`,
    ].join('\n'),
  };
}
/** 還沒加入的人：開放之後寄的邀請信要加這一段（自訂內文也要加）。 */
export const withClientNotice = (mail, names) => (names.length ? { ...mail, text: `${mail.text}\n\n${noticeLine(names)}` } : mail);

/** 窗口催辦的固定範本：窗口不能改寫。預覽時 inviteCode 不給，避免窗口拿到別人的專屬連結。 */
export function buildClientRemindMail({ group, phase, pmName, name, link }) {
  return {
    subject: `【${group.name}】${phase === 'post' ? '課後' : '課前'}評測提醒`,
    text: [
      `${name || '同學'} 你好：`, '',
      `你參加的「${group.name}」${phase === 'post' ? '課後' : '課前'}評測還沒完成，${group.endDate ? `請在 ${formatTaipeiDate(group.endDate)} 前完成` : '請找時間完成'}。`, '',
      `作答連結：${link}`, '',
      `這封信由評測平台代貴公司窗口 ${pmName} 寄出。窗口只看得到你是否完成，看不到你的分數與作答。`,
      '不想收到這類信，可以到「個人設定 → 通知偏好」關閉「評測提醒」。已經完成的話，請忽略這封信。',
    ].join('\n'),
  };
}
export const linkFor = (db, person) => {
  const inv = person.who.inviteId && (db.data.memberInvites ?? []).find((i) => i.id === person.who.inviteId);
  return inv ? inviteLink(inv.code, appBaseUrl()) : `${appBaseUrl()}/`;
};
export const PREVIEW_LINK = '（寄出時自動帶入每個人的連結）';

/** 每週一（台灣時間 8 點後）寄各班進度摘要給窗口：只有人數與期限，不列姓名與分數。過期、還沒開始、封存的班不寄。 */
export async function sendClientDigests(db, { now = Date.now(), createSender, configured = isMailConfigured() || isLineConfigured() } = {}) {
  const out = { sent: 0, failed: 0, deferred: 0 };
  const tw = new Date(now + 8 * 3600000);
  if (!configured || !featureOn('clientPm') || tw.getUTCDay() !== 1 || tw.getUTCHours() < 8) return out;
  const week = tw.toISOString().slice(0, 10);
  const send = createSender('client-digest', { capped: false }); // 不佔、也不受每週提醒額度影響
  for (const pm of livePms(db)) {
    const user = db.data.users.find((u) => u.id === pm.userId);
    if (pm.digestOff || pm.lastDigestWeek === week || !relationsFor(db, user).includes(pm)) continue;
    const list = openRowsOf(db, pm).filter((x) => isVisible(x.row, now)).map((x) => progressOf(db, pm, x.group, now).group).filter((g) => g.open);
    if (!list.length) continue;
    const project = db.data.projects.find((p) => p.id === pm.projectId);
    const r = await send({
      to: user.email, subject: `【${project.name}】本週完成進度`,
      text: [
        `${displayName(db, pm)} 您好：`, '', `「${project.name}」各班目前的進度：`, '',
        ...list.map((g) => `・${g.name}（${g.phase === 'post' ? '課後' : '課前'}）：完成 ${g.completed}／${g.total} 人，還有 ${g.total - g.completed} 人未完成${g.endDate ? `，期限 ${formatTaipeiDate(g.endDate)}` : ''}`), '',
        `查看名單與提醒未完成的同仁：${appBaseUrl()}/client-progress`, '',
        '不想再收到每週摘要，請在「專案進度」頁面關閉「每週一寄進度摘要」。',
      ].join('\n'),
    });
    if (r.ok) { out.sent += 1; pm.lastDigestWeek = week; db.persist(); } else out.failed += 1;
  }
  return out;
}
