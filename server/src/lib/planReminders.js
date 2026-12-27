import { featureOn } from './features.js';
import { activeRelation } from './managers.js';
import { classAssessmentDone } from './managerSummary.js';
import { appBaseUrl, isMailConfigured } from './mailer.js';
import { isLineConfigured } from './line.js';
import { createReminderSender } from './reminders.js';
import { planStatus, writeGate } from './plans.js';

// 主管與發展計畫的提醒（S5）。信與 LINE 都不放計畫內容、分數或追蹤紀錄，只提醒「該做什麼」。
//  手動：主管對同一人 7 天一次（跨項目、跨班合計），不佔自動提醒的每週額度。
//  自動：走 createSender（每人每週 1 則）——學員 30 天沒更新進度、主管 5 天沒處理送出的計畫。
//  即時：送出、確認、退回，屬交易型通知，不受每週上限。目標評語與回覆同樣即時，但同一份計畫、同一方 24 小時最多一則。
// 三種都看個人設定的「發展計畫與主管通知」（preferences.remindPlan）與總開關「評測提醒」。
const DAY = 86400000;
export const MANUAL_COOLDOWN_DAYS = 7;
export const MAX_MESSAGE = 200;
const FOOTER = '（不想再收到這類提醒？到平台「個人設定 → 通知偏好」關閉「發展計畫與主管通知」。）';
export const wantsPlan = (u) => Boolean(u?.email) && !u.disabled && !u.deletionScheduledFor && !/\.invalid$/i.test(u.email)
  && u.preferences?.notifyAssessment !== false && u.preferences?.remindPlan !== false;
const userOf = (db, id) => db.data.users.find((u) => u.id === id);
const mail = (user, subject, lines, path) => ({ to: user.email, subject, text: [`${user.name || '同學'} ${path === '/team' ? '您' : '你'}好：`, '', ...lines, '', `前往平台：${appBaseUrl()}${path}`, '', FOOTER].join('\n') });

const MANUAL = {
  assessment: { needed: (db, r) => !classAssessmentDone(db, r.learner.id, r.group), subject: '提醒你完成評測', line: '「{班}」的評測還沒完成。大約 10～20 分鐘，進度會自動儲存。', path: '/' },
  plan: { needed: (db, r) => ['none', 'returned'].includes(planStatus(db, r.learner.id, r.group.id)), subject: '提醒你送出個人發展計畫', line: '「{班}」的個人發展計畫還沒送出。最多 3 項，可以從你的發展目標帶入。', path: '/my-plan' },
  progress: { needed: (db, r) => planStatus(db, r.learner.id, r.group.id) === 'confirmed', subject: '提醒你更新發展計畫的進度', line: '「{班}」的發展計畫該更新進度了。請花幾分鐘勾選已經做到的行動，或寫一則追蹤紀錄。', path: '/my-plan' },
};
const fail = (status, code, error) => ({ ok: false, status, code, error });

/** 檢查並組出手動提醒；預覽與寄送共用。沒有關係時回 null（路由回 404）。 */
export function prepareManual(db, { manager, learnerId, groupId, kind, message, now = Date.now() }) {
  const rel = activeRelation(db, manager.id, learnerId, groupId);
  if (!rel) return null;
  const k = Object.hasOwn(MANUAL, kind ?? '') ? MANUAL[kind] : null;
  const note = typeof message === 'string' ? message.trim() : '';
  if (!k) return fail(400, 'VALIDATION_ERROR', '請選擇要提醒的項目');
  if (note.length > MAX_MESSAGE) return fail(400, 'VALIDATION_ERROR', `附加的話最多 ${MAX_MESSAGE} 字`);
  if (!k.needed(db, rel)) return fail(409, 'NOT_NEEDED', '成員目前不需要這項提醒');
  const last = lastManualAt(db, manager.id, learnerId);
  if (last && now - last < MANUAL_COOLDOWN_DAYS * DAY) return fail(409, 'COOLDOWN', '7 天內已經提醒過這位成員，請過幾天再提醒。');
  return { ok: true, rel, mail: mail(rel.learner, `【${rel.group.name}】${k.subject}`, [`你的主管 ${manager.name} 提醒你：`, k.line.replace('{班}', () => rel.group.name), ...(note ? ['', `主管想跟你說：${note}`] : [])], k.path) };
}
export const lastManualAt = (db, managerId, learnerId) => Math.max(0, ...(db.data.managerAssignments ?? []).filter((a) => a.managerId === managerId && a.learnerId === learnerId && a.lastRemindedAt).map((a) => Date.parse(a.lastRemindedAt)));

export async function sendManualReminder(db, { channelOptions = {}, now = Date.now(), ...input }) {
  const p = prepareManual(db, { ...input, now });
  if (!p?.ok) return p;
  const canMail = channelOptions.mailConfigured ?? isMailConfigured();
  const canLine = channelOptions.lineConfigured ?? isLineConfigured();
  if (!canMail && !canLine) return fail(503, 'CONFIG_ERROR', '尚未設定寄信服務，請直接聯絡成員。');
  if (!wantsPlan(p.rel.learner)) return fail(409, 'UNREACHABLE', '目前無法由平台提醒這位成員，請直接聯絡。');
  const { a } = p.rel;
  const before = a.lastRemindedAt;
  a.lastRemindedAt = new Date(now).toISOString(); // 先記，避免連按兩下寄出兩則；失敗再還原
  const r = await createReminderSender(db, { kind: 'manager-manual', capped: false, now, ...channelOptions })(p.mail);
  if (!r.ok) { if (before) a.lastRemindedAt = before; else delete a.lastRemindedAt; db.persist(); return fail(502, 'SEND_FAILED', '寄送失敗，請稍後再試。'); }
  db.persist();
  return { ok: true, channel: r.channel ?? 'email' };
}

