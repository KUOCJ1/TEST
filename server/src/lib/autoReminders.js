// 自動提醒（2026-12「學員互動機制」）：班級作答期限、做完沒設目標、360° 評分者、課後追蹤再提醒。
//
// 共同規則（見 lib/reminders.js）：每人每 7 天最多 1 則；沿用「個人設定 → 通知偏好 → 評測提醒」開關；
// 只有伺服器看得到「誰被提醒」——教練只看到班級彙總次數（groupReminderSummary），沒有名單。
// 每個提醒只挑「目前到期的最新節點」，伺服器停機後恢復不會一次補寄好幾封。
import { learningOptionsOf } from './learningOptions.js';
import { appBaseUrl, formatTaipeiDate, isMailConfigured } from './mailer.js';
import { isLineConfigured } from './line.js';
import { isGroupArchived } from './groupArchive.js';
import { hasCustomStages, stagesOf, stageStart, stageEnd } from './stages.js';
import { learnerIdsOf } from './learners.js';
import { buildStageContext, personStageDone } from './stageStatus.js';

const DAY = 86400000;
const hasChannel = () => isMailConfigured() || isLineConfigured();
// 總開關 notifyAssessment（評測提醒）＋各類細項開關（preferences.remindDeadline／remindRater）：沒設定＝開啟。
const wants = (u, key) => Boolean(u?.email) && !u.disabled && !/\.invalid$/i.test(u.email)
  && u.preferences?.notifyAssessment !== false && (!key || u.preferences?.[key] !== false);
const FOOTER = '（不想再收到這類提醒？到平台「個人設定 → 通知偏好」關閉「評測提醒」。每位學員每週最多收到一則自動提醒。）';
const logHas = (db, userId, ref) => (db.data.reminderLog ?? []).some((r) => r.userId === userId && r.ref === ref);

// ── 1. 班級作答期限 ─────────────────────────────────────
// 節點：開班後第 2 天、截止前 3 天、截止前 1 天。只提醒「還沒有這個班作答紀錄」的成員。
export function groupMoments(group) {
  const start = Date.parse(group.startDate ?? '');
  if (!Number.isFinite(start)) return [];
  const end = Date.parse(group.endDate ?? '');
  const moments = [{ key: 'start+2', at: start + 2 * DAY, kind: 'open' }];
  if (Number.isFinite(end)) {
    moments.push({ key: 'end-3', at: end - 3 * DAY, kind: 'soon' }, { key: 'end-1', at: end - DAY, kind: 'last' });
  }
  return moments.filter((m) => !Number.isFinite(end) || m.at > start + DAY).sort((a, b) => a.at - b.at);
}

function groupMail(user, group, moment) {
  const end = group.endDate ? formatTaipeiDate(group.endDate) : '';
  const opener = {
    open: `「${group.name}」已經開始了，你還沒有作答。`,
    soon: `「${group.name}」將在 ${end} 截止，你還沒有作答。`,
    last: `「${group.name}」明天（${end}）截止，你還沒有作答。`,
  }[moment.kind];
  return {
    subject: `【${group.name}】${moment.kind === 'last' ? '明天截止，' : ''}還差你的作答`,
    text: [`${user.name || '同學'} 你好：`, '', opener, '大約 10～20 分鐘，進度會自動儲存，可以分幾次完成。', '', `前往作答：${appBaseUrl()}/`, '', FOOTER].join('\n'),
  };
}

// Sprint T5：有「階段」的班，節點綁在每個階段自己的截止日（不再看班級截止日）：
// 截止前 3 天、前 1 天、逾期第 2 天各一次，只提醒「這個階段還沒完成」的受測者。
// 只有「作答型」階段（課前評測 pre、課後複測 post）走這裡；目標、評分者、會後反思、追蹤各自有自己的提醒。
// 選填階段不提醒。每個提醒只挑「目前到期的最新節點」：soon／last 只在截止前有效，逾期那封只在截止後 5 天內有效（停機後恢復不會補寄舊的）。
export const STAGE_REMINDER_TYPES = ['pre', 'post'];
export const STAGE_OVERDUE_WINDOW_DAYS = 5;
export function stageMoments(stage) {
  const start = stageStart(stage).getTime();
  const end = stageEnd(stage).getTime();
  return [
    { key: 'end-3', at: end - 3 * DAY, kind: 'soon' },
    { key: 'end-1', at: end - DAY, kind: 'last' },
    { key: 'end+2', at: end + 2 * DAY, kind: 'overdue' },
  ].filter((m) => m.kind === 'overdue' || m.at > start + DAY);
}
const momentValid = (m, stage, now) => (m.kind === 'overdue'
  ? now <= stageEnd(stage).getTime() + STAGE_OVERDUE_WINDOW_DAYS * DAY
  : now <= stageEnd(stage).getTime());

