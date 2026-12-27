import { Router } from 'express';
import { requireFeature } from '../lib/features.js';
import { auditLog } from '../lib/helpers.js';
import { leaderSeat, leaderView, saveLeaderAnswers, seatsOf } from '../lib/psysafeLeaders.js';

/** 團隊負責人（心理安全感主管版）。不是該場負責人一律 404；規則都在 lib/psysafeLeaders.js。 */
export function createPsysafeRouter({ db, requireAuth }) {
  const router = Router();
  router.use(requireFeature('psysafe'), requireAuth);
  router.get('/mine', (req, res) => res.json({ surveys: seatsOf(db, req.user) }));
  router.param('id', (req, res, next, id) => { req.seat = leaderSeat(db, req.user, id); return req.seat ? next() : res.status(404).json({ error: '找不到這份盤點' }); });
  router.get('/:id', (req, res) => {
    const view = leaderView(db, req.seat);
    if (view.result && !view.result.hidden) auditLog(req, 'view_psysafe_team_result', { surveyId: view.id });
    res.set('Cache-Control', 'no-store').json(view);
  });
  router.put('/:id/answers', (req, res) => {
    const err = saveLeaderAnswers(db, req.seat, req.body?.answers);
    if (err) return res.status(err.status).json(err.body);
    auditLog(req, 'submit_psysafe_leader', { surveyId: req.seat.s.id }); db.persist();
    return res.json(leaderView(db, req.seat));
  });
  return router;
}
