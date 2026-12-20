// AI 營運員「需確認」類操作的核准佇列（docs/AI_OPERATOR_API.md 第 5 節）。
//
// 營運員呼叫 B 級端點只會建立一筆待核准紀錄（202）；真正執行只發生在管理員於後台按「核准」的那一刻，
// 核准端點掛在 /api/admin、只認管理員 cookie，金鑰打不到。
// - 內容快照（payload）建立後不能改，另存雜湊；核准時重新驗雜湊，不符就不執行。
// - 核准時重新檢查前提（班級是否已封存、學員是否仍在班上…），不成立就不執行並說明原因。
// - 狀態轉換是同步完成的（pending → running），所以同一筆不可能被核准兩次。
// - 7 天沒核准自動過期。
import { createHash, randomUUID } from 'node:crypto';
import { APPROVAL_TTL_DAYS } from './aiOperator.js';
import { isArchived } from './groupArchive.js';
import { isLearnerAccount } from './learners.js';
import { OPERATOR_USER_ID, operatorUser } from './operatorDispatch.js';
import { auditLog } from './helpers.js';

const DAY = 86400000;
export const APPROVAL_KEEP_DAYS = 90;
const MAX_IDS = 50;

// 穩定的 JSON（鍵排序），算雜湊用。
function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
export const payloadHash = (kind, payload) => createHash('sha256').update(`${kind}\n${canonical(payload)}`).digest('hex');

const groupOf = (db, id) => (db.data.groups ?? []).find((g) => g.id === id);
const fail = (message, code = 'PRECONDITION_FAILED') => ({ ok: false, code, message });
const ok = { ok: true };
const NOTIFY_TYPES = {
  remind: { path: '/groups/:id/remind', label: '催交信（尚未完成者）' },
  'remind-goals': { path: '/groups/:id/remind-goals', label: '設定發展目標提醒' },
  'remind-raters': { path: '/groups/:id/remind-raters', label: '提醒評分者完成他評' },
  'invite-members': { path: '/groups/:id/member-invites/send', label: '成員邀請信' },
};
export const NOTIFY_TYPE_IDS = Object.keys(NOTIFY_TYPES);

function groupGuard(db, groupId) {
  const g = groupOf(db, groupId);
  if (!g) return [null, fail('找不到這個班級', 'NOT_FOUND')];
  if (isArchived(g)) return [null, fail('這個班級已封存，不能再變更', 'GROUP_ARCHIVED')];
  return [g, ok];
}

/**
 * 每一種需確認的操作：validate（建立與核准時都跑）、describe（給管理員看的白話說明，不含個資）、run（執行）。
 * run 的 d 是 dispatch：d.coach／d.admin／d.company(method, path, args) → { status, body }。
 */
