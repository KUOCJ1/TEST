// 專案層（docs/PROJECT_LAYER.md 第一階段）。一個客戶專案底下有多個班級與敬業度調查，可以有多位教練。
// 專案只是歸類：加入專案不會多看到任何東西。班級與調查仍只有自己的教練與管理員看得到，這裡只回完成進度，不回分數。
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { auditLog } from '../lib/helpers.js';
import { isArchived } from '../lib/groupArchive.js';
import { learnerIdsOf } from '../lib/learners.js';
import { surveyOn, surveyTypeOf } from '../lib/surveyTypes.js';
import { generalExtras, isExtraSubmission } from '../lib/extraAssessments.js';
import { closeGroupToClients, endProjectPms } from '../lib/clientPms.js';
import { statusOf } from '../lib/engagement.js';

const MAX_NAME = 80;
const text = (v) => (typeof v === 'string' ? v.trim() : '');

export function createProjectsRouter({ db, requireAuth, requireCoach }) {
  const router = Router();
  router.use(requireAuth, requireCoach);

  const isAdmin = (req) => req.user.role === 'admin';
  const projects = () => db.data.projects ?? [];
  const groups = () => (db.data.groups ?? []).filter((g) => !isArchived(g));
  const surveys = () => (db.data.engagementSurveys ?? []).filter(surveyOn);
  const owns = (req, item) => isAdmin(req) || item.coachId === req.user.id;
  const userName = (id) => db.data.users.find((u) => u.id === id)?.name ?? null;
  const staff = () => db.data.users.filter((u) => !u.disabled && (u.role === 'coach' || u.role === 'admin'));
  const notFound = (res) => res.status(404).json({ error: '找不到這個專案' });
  const findProject = (req) => projects().find((p) => p.id === req.params.id && (isAdmin(req) || p.coachIds.includes(req.user.id)));

  const groupRow = (g) => {
    const learners = new Set(learnerIdsOf(db, g));
    const assessmentId = g.assessmentId ?? 'ai-competency';
    const done = new Set((db.data.submissions ?? [])
      .filter((s) => learners.has(s.userId) && s.assessmentId === assessmentId && (s.raterType ?? 'self') === 'self' && !s.surveyGroupId && (!s.groupId || s.groupId === g.id))
      .map((s) => s.userId));
    const extras = generalExtras(db, g).map((id) => ({
      assessmentId: id, name: (db.data.assessments ?? []).find((a) => a.id === id)?.name ?? id,
      completed: (db.data.submissions ?? []).filter((s) => learners.has(s.userId) && isExtraSubmission(s, g, id)).length,
    }));
    return { id: g.id, name: g.name, assessmentId, coachName: userName(g.coachId), learners: learners.size, completed: done.size, extras };
  };
  const surveyRow = (s) => ({ id: s.id, orgName: s.orgName, title: s.title, endDate: s.endDate, status: statusOf(s), surveyType: surveyTypeOf(s) });
  const view = (req, p) => ({
    id: p.id, name: p.name, clientName: p.clientName ?? '',
    coaches: p.coachIds.map((id) => ({ id, name: userName(id) })),
    groups: groups().filter((g) => g.projectId === p.id && owns(req, g)).map(groupRow),
    surveys: surveys().filter((s) => s.projectId === p.id && owns(req, s)).map(surveyRow),
  });

  router.get('/', (req, res) => {
    const mine = projects().filter((p) => isAdmin(req) || p.coachIds.includes(req.user.id));
    const shown = new Set(mine.map((p) => p.id));
    const free = (item) => owns(req, item) && !shown.has(item.projectId);
    res.json({
      projects: mine.map((p) => view(req, p)),
      unassigned: { groups: groups().filter(free).map(groupRow), surveys: surveys().filter(free).map(surveyRow) },
      ...(isAdmin(req) && { coaches: staff().map((u) => ({ id: u.id, name: u.name })) }),
    });
  });

  router.post('/', (req, res) => {
    const name = text(req.body?.name);
    if (!name || name.length > MAX_NAME) return res.status(400).json({ error: `請輸入專案名稱（最多 ${MAX_NAME} 字）` });
    let coachIds = [req.user.id];
    if (isAdmin(req) && req.body?.coachIds !== undefined) {
      coachIds = cleanCoaches(req.body.coachIds);
      if (!coachIds) return res.status(400).json({ error: '教練名單裡有不是教練的帳號' });
    }
    const p = { id: randomUUID(), name, clientName: text(req.body?.clientName).slice(0, MAX_NAME), coachIds, createdBy: req.user.id, createdAt: new Date().toISOString() };
    db.data.projects.push(p);
    db.persist();
    auditLog(req, 'create_project', { projectId: p.id, projectName: p.name });
    res.status(201).json({ project: view(req, p) });
  });

  function cleanCoaches(ids) {
    if (!Array.isArray(ids)) return null;
    const allowed = new Set(staff().map((u) => u.id));
    const unique = [...new Set(ids)];
    return unique.every((id) => allowed.has(id)) ? unique : null;
  }

  router.patch('/:id', (req, res) => {
    const p = findProject(req);
    if (!p) return notFound(res);
    const { name, clientName, coachIds } = req.body ?? {};
    let nextCoaches;
    if (coachIds !== undefined) {
      if (!isAdmin(req)) return res.status(403).json({ error: '只有管理員可以調整專案的教練' });
      nextCoaches = cleanCoaches(coachIds);
      if (!nextCoaches) return res.status(400).json({ error: '教練名單裡有不是教練的帳號' });
    }
    if (name !== undefined && (!text(name) || text(name).length > MAX_NAME)) return res.status(400).json({ error: `請輸入專案名稱（最多 ${MAX_NAME} 字）` });
    if (name !== undefined) p.name = text(name);
    if (clientName !== undefined) p.clientName = text(clientName).slice(0, MAX_NAME);
    if (nextCoaches) p.coachIds = nextCoaches;
    db.persist();
    auditLog(req, 'update_project', { projectId: p.id, projectName: p.name, ...(nextCoaches && { coachIds: nextCoaches }) });
    res.json({ project: view(req, p) });
  });

  router.delete('/:id', (req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: '只有管理員可以刪除專案' });
    const p = findProject(req);
    if (!p) return notFound(res);
    for (const item of [...(db.data.groups ?? []), ...(db.data.engagementSurveys ?? []), ...(db.data.companyMaturityResponses ?? [])]) if (item.projectId === p.id) delete item.projectId;
    endProjectPms(db, p.id); // 客戶窗口立即看不到
    db.data.projects = projects().filter((x) => x.id !== p.id);
    db.persist();
    auditLog(req, 'delete_project', { projectId: p.id, projectName: p.name });
    res.json({ ok: true });
  });

  // 把自己的班／調查放進專案，或移出。
  for (const [kind, all, label] of [['groups', () => db.data.groups ?? [], '班級'], ['surveys', surveys, '調查']]) {
    const find = (req) => all().find((x) => x.id === req.params.itemId && owns(req, x));
    router.put(`/:id/${kind}/:itemId`, (req, res) => {
      const p = findProject(req);
      const item = p && find(req);
      if (!item) return res.status(404).json({ error: `找不到這個專案或${label}` });
      if (isArchived(item)) return res.status(409).json({ code: 'GROUP_ARCHIVED', error: '這個班級已封存，只能查看' });
      if (kind === 'groups' && item.projectId !== p.id) closeGroupToClients(db, item.id); // 換專案：對客戶窗口的開放失效
      item.projectId = p.id;
      if (item.coachId && !p.coachIds.includes(item.coachId)) p.coachIds.push(item.coachId); // 管理員代為歸類時，讓負責教練看得到專案
      db.persist();
      auditLog(req, 'assign_project', { projectId: p.id, kind, itemId: item.id });
      res.json({ project: view(req, p) });
    });
    router.delete(`/:id/${kind}/:itemId`, (req, res) => {
      const p = findProject(req);
      const item = p && find(req);
      if (!item || item.projectId !== p.id) return res.status(404).json({ error: `找不到這個專案或${label}` });
      if (isArchived(item)) return res.status(409).json({ code: 'GROUP_ARCHIVED', error: '這個班級已封存，只能查看' });
      delete item.projectId;
      if (kind === 'groups') closeGroupToClients(db, item.id);
      db.persist();
      auditLog(req, 'unassign_project', { projectId: p.id, kind, itemId: item.id });
      res.json({ project: view(req, p) });
    });
  }
  return router;
}