function stageMail(user, group, stage, moment) {
  const end = formatTaipeiDate(stage.endDate);
  const opener = {
    soon: `「${group.name}」的「${stage.name}」將在 ${end} 截止，你還沒有完成。`,
    last: `「${group.name}」的「${stage.name}」明天（${end}）截止，你還沒有完成。`,
    overdue: `「${group.name}」的「${stage.name}」已經過了截止日（${end}），你還沒有完成。如果還來得及，請盡快完成；有困難可以直接跟教練說。`,
  }[moment.kind];
  return {
    subject: `【${group.name}】${{ soon: '', last: '明天截止，', overdue: '已過截止日，' }[moment.kind]}還差「${stage.name}」`,
    text: [`${user.name || '同學'} 你好：`, '', opener, '大約 10～20 分鐘，進度會自動儲存，可以分幾次完成。', '', `前往作答：${appBaseUrl()}/`, '', FOOTER].join('\n'),
  };
}

async function sendStageReminders(db, group, { now, createSender }) {
  let sent = 0; let failed = 0; let deferred = 0;
  const ctx = buildStageContext(db, group);
  for (const stage of stagesOf(group)) {
    if (!STAGE_REMINDER_TYPES.includes(stage.type) || stage.optional) continue;
    const due = stageMoments(stage).filter((m) => m.at <= now && momentValid(m, stage, now));
    const moment = due[due.length - 1];
    if (!moment) continue;
    const ref = `${group.id}:stage:${stage.id}:${moment.key}`;
    const send = createSender('group-deadline');
    for (const id of learnerIdsOf(db, group)) { // X2：只提醒受測者
      const user = db.data.users.find((u) => u.id === id);
      if (!wants(user, 'remindDeadline') || logHas(db, id, ref)) continue;
      if (personStageDone(ctx, id, stage) !== false) continue; // 已完成或不適用
      const res = await send({ ...stageMail(user, group, stage, moment), to: user.email, ref });
      if (res.ok) sent += 1; else if (res.deferred) deferred += 1; else failed += 1;
    }
  }
  return { sent, failed, deferred };
}

export async function sendGroupDeadlineReminders(db, { now = Date.now(), createSender, configured = hasChannel() } = {}) {
  if (!configured) return { sent: 0, failed: 0, deferred: 0 };
  let sent = 0; let failed = 0; let deferred = 0;
  for (const group of db.data.groups ?? []) {
    if (group.autoRemind !== true || group.archivedAt) continue; // 封存班一律不寄
    if (hasCustomStages(group)) {
      const r = await sendStageReminders(db, group, { now, createSender });
      sent += r.sent; failed += r.failed; deferred += r.deferred;
      continue;
    }
    const end = Date.parse(group.endDate ?? '');
    if (Number.isFinite(end) && now > end) continue;
    const due = groupMoments(group).filter((m) => m.at <= now);
    const moment = due[due.length - 1];
    if (!moment) continue;
    const ref = `${group.id}:${moment.key}`;
    const send = createSender('group-deadline');
    const excluded = new Set(group.excludedUserIds ?? []);
    for (const id of group.memberIds ?? []) {
      if (excluded.has(id)) continue;
      const user = db.data.users.find((u) => u.id === id);
      if (!wants(user, 'remindDeadline') || user.role === 'admin' || user.role === 'coach') continue; // X2：非受測帳號不提醒
      if (logHas(db, id, ref)) continue;
      const submitted = db.data.submissions.some((s) => s.userId === id && (s.raterType ?? 'self') === 'self'
        && (s.groupId === group.id || (!s.groupId && !s.surveyGroupId && (s.assessmentId ?? 'ai-competency') === (group.assessmentId ?? 'ai-competency'))));
      if (submitted) continue;
      const res = await send({ ...groupMail(user, group, moment), to: user.email, ref });
      if (res.ok) sent += 1; else if (res.deferred) deferred += 1; else failed += 1;
    }
  }
  return { sent, failed, deferred };
}

// ── 2. 做完沒設目標 ─────────────────────────────────────
// 自評完成滿 3 天、完全沒設定過這份評量的目標、也沒被提醒過 → 提醒一次（每份作答一次）。正式帳號才有目標功能。
export const NO_GOAL_AFTER_DAYS = 3;
export const NO_GOAL_WINDOW_DAYS = 21;