export const KINDS = {
  'group.members': {
    label: '學員加入或移出班級',
    validate(db, p) {
      const [g, r] = groupGuard(db, p.groupId); if (!r.ok) return r;
      const add = p.add ?? []; const remove = p.remove ?? [];
      if (!add.length && !remove.length) return fail('沒有要加入或移出的學員', 'EMPTY');
      for (const id of add) {
        if (!isLearnerAccount(db.data.users.find((u) => u.id === id))) return fail('要加入的學員不存在、已停用，或不是受測者帳號', 'BAD_MEMBER');
      }
      for (const id of remove) {
        if (!(g.memberIds ?? []).includes(id)) return fail('要移出的學員已經不在這個班上', 'NOT_IN_GROUP');
      }
      return ok;
    },
    describe: (db, p) => `班級「${groupOf(db, p.groupId)?.name ?? '?'}」：加入 ${p.add?.length ?? 0} 位、移出 ${p.remove?.length ?? 0} 位學員`,
    async run(db, p, d, ctx) {
      const g = groupOf(db, p.groupId);
      const next = [...new Set([...(g.memberIds ?? []).filter((id) => !(p.remove ?? []).includes(id)), ...(p.add ?? [])])];
      return d.coach('PUT', '/groups/:id', { ...ctx, params: { id: p.groupId }, body: { memberIds: next } });
    },
  },
  'user.disable': {
    label: '停用帳號',
    validate(db, p) {
      const u = db.data.users.find((x) => x.id === p.userId);
      if (!u) return fail('找不到這個帳號', 'NOT_FOUND');
      if (u.role === 'admin') return fail('管理員帳號不能由營運員停用', 'FORBIDDEN_TARGET');
      if (u.disabled) return fail('這個帳號已經是停用狀態', 'ALREADY_DISABLED');
      return ok;
    },
    describe: (db, p) => `停用帳號「${db.data.users.find((x) => x.id === p.userId)?.name ?? '?'}」`,
    run: (db, p, d, ctx) => d.admin('PATCH', '/users/:id/disabled', { ...ctx, params: { id: p.userId }, body: { disabled: true } }),
  },
  'group.archive': {
    label: '結案並封存班級',
    validate: (db, p) => groupGuard(db, p.groupId)[1],
    describe: (db, p) => `結案並封存班級「${groupOf(db, p.groupId)?.name ?? '?'}」（封存後營運員不能解除）`,
    run: (db, p, d, ctx) => d.coach('DELETE', '/groups/:id', { ...ctx, params: { id: p.groupId } }),
  },
  'content.publish': {
    label: '發佈題目文字覆寫',
    validate(db, p) {
      const a = (db.data.assessments ?? []).find((x) => x.id === p.assessmentId);
      if (!a) return fail('找不到這份評量', 'NOT_FOUND');
      if (a.retired) return fail('這份題庫已下架，不能發佈', 'ASSESSMENT_RETIRED');
      const rec = (db.data.assessmentContent ?? []).find((c) => c.id === p.assessmentId);
      if (!rec?.draft) return fail('這份評量目前沒有草稿可發佈', 'NO_DRAFT');
      return ok;
    },
    describe: (db, p) => `發佈評量「${(db.data.assessments ?? []).find((x) => x.id === p.assessmentId)?.name ?? p.assessmentId}」的題目文字草稿（草稿由管理員編輯）`,
    run: (db, p, d, ctx) => d.admin('POST', '/assessment-content/:id/publish', { ...ctx, params: { id: p.assessmentId }, body: { note: 'AI 營運員提出，管理員核准' } }),
  },
  notify: {
    label: '寄信給學員',
    validate(db, p) {
      const [, r] = groupGuard(db, p.groupId); if (!r.ok) return r;
      if (!NOTIFY_TYPES[p.type]) return fail('不認得的通知類型', 'BAD_TYPE');
      return ok;
    },
    // 寄信類只顯示範本與收件人數，不顯示名單。
    describe: (db, p) => `對班級「${groupOf(db, p.groupId)?.name ?? '?'}」寄出「${NOTIFY_TYPES[p.type]?.label ?? p.type}」，範圍：全班 ${p.recipients ?? 0} 位受測者（實際收件人以系統規則與冷卻時間為準）`,
    run: (db, p, d, ctx) => d.coach('POST', NOTIFY_TYPES[p.type].path, { ...ctx, params: { id: p.groupId }, body: {} }),
  },
  'company.config.reset': {
    label: '重設企業 AI 成熟度設定為預設',
    validate: () => ok,
    describe: () => '把企業 AI 成熟度的等級切點、燈號門檻等設定重設為預設值',
    run: (db, p, d, ctx) => d.company('POST', '/company-maturity/config/reset', ctx),
  },
};

/** 建立待核准紀錄。呼叫前請先用 validate 檢查過。 */
export function createApproval(db, { kind, key, payload, now = Date.now() }) {
  const spec = KINDS[kind];
  const a = {
    id: randomUUID(),
    kind,
    status: 'pending',
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + APPROVAL_TTL_DAYS * DAY).toISOString(),
    keyId: key.keyId,
    keyName: key.name,
    summary: spec.describe(db, payload),
    payload,
    payloadHash: payloadHash(kind, payload),
    decidedAt: null,
    decidedBy: null,
    result: null,
  };
  (db.data.aiOperatorApprovals ??= []).push(a);
  db.persist();
  return a;
}

/** 管理後台看的樣子：寄信類只有說明與收件人數，不含 payload（名單 id）。 */
export function approvalView(a) {
  return {
    id: a.id,
    kind: a.kind,
    kindLabel: KINDS[a.kind]?.label ?? a.kind,
    status: a.status,
    summary: a.summary,
    keyName: a.keyName,
    createdAt: a.createdAt,
    expiresAt: a.expiresAt,
    decidedAt: a.decidedAt,
    result: a.result,
  };
}

