import { archivedConflict } from '../lib/groupArchive.js';
import { Router } from 'express';
import { auditLog } from '../lib/helpers.js';
import { isTrialUser, trialLocked } from '../lib/trial.js';
import {
  pulseEligibility, createPulse, cancelPulse, pulsesToRate, submitPulseResponse, pulsesFor, sendPulseInvitations,
  PULSE_ASSESSMENTS,
} from '../lib/pulse360.js';

// 追蹤 360°（見 lib/pulse360.js）。
export function createPulse360Router({ db, requireAuth }) {
  const router = Router();

  // 學員：我的追蹤狀態與結果。
  router.get('/pulse360/me', requireAuth, (req, res) => {
    const assessmentId = String(req.query.assessmentId ?? '');
    if (!PULSE_ASSESSMENTS.has(assessmentId)) return res.json({ eligibility: null, pulses: [] });
    res.json({ eligibility: pulseEligibility(db, req.user, assessmentId), pulses: pulsesFor(db, req.user.id, assessmentId) });
  });

  router.post('/pulse360', requireAuth, (req, res) => {
    if (isTrialUser(db, req.user)) return trialLocked(res, '360');
    const out = createPulse(db, req.user, req.body);
    if (!out.ok) return res.status(out.status).json({ code: out.code, error: out.error });
    auditLog(req, 'create_pulse360', { pulseId: out.pulse.id, assessmentId: out.pulse.assessmentId, raterCount: out.pulse.raters.length });
    sendPulseInvitations(db, out.pulse).catch((err) => console.error('[pulse360] 寄信失敗', err?.message ?? err));
    res.status(201).json({ pulse: pulsesFor(db, req.user.id, out.pulse.assessmentId)[0] });
  });

  router.delete('/pulse360/:id', requireAuth, (req, res) => {
    if (!cancelPulse(db, req.params.id, req.user.id)) return res.status(404).json({ code: 'NOT_FOUND', error: '找不到進行中的追蹤' });
    auditLog(req, 'cancel_pulse360', { pulseId: req.params.id });
    res.json({ ok: true });
  });

  // 評分者：等我回覆的追蹤。
  router.get('/pulse360/to-rate', requireAuth, (req, res) => {
    res.json({ items: pulsesToRate(db, req.user.id) });
  });

  router.post('/pulse360/:id/responses', requireAuth, (req, res) => {
    const out = submitPulseResponse(db, req.params.id, req.user, req.body);
    if (!out.ok) return res.status(out.status).json({ code: out.code, error: out.error });
    res.status(201).json({ ok: true });
  });

  // 教練／管理員：某位學員的追蹤結果（只有彙總）。教練限本班（班級使用這份評量、學員是成員）。
  router.get('/pulse360/ratee/:rateeId', requireAuth, (req, res) => {
    const assessmentId = String(req.query.assessmentId ?? '');
    const { rateeId } = req.params;
    const rateeGroups = (db.data.groups ?? []).filter((g) => (g.assessmentId ?? 'ai-competency') === assessmentId && (g.memberIds ?? []).includes(rateeId));
    const isCoach = req.user.role === 'admin' || rateeGroups.some((g) => g.coachId === req.user.id && !g.archivedAt);
    if (req.user.id !== rateeId && !isCoach) return res.status(403).json({ error: '無權限' });
    // 封存班（題庫下架）：教練與管理員不能再取得這位學員的追蹤結果（本人的資料權利另計）。
    if (req.user.id !== rateeId && rateeGroups.length > 0 && rateeGroups.every((g) => g.archivedAt)) return archivedConflict(res);
    res.json({ pulses: pulsesFor(db, rateeId, assessmentId || null) });
  });

  return router;
}
