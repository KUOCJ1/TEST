import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { auditLog } from '../lib/helpers.js';
import { requireFeature } from '../lib/features.js';
import { archivedConflict } from '../lib/groupArchive.js';
import { activeRelation, openAssignments } from '../lib/managers.js';
import { notifyPlan } from '../lib/planReminders.js';
import { addNote, contentProblem, currentPlan, decide, defaultPeriod, learnerView, managerPlanView, planForManager, saveDraft, setProgress, submitDraft, writeGate } from '../lib/plans.js';

const NOT_FOUND = { code: 'NOT_FOUND', error: '找不到這位成員' };
const bad = (res, error, code = 'VALIDATION_ERROR') => res.status(400).json({ code, error });
const conflict = (res, code, error) => res.status(409).json({ code, error });

/** 個人發展計畫（S4）。要掛在 createTeamRouter 前面：/team/my-plans 不能被 /team/:learnerId 接走。 */
export function createPlansRouter({ db, requireAuth }) {
  const router = Router();
  const on = requireFeature('manager');
  const limiter = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: { error: '請求過於頻繁，請稍後再試' } });
  // 先回應再寄；寄不出去只記日誌，不影響操作。
  const tell = (p, event) => { notifyPlan(db, p, event).catch((e) => console.error('[notify] 發展計畫通知失敗', e?.message ?? e)); };
  const groupOf = (id) => (db.data.groups ?? []).find((g) => g.id === id);

  // ── 學員端 ──
  const mineView = (req) => {
    const id = req.user.id;
    const eligible = openAssignments(db).filter((a) => a.learnerId === id && a.status === 'active').map((a) => ({ a, gate: writeGate(db, id, a.groupId) })).filter((x) => x.gate.assignment)
      .map(({ a, gate }) => ({ groupId: a.groupId, groupName: gate.group.name, assessmentId: gate.group.assessmentId, managerName: db.data.users.find((u) => u.id === a.managerId)?.name ?? a.managerName }));
    const plans = (db.data.developmentPlans ?? []).filter((p) => p.learnerId === id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((p) => ({ ...learnerView(p, !eligible.some((e) => e.groupId === p.groupId)), groupName: groupOf(p.groupId)?.name ?? null }));
    return { eligible, plans, defaults: defaultPeriod() };
  };
  router.get('/team/my-plans', on, requireAuth, (req, res) => res.json(mineView(req)));

  const gate = (req, res, next) => {
    const g = writeGate(db, req.user.id, req.params.groupId);
    if (g.archived) {
      const mine = (groupOf(req.params.groupId)?.memberIds ?? []).includes(req.user.id);
      return mine ? archivedConflict(res) : res.status(404).json({ code: 'NOT_FOUND', error: '找不到這份計畫' });
    }
    if (g.none) return res.status(404).json({ code: 'NO_MANAGER', error: '目前沒有指派給你的主管，無法編輯發展計畫。' });
    req.gate = g;
    req.plan = currentPlan(db, req.user.id, req.params.groupId);
    next();
  };
  const own = [on, requireAuth, limiter, gate];
  const needPlan = (ok, message) => (req, res, next) => (req.plan && ok.includes(req.plan.status) ? next() : conflict(res, 'PLAN_STATE', message));
  const done = (req, res) => { db.persist(); res.json(mineView(req)); };
  /** 寫追蹤紀錄，或帶 itemId 寫給單一目標。目標只認送出的版本；草稿裡的、已移除的都不收。 */
  const writeNote = (req, res, by) => {
    const { itemId, text, rev } = req.body ?? {};
    const p = req.plan;
    if (itemId != null && typeof itemId !== 'string') { bad(res, '找不到這個目標'); return null; }
    const item = itemId ? p.content?.items.find((i) => i.id === itemId) : null;
    // 主管看的若是舊版，評語會掛到改過的目標上：要先看過新內容。
    if (itemId && (!item || (by === 'manager' && rev !== p.rev))) { conflict(res, 'PLAN_CHANGED', by === 'manager' ? '成員剛更新了計畫，請看過新的內容再送出。' : '這個目標已經改過了，請重新整理後再寫。'); return null; }
    if (!addNote(p, req.user, by, text, item)) { bad(res, '請填寫內容（一份計畫最多 200 則）'); return null; }
    log(req, 'idp_note', p, { by, ...(item && { itemId }) });
    return item ? 'goal' : 'general';
  };
  const log = (req, action, p, extra = {}) => auditLog(req, action, { planId: p.id, groupId: p.groupId, learnerId: p.learnerId, ...extra });

  router.put('/team/my-plans/:groupId/draft', own, (req, res) => {
    saveDraft(db, { learnerId: req.user.id, groupId: req.params.groupId, assessmentId: req.gate.group.assessmentId }, req.body);
    done(req, res);
  });
  router.delete('/team/my-plans/:groupId/draft', own, (req, res) => {
    const p = req.plan;
    if (p?.content) p.draft = null; else if (p) db.data.developmentPlans = db.data.developmentPlans.filter((x) => x !== p);
    done(req, res);
  });
  router.post('/team/my-plans/:groupId/submit', own, (req, res) => {
    const p = req.plan;
    if (!p?.draft) return conflict(res, 'PLAN_STATE', '沒有可以送出的草稿');
    const problem = contentProblem(p.draft);
    if (problem) return bad(res, problem);
    const result = submitDraft(p);
    log(req, 'idp_submit', p, { result, rev: p.rev });
    done(req, res);
    if (result === 'submitted') tell(p, 'submitted');
  });
  router.patch('/team/my-plans/:groupId/progress', own, (req, res) => {
    // 確認過一次之後都能更新進度，改了目標正在等重新確認時也一樣。
    if (!req.plan?.confirmedAt) return conflict(res, 'PLAN_STATE', '主管確認之後才能更新進度');
    if (!setProgress(req.plan, req.body ?? {})) return bad(res, '找不到這個項目');
    done(req, res);
  });
  router.post('/team/my-plans/:groupId/complete', own, needPlan(['confirmed'], '主管確認之後才能標記完成'), (req, res) => {
    const p = req.plan;
    if (p.content.items.some((i) => !p.progress[i.id])) return bad(res, '還有項目沒有標記完成');
    p.status = 'done'; p.completedAt = new Date().toISOString(); p.draft = null;
    log(req, 'idp_complete', p);
    done(req, res);
  });
  router.post('/team/my-plans/:groupId/notes', own, needPlan(['submitted', 'returned', 'confirmed'], '送出計畫之後才能寫追蹤紀錄'), (req, res) => {
    const wrote = writeNote(req, res, 'learner');
    if (!wrote) return;
    done(req, res);
    if (wrote === 'goal') tell(req.plan, 'reply');
  });

  // ── 主管端：每次重新查關係；只看得到送出過的內容 ──
  const manage = (req, res, next) => {
    const groupId = req.query.groupId ?? req.body?.groupId;
    const rel = activeRelation(db, req.user.id, req.params.learnerId, typeof groupId === 'string' ? groupId : null);
    if (!rel) return res.status(404).json(NOT_FOUND);
    req.rel = rel;
    req.plan = planForManager(db, rel.learner.id, rel.group.id);
    next();
  };
  const view = (req) => ({ plan: managerPlanView(db, req.plan, { shares: req.rel.a.shares }) });
  router.get('/team/:learnerId/plan', on, requireAuth, manage, (req, res) => {
    if (req.plan) log(req, 'manager_view_plan', req.plan);
    res.json(view(req));
  });
  router.post('/team/:learnerId/plan/decision', on, requireAuth, limiter, manage, (req, res) => {
    const p = req.plan;
    const { decision, rev } = req.body ?? {};
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';
    if (!p || p.status !== 'submitted') return conflict(res, 'PLAN_STATE', '目前沒有等您確認的計畫');
    // 看的是舊版就按確認：內容已經被改過，要重新看一次。
    if (rev !== p.rev) return conflict(res, 'PLAN_CHANGED', '成員剛更新了計畫，請重新整理後再確認。');
    if (!['confirmed', 'returned'].includes(decision)) return bad(res, '請選擇確認或退回');
    if (decision === 'returned' && !note) return bad(res, '退回時請寫下您的意見');
    decide(p, decision, note);
    db.persist();
    log(req, decision === 'confirmed' ? 'idp_confirm' : 'idp_return', p, { rev });
    res.json(view(req));
    tell(p, decision);
  });
  router.post('/team/:learnerId/plan/notes', on, requireAuth, limiter, manage, (req, res) => {
    if (!req.plan || req.plan.status === 'done') return conflict(res, 'PLAN_STATE', '目前沒有進行中的計畫');
    const wrote = writeNote(req, res, 'manager');
    if (!wrote) return;
    db.persist();
    res.json(view(req));
    if (wrote === 'goal') tell(req.plan, 'comment');
  });
  return router;
}
