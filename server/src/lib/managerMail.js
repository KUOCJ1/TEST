import { appBaseUrl, formatTaipeiDate } from './mailer.js';

export const managerInviteLink = (code, baseUrl) => `${String(baseUrl).replace(/\/+$/, '')}/?manager=${code}`;

export function buildManagerInviteMail({ group, invite }) {
  return {
    subject: `【${group.name}】邀請您追蹤團隊成員的發展`,
    text: [
      `${invite.name} 您好：`, '',
      `${group.coachName || '授課教練'}邀請您以主管身分加入「${group.name}」，了解您負責的成員的評測進度與發展計畫。`, '',
      '請點下面的連結，登入或註冊後，閱讀並同意主管保密聲明：',
      managerInviteLink(invite.code, appBaseUrl()), '',
      `連結有效至 ${formatTaipeiDate(invite.expiresAt)}。`,
      '評測摘要要由成員本人同意後才會顯示，內容只用於員工發展。', '',
      '如果您不認識這個班級，請忽略這封信。',
    ].join('\n'),
  };
}