/** 過期處理與保留期清理。回傳 { expired, removed }。 */
export function sweepApprovals(db, now = Date.now()) {
  let expired = 0;
  for (const a of db.data.aiOperatorApprovals ?? []) {
    if (a.status === 'pending' && Date.parse(a.expiresAt) <= now) { a.status = 'expired'; a.decidedAt = new Date(now).toISOString(); expired += 1; }
  }
  const before = (db.data.aiOperatorApprovals ?? []).length;
  db.data.aiOperatorApprovals = (db.data.aiOperatorApprovals ?? []).filter((a) => a.status === 'pending' || Date.parse(a.decidedAt ?? a.createdAt) + APPROVAL_KEEP_DAYS * DAY >= now);
  const removed = before - db.data.aiOperatorApprovals.length;
  if (expired || removed) db.persist();
  return { expired, removed };
}

export const pendingApprovalCount = (db, now = Date.now()) => (db.data.aiOperatorApprovals ?? [])
  .filter((a) => a.status === 'pending' && Date.parse(a.expiresAt) > now).length;

function auditReq(db, admin, a, ip) {
  return { user: admin, auditDb: db, ip, operator: { keyName: a.keyName, keyId: a.keyId, approvedBy: admin.email, approvalId: a.id } };
}

/**
 * 核准（或拒絕）一筆待核准操作。回傳 { status:HTTP 狀態, body }。
 * 一筆只能決定一次：先同步把狀態改成 running／rejected，之後才做任何非同步的事。
 */
export async function decideApproval(db, id, decision, { admin, dispatch, ip = null, now = Date.now() }) {
  const a = (db.data.aiOperatorApprovals ?? []).find((x) => x.id === id);
  if (!a) return { status: 404, body: { code: 'NOT_FOUND', error: '找不到這筆待核准項目' } };
  if (a.status !== 'pending') return { status: 409, body: { code: 'ALREADY_DECIDED', error: '這筆已經處理過了，不能再次核准或拒絕。' } };
  if (Date.parse(a.expiresAt) <= now) {
    a.status = 'expired'; a.decidedAt = new Date(now).toISOString(); db.persist();
    return { status: 410, body: { code: 'EXPIRED', error: '這筆待核准項目已過期（超過 7 天），請讓營運員重新提出。' } };
  }
  const req = auditReq(db, admin, a, ip);
  if (decision === 'reject') {
    a.status = 'rejected'; a.decidedAt = new Date(now).toISOString(); a.decidedBy = admin.id; db.persist();
    auditLog(req, 'operator_approval_rejected', { approvalId: a.id, kind: a.kind });
    return { status: 200, body: { approval: approvalView(a) } };
  }
  const spec = KINDS[a.kind];
  if (!spec || payloadHash(a.kind, a.payload) !== a.payloadHash) {
    a.status = 'failed'; a.decidedAt = new Date(now).toISOString(); a.decidedBy = admin.id; a.result = { message: '內容與建立時不一致，已拒絕執行' }; db.persist();
    auditLog(req, 'operator_approval_tampered', { approvalId: a.id, kind: a.kind });
    return { status: 409, body: { code: 'TAMPERED', error: '這筆內容與建立時不一致，已拒絕執行。', approval: approvalView(a) } };
  }
  a.status = 'running'; // 同步轉換：之後同一筆不會再被核准
  a.decidedBy = admin.id;
  const check = spec.validate(db, a.payload);
  if (!check.ok) {
    a.status = 'failed'; a.decidedAt = new Date(now).toISOString(); a.result = { message: check.message, code: check.code }; db.persist();
    auditLog(req, 'operator_approval_blocked', { approvalId: a.id, kind: a.kind, reason: check.code });
    return { status: 409, body: { code: check.code, error: `前提已不成立，未執行：${check.message}`, approval: approvalView(a) } };
  }
  let out;
  try {
    out = await spec.run(db, a.payload, dispatch, { db, user: operatorUser({ keyId: a.keyId }), operator: req.operator, ip });
  } catch (e) {
    console.error('[operator] approval run error', a.id, e?.message);
    out = { status: 500, body: { error: '執行時發生錯誤' } };
  }
  const success = out.status >= 200 && out.status < 300;
  a.status = success ? 'done' : 'failed';
  a.decidedAt = new Date().toISOString();
  a.result = { httpStatus: out.status, message: success ? '已執行' : String(out.body?.error ?? '執行失敗').slice(0, 200) };
  db.persist();
  auditLog(req, success ? 'operator_approval_executed' : 'operator_approval_failed', { approvalId: a.id, kind: a.kind, httpStatus: out.status });
  return { status: success ? 200 : 409, body: { approval: approvalView(a), ...(success ? {} : { error: `執行失敗：${a.result.message}` }) } };
}

export { OPERATOR_USER_ID };
