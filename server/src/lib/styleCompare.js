// DISC 同事風格對照（推廣期）。
//
// 每個人有一條自己的對照連結（14 天有效、可撤銷），可以傳給整個團隊。同事點開連結（沒有帳號就自行註冊，
// 試用帳號也可以），做完 DISC 後接受，兩人就成為一組「對照」，彼此看得到對方的 DISC 風格與合作建議。
//
// 同意：發連結的人分享連結＝同意；點連結接受的人＝同意。任一方可以隨時取消，取消後雙方都看不到。
// 只分享 DISC 的主要／次要風格與四個面向的比例；不分享其他評量、不分享作答。
import { randomUUID, randomInt } from 'node:crypto';

export const COMPARE_ASSESSMENT_ID = 'disc';
export const LINK_TTL_DAYS = 14;
export const MAX_PAIRS_PER_USER = 50;
const DAY_MS = 24 * 60 * 60 * 1000;
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 10;

export const normalizeCompareCode = (raw) => (typeof raw === 'string' ? raw.trim().toUpperCase().replace(/[\s-]/g, '') : '');

function newCode(data) {
  const used = new Set((data.styleCompareLinks ?? []).map((l) => l.code));
  let code;
  do {
    code = '';
    for (let i = 0; i < CODE_LENGTH; i += 1) code += ALPHABET[randomInt(ALPHABET.length)];
  } while (used.has(code));
  return code;
}

const isActive = (link, now = Date.now()) => link && !link.revokedAt && new Date(link.expiresAt).getTime() > now;

/** 這個人最新一次 DISC 自評的風格（沒有做過回 null）。 */
export function discStyleOf(db, userId) {
  const sub = (db.data.submissions ?? [])
    .filter((s) => s.userId === userId && (s.raterType ?? 'self') === 'self' && s.assessmentId === COMPARE_ASSESSMENT_ID && s.result?.dimensions?.length)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
  if (!sub) return null;
  const dims = sub.result.dimensions.map((d) => ({
    id: d.id, name: d.name, subtitle: d.subtitle, color: d.color,
    percent: typeof d.percent === 'number' ? d.percent : 0,
    average: typeof d.average === 'number' ? d.average : 0,
  }));
  const sorted = [...dims].sort((a, b) => b.average - a.average);
  return {
    primary: sorted[0]?.id ?? null,
    secondary: sorted[1]?.id ?? null,
    profile: sub.result.level?.badge ?? null,
    dimensions: dims,
    takenAt: sub.createdAt,
  };
}

export function activeLinkOf(db, userId) {
  return (db.data.styleCompareLinks ?? []).find((l) => l.ownerId === userId && isActive(l)) ?? null;
}

/** 取得（沒有就建立）自己目前有效的對照連結。 */
export function getOrCreateLink(db, user, now = Date.now()) {
  const existing = activeLinkOf(db, user.id);
  if (existing) return existing;
  const link = {
    id: randomUUID(), code: newCode(db.data), ownerId: user.id,
    createdAt: new Date(now).toISOString(), expiresAt: new Date(now + LINK_TTL_DAYS * DAY_MS).toISOString(), revokedAt: null,
  };
  (db.data.styleCompareLinks ??= []).push(link);
  db.persist();
  return link;
}

export function revokeLink(db, userId) {
  const link = activeLinkOf(db, userId);
  if (!link) return false;
  link.revokedAt = new Date().toISOString();
  db.persist();
  return true;
}

export function findActiveLinkByCode(db, raw) {
  const code = normalizeCompareCode(raw);
  if (!code) return null;
  const link = (db.data.styleCompareLinks ?? []).find((l) => l.code === code);
  return isActive(link) ? link : null;
}

const pairOf = (db, a, b) => (db.data.styleComparePairs ?? []).find((p) => p.userIds.includes(a) && p.userIds.includes(b));
const pairCount = (db, id) => (db.data.styleComparePairs ?? []).filter((p) => p.userIds.includes(id)).length;

/**
 * 用連結建立對照。回傳 { ok:true, pair } 或 { ok:false, status, code, error }。
 * 同一組人重複接受不會重複建立。
 */
export function acceptLink(db, rawCode, user) {
  const link = findActiveLinkByCode(db, rawCode);
  if (!link) return { ok: false, status: 404, code: 'INVALID_COMPARE_LINK', error: '這個對照連結無效、已過期或已被收回，請向對方索取新的連結。' };
  if (link.ownerId === user.id) return { ok: false, status: 400, code: 'OWN_LINK', error: '這是你自己的對照連結，請把它傳給同事。' };
  const owner = db.data.users.find((u) => u.id === link.ownerId && !u.disabled && !u.deletionScheduledFor);
  if (!owner) return { ok: false, status: 404, code: 'INVALID_COMPARE_LINK', error: '這個對照連結已無法使用。' };
  if (!discStyleOf(db, user.id)) return { ok: false, status: 409, code: 'NEED_DISC', error: '先完成 DISC 行為風格評測，才能和對方比較風格。' };
  const existing = pairOf(db, owner.id, user.id);
  if (existing) return { ok: true, pair: existing, existed: true };
  if (pairCount(db, user.id) >= MAX_PAIRS_PER_USER || pairCount(db, owner.id) >= MAX_PAIRS_PER_USER) {
    return { ok: false, status: 409, code: 'TOO_MANY_PAIRS', error: `每人最多和 ${MAX_PAIRS_PER_USER} 位同事對照。` };
  }
  const pair = { id: randomUUID(), userIds: [owner.id, user.id], linkId: link.id, createdAt: new Date().toISOString() };
  (db.data.styleComparePairs ??= []).push(pair);
  db.persist();
  return { ok: true, pair };
}

/** 我的所有對照：對方的姓名與 DISC 風格（對方沒有 DISC 結果時 style 為 null）。 */
export function pairsFor(db, userId) {
  return (db.data.styleComparePairs ?? [])
    .filter((p) => p.userIds.includes(userId))
    .map((p) => {
      const otherId = p.userIds.find((id) => id !== userId);
      const other = db.data.users.find((u) => u.id === otherId);
      if (!other || other.deletionScheduledFor) return null;
      return { id: p.id, createdAt: p.createdAt, partner: { name: other.name, style: discStyleOf(db, otherId) } };
    })
    .filter(Boolean)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

export function removePair(db, pairId, userId) {
  const list = db.data.styleComparePairs ?? [];
  const pair = list.find((p) => p.id === pairId);
  if (!pair || !pair.userIds.includes(userId)) return false;
  db.data.styleComparePairs = list.filter((p) => p.id !== pairId);
  db.persist();
  return true;
}
