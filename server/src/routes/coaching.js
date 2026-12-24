import { isArchived, archivedConflict } from '../lib/groupArchive.js';
import { checkNotes, checkNextFocus } from '../lib/meetingNotes.js';
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { auditLog } from '../lib/helpers.js';
import { isMailConfigured, sendMail, appBaseUrl, formatTaipeiDate } from '../lib/mailer.js';
import {
  SESSION_TYPES, defaultDueAt, reflectionOf, sessionForLearner, publicReflection, coachReflectionView, sessionFeedback,
} from '../lib/coaching.js';

// 教練會談與會後反思（Sprint 40）。說明見 lib/coaching.js。
const MAX = { title: 80, focus: 500, answer: 1000, note: 300, reply: 1000 };
const clean = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const isDate = (v) => typeof v === 'string' && !Number.isNaN(new Date(v).getTime());

export function createCoachingRouter({ db, requireAuth, requireCoach }) {
  const router = Router();
  const sessions = () => (db.data.coachingSessions ??= []);
  const reflections = () => (db.data.sessionReflections ??= []);
  const groupOf = (id) => (db.data.groups ?? []).find((g) => g.id === id);
  const canCoach = (user, group) => group && (user.role === 'admin' || group.coachId === user.id);
  const userName = (id) => db.data.users.find((u) => u.id === id)?.name ?? '（已刪除的帳號）';

  const forCoach = (s, viewer = {}) => ({
    id: s.id, groupId: s.groupId, type: s.type, typeLabel: SESSION_TYPES[s.type], title: s.title, focus: s.focus ?? '',
    // 教練筆記與下次焦點：只有這個函式（教練與管理員端點）會回傳；學員端的 sessionForLearner 是逐欄列出，不含這兩欄。
    coachNotes: s.coachNotes ?? '', nextFocus: s.nextFocus ?? '', notesUpdatedAt: s.notesUpdatedAt ?? null,
    sessionDate: s.sessionDate, dueAt: s.dueAt, createdAt: s.createdAt,
    // 已經有人繳反思：日期與參與者鎖定（畫面據此停用欄位；伺服器另外把關）。
    locked: reflections().some((r) => r.sessionId === s.id),
    participants: (s.participantIds ?? [])
      .filter((uid) => !db.data.users.find((u) => u.id === uid)?.deletionScheduledFor)
      .map((uid) => {
        const r = reflectionOf(db, s.id, uid);
        return { userId: uid, name: userName(uid), status: r ? 'submitted' : Date.now() > new Date(s.dueAt).getTime() ? 'overdue' : 'pending', reflection: r ? coachReflectionView(r, { admin: viewer.role === 'admin' }) : null };
      }),
    feedback: sessionFeedback(db, s),
  });

  // onlyIds：編輯會談時只通知「新加入」的參與者，已經收過信的人不重寄。
  async function notifyAssigned(s, onlyIds = null) {
    if (!isMailConfigured()) return;
    const coach = db.data.users.find((u) => u.id === s.coachId);
    for (const uid of onlyIds ?? s.participantIds) {
      const u = db.data.users.find((x) => x.id === uid);
      if (!u?.email || u.disabled || u.preferences?.notifyAssessment === false) continue;
      await sendMail({
        to: u.email,
        subject: `請在 ${formatTaipeiDate(s.dueAt)} 前填寫會後反思：${s.title}`,
        text: [
          `${u.name || '您'} 您好：`,
          '',
          `${coach?.name ?? '教練'} 為「${s.title}」（${SESSION_TYPES[s.type]}，${formatTaipeiDate(s.sessionDate)}）建立了會後反思。`,
          '四個問題，大約 5 分鐘：這次的收穫、你要做的一個行動、需要的支持、對這次會談的回饋。',
          '收穫、行動與需要的支持只有這場會談的教練看得到；對會談的評分教練只看到匿名彙總。',
          '',
          `前往填寫：${appBaseUrl()}/learning`,
          '',
          '（不想收到這類信？到平台「個人設定 → 通知偏好」關閉「評測提醒」。）',
        ].join('\n'),
      }).catch(() => {});
    }
  }

  // ── 教練端 ─────────────────────────────────────────────
  router.get('/coach/groups/:id/sessions', requireAuth, requireCoach, (req, res) => {
    const group = groupOf(req.params.id);
    if (!canCoach(req.user, group)) return res.status(403).json({ error: '無權限' });
    if (isArchived(group)) return archivedConflict(res);
    const list = sessions().filter((s) => s.groupId === group.id).sort((a, b) => new Date(b.sessionDate) - new Date(a.sessionDate));
    res.json({ sessions: list.map((x) => forCoach(x, req.user)) });
  });

  router.post('/coach/groups/:id/sessions', requireAuth, requireCoach, (req, res) => {
    const group = groupOf(req.params.id);
    if (!canCoach(req.user, group)) return res.status(403).json({ error: '無權限' });
    if (isArchived(group)) return archivedConflict(res);
    const { type, sessionDate, dueAt } = req.body ?? {};
    const title = clean(req.body?.title, MAX.title);
    const ids = [...new Set(Array.isArray(req.body?.participantIds) ? req.body.participantIds : [])];
    if (!SESSION_TYPES[type]) return res.status(400).json({ error: '請選擇會談類型（一對一或團隊）' });
    if (!title) return res.status(400).json({ error: '請填寫會談主題' });
    if (!isDate(sessionDate)) return res.status(400).json({ error: '請填寫會談日期' });
    if (dueAt !== undefined && dueAt !== null && !isDate(dueAt)) return res.status(400).json({ error: '繳交期限格式不正確' });
    if (ids.length === 0) return res.status(400).json({ error: '請選擇參與的學員' });
    if (type === 'one-on-one' && ids.length !== 1) return res.status(400).json({ error: '一對一會談只能選一位學員' });
    if (ids.some((id) => !(group.memberIds ?? []).includes(id))) return res.status(400).json({ error: '參與者必須是這個班的成員' });
    // 備課草稿可以在建立會談時一起存成教練筆記（只有教練與管理員看得到）。
    const notes = checkNotes(req.body?.coachNotes ?? '');
    if (!notes.ok) return res.status(400).json({ error: notes.error });
    const s = {
      id: randomUUID(), groupId: group.id, coachId: group.coachId ?? req.user.id, createdBy: req.user.id,
      type, title, focus: clean(req.body?.focus, MAX.focus),
      sessionDate: new Date(sessionDate).toISOString(),
      dueAt: dueAt ? new Date(dueAt).toISOString() : defaultDueAt(sessionDate),
      participantIds: ids, remindedIds: [], createdAt: new Date().toISOString(),
      ...(notes.value && { coachNotes: notes.value, notesUpdatedAt: new Date().toISOString() }),
    };
    sessions().push(s);
    db.persist();
    auditLog(req, 'create_coaching_session', { sessionId: s.id, groupId: group.id, type, participants: ids.length });
    notifyAssigned(s);
    res.status(201).json({ session: forCoach(s, req.user) });
  });

  const ownSession = (req, res) => {
    const s = sessions().find((x) => x.id === req.params.sid);
    if (!s || !canCoach(req.user, groupOf(s.groupId))) { res.status(404).json({ error: '找不到這場會談' }); return null; }
    if (isArchived(groupOf(s.groupId))) { archivedConflict(res); return null; } // 封存班唯讀（回覆反思也會寄信）
    return s;
  };

  router.patch('/coach/sessions/:sid', requireAuth, requireCoach, (req, res) => {
    const s = ownSession(req, res);
    if (!s) return;
    const { title, focus, dueAt, sessionDate, participantIds, coachNotes, nextFocus } = req.body ?? {};
    const group = groupOf(s.groupId);
    const locked = reflections().some((r) => r.sessionId === s.id);
    const LOCKED = { code: 'SESSION_LOCKED', error: '已經有學員繳交會後反思，會談日期與參與者不能再更改（主題、焦點與期限仍可修改）。' };

    // 先全部驗證、再一次套用：任何一項不合法就整筆不改（不會改一半）。
    let nextTitle; let nextFocusText; let nextDue; let nextDate; let nextIds; let nextNotes; let nextNextFocus;
    if (title !== undefined) { nextTitle = clean(title, MAX.title); if (!nextTitle) return res.status(400).json({ error: '會談主題不能是空的' }); }
    if (focus !== undefined) nextFocusText = clean(focus, MAX.focus);
    // 教練筆記與下次焦點：隨時可改（不受「有人繳反思」鎖定影響）。超過長度回 400，不默默截斷——截掉的是教練寫的字。
    if (coachNotes !== undefined) {
      const c = checkNotes(coachNotes);
      if (!c.ok) return res.status(400).json({ error: c.error });
      nextNotes = c.value;
    }
    if (nextFocus !== undefined) {
      const c = checkNextFocus(nextFocus);
      if (!c.ok) return res.status(400).json({ error: c.error });
      nextNextFocus = c.value;
    }
    if (dueAt !== undefined) { if (!isDate(dueAt)) return res.status(400).json({ error: '繳交期限格式不正確' }); nextDue = new Date(dueAt).toISOString(); }
    if (sessionDate !== undefined) {
      if (!isDate(sessionDate)) return res.status(400).json({ error: '會談日期格式不正確' });
      const iso = new Date(sessionDate).toISOString();
      if (new Date(iso).getTime() !== new Date(s.sessionDate).getTime()) {
        if (locked) return res.status(409).json(LOCKED);
        nextDate = iso;
      }
    }
    if (participantIds !== undefined) {
      if (!Array.isArray(participantIds)) return res.status(400).json({ error: '參與學員格式不正確' });
      const ids = [...new Set(participantIds)];
      const cur = s.participantIds ?? [];
      const same = ids.length === cur.length && ids.every((id) => cur.includes(id));
      if (!same) {
        if (locked) return res.status(409).json(LOCKED);
        if (ids.length === 0) return res.status(400).json({ error: '請選擇參與的學員' });
        if (s.type === 'one-on-one' && ids.length !== 1) return res.status(400).json({ error: '一對一會談只能選一位學員' });
        if (ids.some((id) => !(group?.memberIds ?? []).includes(id))) return res.status(400).json({ error: '參與者必須是這個班的成員' });
        nextIds = ids;
      }
    }

    const changed = [];
    if (nextTitle !== undefined && nextTitle !== s.title) { s.title = nextTitle; changed.push('title'); }
    if (nextFocusText !== undefined && nextFocusText !== (s.focus ?? '')) { s.focus = nextFocusText; changed.push('focus'); }
    if (nextNotes !== undefined && nextNotes !== (s.coachNotes ?? '')) { s.coachNotes = nextNotes; changed.push('coachNotes'); }
    if (nextNextFocus !== undefined && nextNextFocus !== (s.nextFocus ?? '')) { s.nextFocus = nextNextFocus; changed.push('nextFocus'); }
    if (changed.includes('coachNotes') || changed.includes('nextFocus')) s.notesUpdatedAt = new Date().toISOString();
    if (nextDate) {
      // 期限若還是「預設（會談日 + 3 天）」就跟著新日期重算；教練自己改過的、或這次一起傳了新期限就不動。
      const wasDefault = new Date(s.dueAt).getTime() === new Date(defaultDueAt(s.sessionDate)).getTime();
      s.sessionDate = nextDate;
      if (nextDue === undefined && wasDefault) s.dueAt = defaultDueAt(nextDate);
      s.remindedIds = []; // 日期變了，「第 2 天還沒交」的提醒要重新判斷
      changed.push('sessionDate');
    }
    if (nextDue !== undefined && nextDue !== s.dueAt) { s.dueAt = nextDue; changed.push('dueAt'); }
    let added = [];
    let removed = [];
    if (nextIds) {
      const cur = s.participantIds ?? [];
      added = nextIds.filter((id) => !cur.includes(id));
      removed = cur.filter((id) => !nextIds.includes(id));
      s.participantIds = nextIds;
      s.remindedIds = (s.remindedIds ?? []).filter((id) => nextIds.includes(id));
      changed.push('participants');
    }
    if (changed.length) {
      db.persist();
      // 稽核只記「哪些欄位變了、加減幾人」，不記內容。
      auditLog(req, 'update_coaching_session', { sessionId: s.id, groupId: s.groupId, fields: changed, added: added.length, removed: removed.length });
      if (added.length) notifyAssigned(s, added);
    }
    res.json({ session: forCoach(s, req.user) });
  });

  router.delete('/coach/sessions/:sid', requireAuth, requireCoach, (req, res) => {
    const s = ownSession(req, res);
    if (!s) return;
    if (reflections().some((r) => r.sessionId === s.id)) {
      return res.status(409).json({ code: 'HAS_REFLECTIONS', error: '已經有學員繳交反思，不能刪除這場會談。' });
    }
    db.data.coachingSessions = sessions().filter((x) => x.id !== s.id);
    db.persist();
    auditLog(req, 'delete_coaching_session', { sessionId: s.id });
    res.json({ ok: true });
  });

  router.post('/coach/sessions/:sid/reflections/:uid/reply', requireAuth, requireCoach, (req, res) => {
    const s = ownSession(req, res);
    if (!s) return;
    const r = reflectionOf(db, s.id, req.params.uid);
    if (!r) return res.status(404).json({ error: '這位學員還沒繳交反思' });
    const text = clean(req.body?.text, MAX.reply);
    r.coachReply = text ? { text, by: req.user.name, at: new Date().toISOString() } : null;
    db.persist();
    res.json({ session: forCoach(s, req.user) });
  });

  // ── 學員端 ─────────────────────────────────────────────
  router.get('/reflections', requireAuth, (req, res) => {
    const mine = sessions().filter((s) => (s.participantIds ?? []).includes(req.user.id))
      .sort((a, b) => new Date(b.sessionDate) - new Date(a.sessionDate))
      .map((s) => sessionForLearner(db, s, req.user.id));
    res.json({ sessions: mine });
  });

  router.put('/reflections/:sid', requireAuth, (req, res) => {
    const s = sessions().find((x) => x.id === req.params.sid && (x.participantIds ?? []).includes(req.user.id));
    if (!s) return res.status(404).json({ error: '找不到這場會談' });
    const body = req.body ?? {};
    const insight = clean(body.insight, MAX.answer);
    const action = clean(body.action, MAX.answer);
    const support = clean(body.support, MAX.answer);
    const rating = Number(body.rating);
    if (!insight || !action) return res.status(400).json({ error: '請至少填寫「收穫」與「行動」' });
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ error: '請為這次會談打 1–5 分' });
    const now = new Date().toISOString();
    let r = reflectionOf(db, s.id, req.user.id);
    if (!r) {
      r = { id: randomUUID(), sessionId: s.id, userId: req.user.id, submittedAt: now, late: Date.now() > new Date(s.dueAt).getTime() };
      reflections().push(r);
    } else {
      r.updatedAt = now;
    }
    Object.assign(r, { insight, action, support, rating, ratingNote: clean(body.ratingNote, MAX.note) });
    // 把行動變成發展目標（只建立一次；目標預設只有本人看得到）。
    if (body.makeGoal === true && !r.goalId) {
      const group = groupOf(s.groupId);
      const goal = {
        id: randomUUID(), userId: req.user.id, assessmentId: group?.assessmentId ?? null, dimensionId: null, dimensionName: null,
        text: `${s.title}：會後行動`.slice(0, 500), actions: [{ id: randomUUID(), text: action.slice(0, 200), done: false, doneAt: null }],
        createdAt: now, updatedAt: now, achievedAt: null, reviewDate: new Date(Date.now() + 28 * 864e5).toISOString(),
        sharedWithCoach: false, checkins: [], source: { type: 'coaching-session', sessionId: s.id },
      };
      (db.data.goals ??= []).push(goal);
      r.goalId = goal.id;
    }
    db.persist();
    res.json({ session: sessionForLearner(db, s, req.user.id) });
  });

  return router;
}
