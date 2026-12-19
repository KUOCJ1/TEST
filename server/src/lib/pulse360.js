// 追蹤 360°（Sprint 51，2026-12）。
//
// 課後（或上一輪之後）滿 30 天，學員可以發起一次「追蹤 360」：請評分者只針對一個構面（預設焦點構面）
// 再評一次，看別人眼中有沒有改變。規則（產品負責人 2026-12-05 決定）：
// - 每位學員每份評量 30 天最多一次；同一時間只能有一份進行中。
// - 評分者由學員挑選：預設帶入上一輪評過他的人，可以取消或改加同班成員（3–15 位）。
// - 匿名門檻與 360° 報告相同（planVisibility）：他評合計 < 3 位不給任何分數；某類 < 3 位不單獨呈現。
//   另外，結果要等「全部回覆或截止」才顯示，避免學員從每一筆回覆前後的平均變化推出是誰。
// - 學員本人、班級教練與管理員看得到彙總結果；任何人都看不到個別回覆。
//
// 題目（構面的題號與反向題）由前端依題庫設定送來：伺服器部署時不帶前端的題庫檔。
// 學員只能影響自己的追蹤，所以不會傷到別人的資料；伺服器仍檢查格式與數量。
import { randomUUID } from 'node:crypto';
import { planVisibility, OTHER_TYPES } from './raterComments.js';
import { isMailConfigured, sendMail, appBaseUrl, formatTaipeiDate } from './mailer.js';
import { isLineConfigured } from './line.js';
import { isGroupArchived } from './groupArchive.js';
import { isRetiredAssessment } from './retired.js';
import { MIN_GROUP } from './privacyThreshold.js';

export const PULSE_ASSESSMENTS = new Set(['leadership-9d', 'leadership-360-70']);
// PULSE_INTERVAL_DAYS 環境變數只給 E2E 用（不能等 30 天），正式環境不要設。
const envInterval = Number.parseInt(process.env.PULSE_INTERVAL_DAYS ?? '', 10);
export const PULSE_INTERVAL_DAYS = Number.isInteger(envInterval) && envInterval >= 0 ? envInterval : 30;
export const PULSE_OPEN_DAYS = 14;
export const PULSE_REMIND_AFTER_DAYS = 7;
export const MIN_PULSE_RATERS = MIN_GROUP;
export const MAX_PULSE_RATERS = 15;
export const MAX_PULSE_ITEMS = 20;
export const CHANGE_OPTIONS = ['better', 'slightly', 'same', 'worse'];