/** 送出／確認／退回，以及目標評語（comment：主管寫；reply：學員回覆）的即時通知。寄信失敗不影響操作本身。 */
export async function notifyPlan(db, plan, event, channelOptions = {}) {
  const gate = writeGate(db, plan.learnerId, plan.groupId);
  if (!gate.assignment) return { ok: false };
  const learner = userOf(db, plan.learnerId);
  const manager = userOf(db, gate.assignment.managerId);
  const toManager = ['submitted', 'reply'].includes(event);
  const to = toManager ? manager : learner;
  if (!wantsPlan(to)) return { ok: false };
  if (event === 'submitted') {
    if (plan.managerNotifiedAt && Date.now() - Date.parse(plan.managerNotifiedAt) < 3600000) return { ok: false }; // 連續改了又送，1 小時內只通知一次
    plan.managerNotifiedAt = new Date().toISOString();
  }
  if (['comment', 'reply'].includes(event)) {
    const side = toManager ? 'manager' : 'learner';
    const last = plan.commentNotified?.[side];
    if (last && Date.now() - Date.parse(last) < DAY) return { ok: false };
    plan.commentNotified = { ...plan.commentNotified, [side]: new Date().toISOString() };
    const c = toManager ? mail(manager, `【${gate.group.name}】${learner.name} 回覆了您的評語`, [`${learner.name} 在個人發展計畫的目標下面回覆了您，請到平台查看。`], '/team')
      : mail(learner, `【${gate.group.name}】主管在你的發展目標寫了評語`, [`${manager.name} 在你的個人發展計畫寫了評語，請到平台查看。`], '/my-plan');
    return createReminderSender(db, { kind: 'plan-event', capped: false, ...channelOptions })(c);
  }
  const m = event === 'submitted' ? mail(manager, `【${gate.group.name}】${learner.name} 送出了發展計畫`, [`${learner.name} 送出了個人發展計畫，請您確認，或附上意見退回。`], '/team')
    : mail(learner, `【${gate.group.name}】主管${event === 'confirmed' ? '確認了' : '退回了'}你的發展計畫`, [event === 'confirmed' ? `${manager.name} 確認了你的個人發展計畫，可以開始執行了。` : `${manager.name} 對你的個人發展計畫有一些意見，請到平台查看並修改後再送出。`], '/my-plan');
  return createReminderSender(db, { kind: 'plan-event', capped: false, ...channelOptions })(m);
}

/** 排程：主管 5 天沒處理、學員 30 天沒更新。 */
export async function sendPlanReminders(db, { now = Date.now(), createSender, configured = isMailConfigured() || isLineConfigured() } = {}) {
  const out = { sent: 0, failed: 0, deferred: 0 };
  if (!configured || !featureOn('manager')) return out;
  for (const p of db.data.developmentPlans ?? []) {
    const gate = ['submitted', 'confirmed'].includes(p.status) ? writeGate(db, p.learnerId, p.groupId) : {};
    if (!gate.assignment) continue;
    let user; let message; let mark;
    if (p.status === 'submitted') {
      if (now - Date.parse(p.submittedAt) < 5 * DAY || p.decideReminded === `${p.rev}:${gate.assignment.managerId}`) continue; // 改派後，新主管要重新算
      user = userOf(db, gate.assignment.managerId);
      message = () => mail(user, `【${gate.group.name}】有一份發展計畫等您確認`, ['您負責的成員送出發展計畫已經超過 5 天。請您確認，或附上意見退回，讓成員可以開始執行。'], '/team');
      mark = () => { p.decideReminded = `${p.rev}:${gate.assignment.managerId}`; };
    } else {
      const base = Math.max(Date.parse(p.confirmedAt), Date.parse(p.lastProgressAt ?? 0) || 0, Date.parse(p.progressRemindedAt ?? 0) || 0);
      if (now - base < 30 * DAY || now > Date.parse(p.content.endDate) + 30 * DAY) continue;
      user = userOf(db, p.learnerId);
      message = () => mail(user, `【${gate.group.name}】更新一下發展計畫的進度`, ['你的個人發展計畫超過 30 天沒有更新了。勾選已經做到的行動，或寫一則追蹤紀錄，讓主管知道哪裡需要支持。'], '/my-plan');
      mark = () => { p.progressRemindedAt = new Date(now).toISOString(); };
    }
    if (!wantsPlan(user)) continue;
    const r = await createSender(p.status === 'submitted' ? 'plan-decide' : 'plan-progress')(message());
    if (r.ok) { mark(); db.persist(); out.sent += 1; } else if (r.deferred) out.deferred += 1; else out.failed += 1;
  }
  return out;
}