export async function sendNoGoalNudges(db, { now = Date.now(), createSender, configured = hasChannel() } = {}) {
  if (!configured) return { sent: 0, failed: 0, deferred: 0 };
  let sent = 0; let failed = 0; let deferred = 0;
  const send = createSender('no-goal');
  const latest = new Map();
  for (const s of db.data.submissions ?? []) {
    if ((s.raterType ?? 'self') !== 'self' || !s.userId || s.surveyGroupId) continue;
    const key = `${s.userId}:${s.assessmentId ?? 'ai-competency'}`;
    const prev = latest.get(key);
    if (!prev || Date.parse(s.createdAt) > Date.parse(prev.createdAt)) latest.set(key, s);
  }
  for (const s of latest.values()) {
    const age = now - Date.parse(s.createdAt);
    if (!(age >= NO_GOAL_AFTER_DAYS * DAY && age <= NO_GOAL_WINDOW_DAYS * DAY)) continue;
    const user = db.data.users.find((u) => u.id === s.userId);
    if (!wants(user) || user.trial || user.role === 'admin') continue;
    if (isGroupArchived(db, s.groupId)) continue; // 封存班的作答不再提醒（學員自己的目標不受影響）
    if (!learningOptionsOf(db.data.groups?.find((g) => g.id === s.groupId)).goals) continue; // 這個班沒開放「發展目標」就不催
    const aid = s.assessmentId ?? 'ai-competency';
    if ((db.data.goals ?? []).some((g) => g.userId === user.id && (g.assessmentId ?? 'ai-competency') === aid)) continue;
    const ref = `no-goal:${s.id}`;
    if (logHas(db, user.id, ref)) continue;
    const name = db.data.assessments.find((a) => a.id === aid)?.name ?? '評測';
    const res = await send({
      to: user.email, ref,
      subject: '選一件事，讓報告變成行動',
      text: [`${user.name || '你'} 你好：`, '', `你在 ${formatTaipeiDate(s.createdAt)} 完成了「${name}」，但還沒有為自己選一件事。`, '打開報告，按「就做這件事」就完成設定，只有你自己看得到，約一分鐘。', '', `前往報告：${appBaseUrl()}/analysis/${aid}`, '', FOOTER].join('\n'),
    });
    if (res.ok) sent += 1; else if (res.deferred) deferred += 1; else failed += 1;
  }
  return { sent, failed, deferred };
}

// ── 3. 360° 評分者 ─────────────────────────────────────
// 被邀請去評別人、但還沒評：第 3 天、第 7 天各提醒一次（只提醒評分者本人）。
// 刻意不提醒受評者「還有幾位沒評」：那會讓受評者推算出誰完成了（見 routes/invites.js 的匿名設計）。
export const RATER_NUDGE_DAYS = [3, 7];

export async function sendRaterNudges(db, { now = Date.now(), createSender, configured = hasChannel() } = {}) {
  if (!configured) return { sent: 0, failed: 0, deferred: 0 };
  let sent = 0; let failed = 0; let deferred = 0;
  const send = createSender('rater-nudge');
  for (const inv of db.data.raterInvites ?? []) {
    if (inv.status === 'revoked' || inv.status === 'cancelled' || (inv.usedPhases ?? []).length > 0) continue;
    const group = (db.data.groups ?? []).find((g) => g.id === inv.groupId);
    if (!group || group.archivedAt || (group.endDate && now > Date.parse(group.endDate))) continue;
    const created = Date.parse(inv.createdAt);
    if (!Number.isFinite(created)) continue;
    const dueDays = RATER_NUDGE_DAYS.filter((d) => now >= created + d * DAY);
    const day = dueDays[dueDays.length - 1];
    if (!day) continue;
    const ref = `rater:${inv.id}:${day}`;
    const user = db.data.users.find((u) => u.id === inv.raterUserId);
    if (!wants(user, 'remindRater') || logHas(db, user.id, ref)) continue;
    const ratee = db.data.users.find((u) => u.id === inv.rateeId);
    const res = await send({
      to: user.email, ref,
      subject: `${ratee?.name ?? '同事'} 在等你的 360° 回饋`,
      text: [`${user.name || '你'} 你好：`, '', `${ratee?.name ?? '同事'} 邀請你為他／她做 360° 評測，你還沒填。`, '你的回饋會依匿名規則呈現（同類不到 3 位不會單獨顯示），約 10～15 分鐘。', '', `前往評測：${appBaseUrl()}/360`, '', FOOTER].join('\n'),
    });
    if (res.ok) sent += 1; else if (res.deferred) deferred += 1; else failed += 1;
  }
  return { sent, failed, deferred };
}