const DAY = 24 * 60 * 60 * 1000;
const isSelf = (s) => (s.raterType ?? 'self') === 'self';
const rateeOf = (s) => s.rateeId ?? s.userId;
const round2 = (n) => Math.round(n * 100) / 100;
const avg = (xs) => (xs.length ? round2(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

export const isPulseClosed = (p, now = Date.now()) => p.status === 'cancelled' || new Date(p.closesAt).getTime() <= now;
const responsesOf = (db, pulseId) => (db.data.pulseResponses ?? []).filter((r) => r.pulseId === pulseId);

/** 同時包含兩人、使用這份評量的班級。 */
function sharedGroup(db, assessmentId, a, b) {
  return (db.data.groups ?? []).find((g) => !g.archivedAt && (g.assessmentId ?? 'ai-competency') === assessmentId
    && (g.memberIds ?? []).includes(a) && (g.memberIds ?? []).includes(b));
}

/** 上一輪 360° 每位評分者（類型＋帳號）最新的一份他評。 */
function latestOtherRatings(db, rateeId, assessmentId) {
  const map = new Map();
  for (const s of db.data.submissions ?? []) {
    if (rateeOf(s) !== rateeId || s.assessmentId !== assessmentId || isSelf(s) || !OTHER_TYPES.includes(s.raterType)) continue;
    const key = `${s.raterType}|${s.userId}`;
    const cur = map.get(key);
    if (!cur || new Date(s.createdAt) >= new Date(cur.createdAt)) map.set(key, s);
  }
  return [...map.values()];
}

/** 上一輪他評在某構面的平均（套匿名門檻；不足時回 null）。 */
export function baselineFor(db, rateeId, assessmentId, dimensionId) {
  const rows = latestOtherRatings(db, rateeId, assessmentId)
    .map((s) => ({ type: s.raterType, v: s.result?.dimensions?.find((d) => d.id === dimensionId)?.average }))
    .filter((r) => typeof r.v === 'number');
  const counts = Object.fromEntries(OTHER_TYPES.map((t) => [t, rows.filter((r) => r.type === t).length]));
  if (planVisibility(counts).othersSuppressed || rows.length === 0) return null;
  return { average: avg(rows.map((r) => r.v)), count: rows.length };
}

/** 學員可不可以發起追蹤，以及預設帶入的評分者。 */
export function pulseEligibility(db, user, assessmentId, now = Date.now()) {
  const base = { assessmentId, eligible: false, nextAvailableAt: null, reason: null, suggestedRaters: [], candidates: [] };
  if (!PULSE_ASSESSMENTS.has(assessmentId)) return { ...base, reason: 'NOT_SUPPORTED' };
  if (user.trial) return { ...base, reason: 'TRIAL' };
  const groups = (db.data.groups ?? []).filter((g) => !g.archivedAt && (g.assessmentId ?? 'ai-competency') === assessmentId && (g.memberIds ?? []).includes(user.id));
  if (groups.length === 0) return { ...base, reason: 'NO_GROUP' };
  const selfAt = (db.data.submissions ?? [])
    .filter((s) => s.userId === user.id && isSelf(s) && s.assessmentId === assessmentId)
    .map((s) => new Date(s.createdAt).getTime());
  if (selfAt.length === 0) return { ...base, reason: 'NO_SELF' };
  const mine = (db.data.pulseChecks ?? []).filter((p) => p.rateeId === user.id && p.assessmentId === assessmentId);
  if (mine.some((p) => !isPulseClosed(p, now))) return { ...base, reason: 'OPEN' };
  const lastStart = Math.max(0, ...mine.filter((p) => p.status !== 'cancelled').map((p) => new Date(p.createdAt).getTime()));
  const from = Math.max(Math.max(...selfAt), lastStart);
  const nextAvailableAt = new Date(from + PULSE_INTERVAL_DAYS * DAY).toISOString();

  const usable = (u) => u && !u.disabled && u.role !== 'admin' && u.id !== user.id && !u.deletionScheduledFor;
  const userById = (id) => db.data.users.find((u) => u.id === id);
  const suggested = [];
  for (const s of latestOtherRatings(db, user.id, assessmentId)) {
    const u = userById(s.userId);
    if (!usable(u) || !sharedGroup(db, assessmentId, user.id, u.id) || suggested.some((r) => r.userId === u.id)) continue;
    suggested.push({ userId: u.id, name: u.name, raterType: s.raterType });
  }
  const memberIds = [...new Set(groups.flatMap((g) => g.memberIds ?? []))];
  const candidates = memberIds.map(userById).filter(usable).map((u) => ({ userId: u.id, name: u.name }));
  return {
    ...base,
    eligible: now >= from + PULSE_INTERVAL_DAYS * DAY,
    reason: now >= from + PULSE_INTERVAL_DAYS * DAY ? null : 'TOO_SOON',
    nextAvailableAt,
    suggestedRaters: suggested,
    candidates,
  };
}

function sanitizeItems(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_PULSE_ITEMS) return null;
  const out = [];
  for (const it of items) {
    if (!it || typeof it.id !== 'string' || !/^[\w-]{1,40}$/.test(it.id)) return null;
    if (out.some((x) => x.id === it.id)) return null;
    out.push({ id: it.id, reversed: it.reversed === true });
  }
  return out;
}

/** 發起追蹤。回傳 { ok, pulse } 或 { ok:false, status, code, error }。 */
export function createPulse(db, user, body, now = Date.now()) {
  const { assessmentId, dimensionId, dimensionName } = body ?? {};
  const elig = pulseEligibility(db, user, assessmentId, now);
  if (!elig.eligible) {
    const msg = {
      NOT_SUPPORTED: '這份評量沒有追蹤 360°', TRIAL: '試用帳號未開放', NO_GROUP: '要先加入使用這份評量的班級',
      NO_SELF: '要先完成自評', OPEN: '已經有一份進行中的追蹤', TOO_SOON: `上一次評量或追蹤後滿 ${PULSE_INTERVAL_DAYS} 天才能發起`,
    }[elig.reason] ?? '目前無法發起';
    return { ok: false, status: elig.reason === 'TRIAL' ? 403 : 409, code: elig.reason, error: msg };
  }
  if (typeof dimensionId !== 'string' || !dimensionId || typeof dimensionName !== 'string' || !dimensionName.trim()) {
    return { ok: false, status: 400, code: 'INVALID_DIMENSION', error: '請選擇要追蹤的構面' };
  }
  const items = sanitizeItems(body.items);
  if (!items) return { ok: false, status: 400, code: 'INVALID_ITEMS', error: '題目格式不正確' };
  const raters = [];
  for (const r of Array.isArray(body.raters) ? body.raters : []) {
    if (!r || typeof r.userId !== 'string' || !OTHER_TYPES.includes(r.raterType)) {
      return { ok: false, status: 400, code: 'INVALID_RATER', error: '請替每位評分者選擇身分（主管／同儕／部屬）' };
    }
    if (raters.some((x) => x.userId === r.userId)) continue;
    if (!elig.candidates.some((c) => c.userId === r.userId)) {
      return { ok: false, status: 400, code: 'INVALID_RATER', error: '評分者必須是同班成員' };
    }
    raters.push({ userId: r.userId, raterType: r.raterType });
  }
  if (raters.length < MIN_PULSE_RATERS || raters.length > MAX_PULSE_RATERS) {
    return { ok: false, status: 400, code: 'RATER_COUNT', error: `請選 ${MIN_PULSE_RATERS}–${MAX_PULSE_RATERS} 位評分者（少於 ${MIN_PULSE_RATERS} 位時結果不會顯示）` };
  }
  const group = sharedGroup(db, assessmentId, user.id, raters[0].userId)
    ?? (db.data.groups ?? []).find((g) => !g.archivedAt && (g.assessmentId ?? 'ai-competency') === assessmentId && (g.memberIds ?? []).includes(user.id));
  const pulse = {
    id: randomUUID(),
    rateeId: user.id,
    assessmentId,
    groupId: group?.id ?? null,
    dimensionId,
    dimensionName: dimensionName.trim().slice(0, 40),
    items,
    raters,
    baseline: baselineFor(db, user.id, assessmentId, dimensionId),
    createdAt: new Date(now).toISOString(),
    closesAt: new Date(now + PULSE_OPEN_DAYS * DAY).toISOString(),
    status: 'open',
  };
  (db.data.pulseChecks ??= []).push(pulse);
  db.persist();
  return { ok: true, pulse };
}

/** 學員撤回進行中的追蹤（已有回覆的也可以撤回；回覆一併刪除，不顯示結果）。 */
export function cancelPulse(db, pulseId, userId, now = Date.now()) {
  const p = (db.data.pulseChecks ?? []).find((x) => x.id === pulseId && x.rateeId === userId);
  if (!p || isPulseClosed(p, now)) return false;
  p.status = 'cancelled';
  p.cancelledAt = new Date(now).toISOString();
  db.data.pulseResponses = (db.data.pulseResponses ?? []).filter((r) => r.pulseId !== p.id);
  db.persist();
  return true;
}

/** 我被請求回覆、還沒回覆的追蹤。 */
export function pulsesToRate(db, userId, now = Date.now()) {
  const userName = (id) => db.data.users.find((u) => u.id === id)?.name ?? '（已移除）';
  return (db.data.pulseChecks ?? [])
    .filter((p) => !isPulseClosed(p, now) && p.raters.some((r) => r.userId === userId)
      && !responsesOf(db, p.id).some((r) => r.raterUserId === userId))
    .map((p) => ({
      id: p.id, assessmentId: p.assessmentId, rateeName: userName(p.rateeId), dimensionId: p.dimensionId,
      dimensionName: p.dimensionName, itemIds: p.items.map((i) => i.id),
      raterType: p.raters.find((r) => r.userId === userId).raterType, closesAt: p.closesAt,
    }));
}

/** 評分者回覆。 */
export function submitPulseResponse(db, pulseId, user, body, now = Date.now()) {
  const p = (db.data.pulseChecks ?? []).find((x) => x.id === pulseId);
  const rater = p?.raters.find((r) => r.userId === user.id);
  if (!p || !rater) return { ok: false, status: 404, code: 'NOT_FOUND', error: '找不到這份追蹤評分' };
  if (isPulseClosed(p, now)) return { ok: false, status: 409, code: 'CLOSED', error: '這份追蹤評分已截止' };
  if (responsesOf(db, p.id).some((r) => r.raterUserId === user.id)) return { ok: false, status: 409, code: 'ALREADY_SUBMITTED', error: '已經回覆過了' };
  const answers = {};
  for (const it of p.items) {
    const v = body?.answers?.[it.id];
    if (!Number.isInteger(v) || v < 1 || v > 5) return { ok: false, status: 400, code: 'INVALID_ANSWERS', error: '每一題都要回答（1–5）' };
    answers[it.id] = v;
  }
  const change = CHANGE_OPTIONS.includes(body?.change) ? body.change : null;
  const average = avg(p.items.map((it) => (it.reversed ? 6 - answers[it.id] : answers[it.id])));
  const row = {
    id: randomUUID(), pulseId: p.id, rateeId: p.rateeId, assessmentId: p.assessmentId,
    raterUserId: user.id, raterType: rater.raterType, answers, change, average, createdAt: new Date(now).toISOString(),
  };
  (db.data.pulseResponses ??= []).push(row);
  db.persist();
  return { ok: true };
}

/**
 * 一份追蹤的彙總（學員本人、教練、管理員看的都是這一份）。
 * 結果只在「全部回覆或截止」後、且他評合計 ≥ 3 位時給分數；不回傳任何個別回覆或誰回覆了。
 */
export function pulseSummary(db, p, now = Date.now()) {
  const rows = responsesOf(db, p.id);
  const userName = (id) => db.data.users.find((u) => u.id === id)?.name ?? '（已移除）';
  const closed = isPulseClosed(p, now);
  const complete = closed || rows.length >= p.raters.length;
  const out = {
    id: p.id, assessmentId: p.assessmentId, dimensionId: p.dimensionId, dimensionName: p.dimensionName,
    status: p.status === 'cancelled' ? 'cancelled' : complete ? 'done' : 'open',
    createdAt: p.createdAt, closesAt: p.closesAt, raterCount: p.raters.length, respondedCount: rows.length,
    raters: p.raters.map((r) => ({ name: userName(r.userId), raterType: r.raterType })),
    baseline: p.baseline ?? null, result: null, suppressed: false,
  };
  if (p.status === 'cancelled' || !complete) return out;
  const counts = Object.fromEntries(OTHER_TYPES.map((t) => [t, rows.filter((r) => r.raterType === t).length]));
  const { shownTypes, othersSuppressed } = planVisibility(counts);
  if (othersSuppressed || rows.length === 0) return { ...out, suppressed: true };
  const overall = avg(rows.map((r) => r.average));
  out.result = {
    average: overall,
    delta: out.baseline ? round2(overall - out.baseline.average) : null,
    byType: shownTypes.map((t) => ({ type: t, count: counts[t], average: avg(rows.filter((r) => r.raterType === t).map((r) => r.average)) })),
    items: p.items.map((it) => ({ id: it.id, average: avg(rows.map((r) => (it.reversed ? 6 - r.answers[it.id] : r.answers[it.id]))) })),
    change: Object.fromEntries(CHANGE_OPTIONS.map((c) => [c, rows.filter((r) => r.change === c).length])),
  };
  return out;
}

/** 某位學員某份評量的所有追蹤（新的在前）。 */
export function pulsesFor(db, rateeId, assessmentId, now = Date.now()) {
  return (db.data.pulseChecks ?? [])
    .filter((p) => p.rateeId === rateeId && (!assessmentId || p.assessmentId === assessmentId) && p.status !== 'cancelled')
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map((p) => pulseSummary(db, p, now));
}

// ── 寄信 ─────────────────────────────────────────────────────
const ratingLink = (p) => `${appBaseUrl()}/?pulse=${p.id}`;

function invitationText(p, ratee, rater, reminder) {
  return [
    `${rater.name || '你'} 你好：`,
    '',
    reminder
      ? `提醒你：${ratee.name} 邀請你做的追蹤評分還沒填，${formatTaipeiDate(p.closesAt)} 截止。`
      : `${ratee.name} 在一個月前請大家給過回饋，這段時間他在「${p.dimensionName}」上刻意練習。想請你花 2 分鐘再評一次，看看有沒有改變。`,
    '只有幾題，評分以匿名彙總呈現：要 3 位以上回覆才會顯示結果，對方看不到是誰填的、填了什麼。',
    '',
    `開始評分：${ratingLink(p)}`,
    '',
    `截止日：${formatTaipeiDate(p.closesAt)}`,
  ].join('\n');
}

/** 發起時寄給每位評分者（沒設定 SMTP 時略過，評分者仍會在平台的 360° 頁看到）。 */
export async function sendPulseInvitations(db, p, { send = sendMail, configured = isMailConfigured(), now = Date.now() } = {}) {
  if (!configured) return { sent: 0, failed: 0 };
  const ratee = db.data.users.find((u) => u.id === p.rateeId);
  let sent = 0; let failed = 0;
  for (const r of p.raters) {
    const u = db.data.users.find((x) => x.id === r.userId);
    if (!u?.email || u.disabled || r.notifiedAt) continue;
    const res = await send({ to: u.email, subject: `${ratee?.name ?? '同事'} 想請你花 2 分鐘做追蹤評分`, text: invitationText(p, ratee ?? {}, u, false) });
    if (res?.ok === false) { failed += 1; continue; }
    r.notifiedAt = new Date(now).toISOString();
    sent += 1;
  }
  db.persist();
  return { sent, failed };
}

const hasChannel = () => isMailConfigured() || isLineConfigured();
// 與 autoReminders.js 相同：總開關「評測提醒」＋細項開關（沒設定＝開啟）。
const wants = (u, key) => Boolean(u?.email) && !u.disabled && !/\.invalid$/i.test(u.email)
  && u.preferences?.notifyAssessment !== false && (!key || u.preferences?.[key] !== false);
const FOOTER = '（不想再收到這類提醒？到平台「個人設定 → 通知偏好」關閉「評測提醒」。每位學員每週最多收到一則自動提醒。）';

/**
 * 排程（提醒中樞，每週上限）：發起滿 7 天還沒回覆的評分者提醒一次（沿用「360° 評分」細項開關）。
 * @param {{now?:number, createSender:Function, configured?:boolean}} opts
 */
export async function sendPulseRaterReminders(db, { now = Date.now(), createSender, configured = hasChannel() } = {}) {
  if (!configured) return { sent: 0, failed: 0, deferred: 0 };
  const send = createSender('pulse-rater-reminder');
  let sent = 0; let failed = 0; let deferred = 0;
  for (const p of db.data.pulseChecks ?? []) {
    if (isPulseClosed(p, now) || now - new Date(p.createdAt).getTime() < PULSE_REMIND_AFTER_DAYS * DAY) continue;
    if (isGroupArchived(db, p.groupId) || isRetiredAssessment(db, p.assessmentId)) continue; // 封存班／已下架題庫：不再提醒評分者
    const ratee = db.data.users.find((u) => u.id === p.rateeId);
    const done = new Set(responsesOf(db, p.id).map((r) => r.raterUserId));
    for (const r of p.raters) {
      if (done.has(r.userId) || r.remindedAt) continue;
      const u = db.data.users.find((x) => x.id === r.userId);
      if (!wants(u, 'remindRater')) continue;
      const res = await send({ to: u.email, ref: `pulse:${p.id}`, subject: `提醒：${ratee?.name ?? '同事'} 的追蹤評分即將截止`, text: `${invitationText(p, ratee ?? {}, u, true)}\n\n${FOOTER}` });
      if (res?.ok) { r.remindedAt = new Date(now).toISOString(); sent += 1; } else if (res?.deferred) deferred += 1; else failed += 1;
    }
  }
  if (sent) db.persist();
  return { sent, failed, deferred };
}

/**
 * 排程（提醒中樞，每週上限）：上一輪 360° 他評達匿名門檻、滿 30 天可以發起追蹤時，提醒學員一次。
 */
export async function sendPulseNudges(db, { now = Date.now(), createSender, configured = hasChannel() } = {}) {
  if (!configured) return { sent: 0, failed: 0, deferred: 0 };
  const send = createSender('pulse-nudge');
  let sent = 0; let failed = 0; let deferred = 0;
  for (const user of db.data.users ?? []) {
    if (user.trial || !wants(user)) continue;
    for (const assessmentId of PULSE_ASSESSMENTS) {
      if (isRetiredAssessment(db, assessmentId)) continue;
      const elig = pulseEligibility(db, user, assessmentId, now);
      if (!elig.eligible || !elig.suggestedRaters.length) continue;
      const key = `${assessmentId}:${elig.nextAvailableAt}`;
      if ((user.pulseNudges ?? []).includes(key)) continue;
      if (latestOtherRatings(db, user.id, assessmentId).length < MIN_PULSE_RATERS) continue;
      const res = await send({
        to: user.email,
        ref: `pulse-nudge:${key}`,
        subject: '一個月了：看看別人眼中的你有沒有改變',
        text: [
          `${user.name || '你'} 你好：`,
          '',
          `距離上一次 360° 已經滿 ${PULSE_INTERVAL_DAYS} 天。現在可以發起一次「追蹤 360°」：請上次的評分者只針對一個構面再評幾題，看看這段時間的練習有沒有被看見。`,
          '',
          `前往平台：${appBaseUrl()}/360`,
          '',
          FOOTER,
        ].join('\n'),
      });
      if (res?.ok) { (user.pulseNudges ??= []).push(key); sent += 1; } else if (res?.deferred) deferred += 1; else failed += 1;
    }
  }
  if (sent) db.persist();
  return { sent, failed, deferred };
}
