import { Router } from 'express';
import { auditLog } from '../lib/helpers.js';
import { coachScope } from '../lib/coachScope.js';
import { isGroupArchived, isArchived, archivedConflict } from '../lib/groupArchive.js';
import { isTrialUser, trialLocked } from '../lib/trial.js';
import { CHOICES, LEADER_ID, SCENARIOS, answersOf, groupScenarioSummary, reviewOf, saveScenarioConfig, scenarioConfig, scenariosOn, validAnswers } from '../lib/wpvLeader.js';

// 主管處理準備度自評的情境判讀（docs/WPV_SURVEY.md）。答案鍵只從這個檔案的管理員端點進出。
const notFound = (res) => res.status(404).json({ error: '找不到這筆資料' });

export function createWpvLeaderRouter({ db, requireAuth }) {
  const router = Router(); router.use(requireAuth);
  const find = (req) => {
    const s = (db.data.submissions ?? []).find((x) => x.id === req.params.id && x.assessmentId === LEADER_ID && (x.raterType ?? 'self') === 'self');
    if (!s) return null;
    if (s.userId === req.user.id) return { s, own: true };
    return req.user.role === 'admin' || (req.user.role === 'coach' && coachScope(db, req.user.id)(s)) ? { s, own: false } : null;
  };
  const archived = (s) => isGroupArchived(db, s.groupId ?? s.surveyGroupId);

  router.get('/scenarios/:id', (req, res) => {
    const hit = find(req); if (!hit) return notFound(res);
    if (!hit.own && archived(hit.s)) return archivedConflict(res);
    if (!scenariosOn(db)) return res.json({ enabled: false });
    if (answersOf(db, hit.s.id)) return res.json(reviewOf(db, hit.s));
    return res.json(hit.own ? { enabled: true, answered: false, items: SCENARIOS, choices: CHOICES } : { enabled: true, answered: false });
  });

  router.post('/scenarios/:id', (req, res) => {
    const hit = find(req); if (!hit?.own) return notFound(res);
    if (isTrialUser(db, req.user)) return trialLocked(res, 'assessment');
    if (!scenariosOn(db)) return notFound(res);
    if (archived(hit.s)) return archivedConflict(res);
    if (answersOf(db, hit.s.id)) return res.status(409).json({ code: 'ALREADY_SUBMITTED', error: '情境判讀已經作答過了' });
    const answers = validAnswers(req.body?.answers);
    if (!answers) return res.status(400).json({ error: '6 題都要選一個答案' });
    (db.data.wpvScenarioAnswers ??= []).push({ submissionId: hit.s.id, userId: req.user.id, answers, at: new Date().toISOString() });
    db.persist(); return res.status(201).json(reviewOf(db, hit.s));
  });

  router.get('/groups/:id/scenarios', (req, res) => {
    const g = (db.data.groups ?? []).find((x) => x.id === req.params.id);
    if (!g || !(req.user.role === 'admin' || (req.user.role === 'coach' && g.coachId === req.user.id))) return notFound(res);
    if (isArchived(g)) return archivedConflict(res);
    return res.json(groupScenarioSummary(db, g));
  });
  return router;
}

export function createWpvLeaderAdminRouter({ db, requireAuth, requireAdmin }) {
  const router = Router();
  const view = () => ({ ...scenarioConfig(db), items: SCENARIOS, choices: CHOICES });
  router.get('/wpv-leader', requireAuth, requireAdmin, (_req, res) => res.json(view()));
  router.put('/wpv-leader', requireAuth, requireAdmin, (req, res) => {
    const out = saveScenarioConfig(db, req.body ?? {});
    if (!out.ok) return res.status(out.status).json({ error: out.error });
    // 稽核只記開關狀態與有沒有動到答案，不記答案與理由。
    auditLog(req, 'update_wpv_leader_scenarios', { scenarioConfirmed: scenarioConfig(db).scenarioConfirmed, keyChanged: req.body?.key !== undefined }); db.persist();
    return res.json(view());
  });
  return router;
}
