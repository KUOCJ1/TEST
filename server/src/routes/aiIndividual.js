import { Router } from 'express';
import { AI_ID, classAverageFor, classSummary } from '../lib/aiIndividual.js';
import { isArchived, archivedConflict } from '../lib/groupArchive.js';
import { MIN_GROUP } from '../lib/privacyThreshold.js';

// 個人 AI 應用力自評的彙總（docs/AI_INDIVIDUAL.md）。這裡不回傳任何人的逐題作答。
const notFound = (res) => res.status(404).json({ error: '找不到這筆資料' });

export function createAiIndividualRouter({ db, requireAuth }) {
  const router = Router(); router.use(requireAuth);
  // 本班教練與管理員：客戶版、教練版報告共用同一份（都是 5 人以上的彙總）。
  router.get('/groups/:id/summary', (req, res) => {
    const g = (db.data.groups ?? []).find((x) => x.id === req.params.id);
    if (!g || !(req.user.role === 'admin' || (req.user.role === 'coach' && g.coachId === req.user.id))) return notFound(res);
    if (isArchived(g)) return archivedConflict(res);
    return res.json(classSummary(db, g));
  });
  // 本人：同班平均（3 人以上）。
  router.get('/class-average/:submissionId', (req, res) => {
    const s = (db.data.submissions ?? []).find((x) => x.id === req.params.submissionId && x.assessmentId === AI_ID && x.userId === req.user.id);
    return s ? res.json({ dimensions: classAverageFor(db, s, MIN_GROUP) }) : notFound(res);
  });
  return router;
}
