import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { publicUser } from '../auth.js';
import { stripRaterDetails, isStrictPrivacy } from '../lib/compassPrivacy.js';
import {
  asyncHandler,
  normalizeSubmission,
  getGroupPhase,
  auditLog,
  sanitizeFocusDimensionIds,
  sanitizeTargetHeadcount,
  sanitizeDimensionNotes,
} from '../lib/helpers.js';
import { generateJoinCode } from '../lib/joinCode.js';
import { splitNewMembers } from '../lib/invites.js';
import {
  newMemberInvite, inviteForCoach, inviteState, inviteExpiry, generateInviteCode, inviteLink,
} from '../lib/memberInvites.js';
import { buildInviteMail, MAX_INVITE_SUBJECT, MAX_INVITE_BODY } from '../lib/inviteMail.js';
import { sharedGoalForCoach } from './goals.js';
import { isMailConfigured, sendMail, appBaseUrl, formatTaipeiDate } from '../lib/mailer.js';
import { COURSE_SURVEY_ID, summarizeCourseSurvey } from '../lib/courseSurvey.js';
import { coachScope } from '../lib/coachScope.js';
import { sanitizeExtras, generalExtras, isExtraSubmission } from '../lib/extraAssessments.js';
import { groupWarnings } from '../lib/groupConsistency.js';
import { publicTemplate } from '../lib/projectTemplates.js';
import { learnerIdsOf, staffIdsOf } from '../lib/learners.js';
import { stageProgressForGroup } from '../lib/stageStatus.js';
import { stageMatrixForGroup, overdueStagesOf } from '../lib/stageMatrix.js';
import { generateStages, hasCustomStages, sanitizeStages, syncDatesFromStages, toYmd } from '../lib/stages.js';
import { followUpProgress } from '../lib/courseFollowUp.js';
import { buildWorkbench, buildTimeline, closableGroups } from '../lib/coachWorkbench.js';
import { groupReminderSummary, stageReminderCounts } from '../lib/reminders.js';
import { learningOptionsOf, sanitizeLearningOptions, sanitizeMaterials } from '../lib/learningOptions.js';
import { goalSummaryForGroup, membersWithoutGoal, MIN_N as GOAL_MIN_N } from '../lib/goalActivity.js';
import { coachingSummaryForGroup } from '../lib/coaching.js';
import { completionState } from '../lib/completion.js';
import { forgetRemovals } from '../lib/clientRoster.js';
import { isOpenToClient, recordReminder, remindedRecently, viewersOf } from '../lib/clientPms.js';
import { withClientNotice } from '../lib/clientPmMail.js';
import { isArchived, archivedConflict, archiveGroup, closeSummary, ARCHIVE_REASON_CLOSED } from '../lib/groupArchive.js';

// 同一班寄一次催交信後的冷卻時間：避免誤觸連按、把學員信箱洗版。
export const REMINDER_COOLDOWN_MS = 60 * 60 * 1000;

function buildReminderMail({ group, name, phaseLabel, link: personalLink }) {
  // 還沒加入的人（邀請制）附他自己的邀請連結；已加入的人用班級報到連結。
  const link = personalLink ?? (group.joinCode ? `${appBaseUrl()}/?join=${group.joinCode}` : `${appBaseUrl()}/`);
  const deadline = group.endDate ? `請於 ${formatTaipeiDate(group.endDate)} 前完成` : '請盡快完成';
  const org = group.companyName ? `（${group.companyName}）` : '';
  return {
    subject: `【${group.name}】${phaseLabel}評測提醒`,
    text: [
      `${name || '同學'} 您好：`,
      '',
      `您參加的「${group.name}」${org}${phaseLabel}評測尚未完成，${deadline}。`,
      '',
      `作答連結：${link}`,
      '',
      `（此信由評測平台代 ${group.coachName || '授課教練'} 寄出；如已完成，請忽略這封信。）`,
    ].join('\n'),
  };
}

/** @param {{db, requireAuth, requireCoach}} deps */
export function createCoachRouter({ db, requireAuth, requireCoach }) {
  // 班級已開放給客戶窗口時，邀請信最後要告知（還沒加入的人看不到站內告知）。
  const inviteMailOf = (group, invite) => withClientNotice(buildInviteMail({ group, invite }), isOpenToClient(db, group) ? viewersOf(db, group) : []);
  const router = Router();
  router.use(requireAuth, requireCoach);

  // 封存班（題庫下架，見 lib/groupArchive.js）：所有 /groups/:id/* 端點——報告資料、CSV 匯出、課堂模式、催交與各種提醒信、
  // 成員邀請、報到碼、編輯、刪除——一律回 409。放在 router.param，之後新增的 /groups/:id/* 端點也自動擋下。
  router.param('id', (req, res, next, id) => {
    const g = (db.data.groups ?? []).find((x) => x.id === id);
    if (isArchived(g)) return archivedConflict(res);
    return next();
  });

  // 這位教練「看得到成績」的對象：自己名下班別的所有成員。admin 不受限。
  // 評測分數屬敏感資料，教練不應看到別的教練所帶學員的成績。
  function visibleUserIds(reqUser) {
    if (reqUser.role === 'admin') return null; // null = 不設限
    const ids = new Set();
    for (const g of db.data.groups ?? []) {
      if (g.coachId !== reqUser.id || isArchived(g)) continue; // 封存班的成員不再列入教練可見範圍
      for (const id of g.memberIds ?? []) ids.add(id);
    }
    return ids;
  }

  router.get('/overview', (req, res) => {
    const allow = visibleUserIds(req.user);
    const canSee = (userId) => allow === null || allow.has(userId);
    const inScope = allow === null ? () => true : coachScope(db, req.user.id);

    res.json({
      // 這位教練「曾經建立過班級」（含已封存的）：新手引導只該給還沒開過班的人，
      // 不能因為班級全部封存、看不到學員就又跳一次（B4-5）。
      hasCreatedGroup: (db.data.groups ?? []).some((g) => g.coachId === req.user.id),
      users: db.data.users
        .filter((u) => u.role !== 'admin' && canSee(u.id))
        .map(publicUser),
      // 只回傳本班評量的結果（lib/coachScope.js）；學員自己另外做的別份評量、別班的作答都不回傳。
      // 嚴格隱私題庫的他評只回傳「誰收到哪一類評分」的計數用欄位（見 compassPrivacy.js）。
      submissions: stripRaterDetails(db.data.submissions
        .map(normalizeSubmission)
        // 課後問卷只以彙總呈現給教練（GET /groups/:id/course-survey），個人的作答與結果不經由這裡。
        .filter((s) => s.assessmentId !== COURSE_SURVEY_ID)
        .filter(inScope)
        .map((s) => ({ ...s, answers: undefined }))),
    });
  });

  // 成員搜尋（Sprint 11）：取代以前「回傳全站所有用戶姓名與 Email」的名冊——那讓任何教練
  // 都能翻閱全站的 Email，用戶一多教練也根本找不到人。現在要輸入至少 2 個字、一次最多
  // 10 筆，只回姓名與 Email（不含成績），並排除管理者與已停用的帳號。
  const SEARCH_MIN_CHARS = 2;
  const SEARCH_LIMIT = 10;
  router.get('/user-search', (req, res) => {
    const q = String(req.query.q ?? '').trim().toLowerCase();
    if (q.length < SEARCH_MIN_CHARS) return res.json({ users: [], limit: SEARCH_LIMIT, minChars: SEARCH_MIN_CHARS });
    const matches = db.data.users
      .filter((u) => u.role !== 'admin' && !u.disabled
        && (String(u.name ?? '').toLowerCase().includes(q) || String(u.email ?? '').toLowerCase().includes(q)))
      .slice(0, SEARCH_LIMIT)
      .map((u) => ({ id: u.id, name: u.name, email: u.email }));
    res.json({ users: matches, limit: SEARCH_LIMIT, minChars: SEARCH_MIN_CHARS });
  });

  router.get('/groups', (req, res) => {
    const groups = (db.data.groups ?? [])
      .filter((g) => (g.coachId === req.user.id || req.user.role === 'admin') && !isArchived(g)) // 封存班改由管理後台「封存班級」唯讀清單查看
      .map((g) => ({ ...g, phase: getGroupPhase(g), learnerIds: learnerIdsOf(db, g) }));
    res.json({ groups });
  });

  // 成員 id 只收「存在、非管理者」的帳號，去重；已停用的帳號不能新加入（但原本就在班上的保留，
  // 停用不該讓人從班級與成績中消失）。
  const sanitizeMemberIds = (ids, existing = []) => {
    if (!Array.isArray(ids)) return [];
    const keep = new Set(existing);
    const out = [];
    for (const id of ids) {
      if (typeof id !== 'string' || out.includes(id)) continue;
      const u = db.data.users.find((x) => x.id === id);
      if (!u || u.role === 'admin') continue;
      if (u.disabled && !keep.has(id)) continue;
      out.push(id);
    }
    return out;
  };

  const isKnownAssessment = (id) => typeof id === 'string' && (db.data.assessments ?? []).some((a) => a.id === id);
  // 建班／換評量時，評量必須已啟用（停用的評量不開放建班，避免繞過「驗收後才啟用」的流程）。
  // 班級限定的問卷（classOnly）只能「附加」在班級上，不能當班級的主要評量（否則會繞過彙總規則）。
  const isClassOnlyAssessment = (id) => (db.data.assessments ?? []).some((a) => a.id === id && a.classOnly);
  const isEnabledAssessment = (id) => (db.data.assessments ?? []).some((a) => a.id === id && a.enabled);
  // 班級可附加的「課後問卷」（classOnly 評量）：只收存在、已啟用、標記為 classOnly 的 id，去重。

  // 邀請制入班（Sprint 19）：這個班的邀請（不含已撤銷），含連結，給教練／管理員的畫面使用。
  // 每筆附上「寄給這個人的信」（主旨與內文，含他專屬的連結）：SMTP 還沒設定時，教練可以複製或匯出
  // 後自己寄（郵件合併、LINE）；設定好之後系統寄出的就是同一份內容。
  const listMemberInvites = (groupId) => {
    const group = (db.data.groups ?? []).find((g) => g.id === groupId);
    return (db.data.memberInvites ?? [])
      .filter((i) => i.groupId === groupId && i.status !== 'revoked')
      .map((i) => {
        const mail = group ? inviteMailOf(group, i) : { subject: '', text: '' };
        return { ...inviteForCoach(i, appBaseUrl()), mailSubject: mail.subject, mailText: mail.text };
      })
      .sort((a, b) => a.email.localeCompare(b.email));
  };

  // 取得有權管理的班級與其中一筆邀請（找不到／無權限時直接回應並回傳 null）。
  function manageInvite(req, res) {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group) { res.status(404).json({ error: '班別不存在' }); return null; }
    if (group.coachId !== req.user.id && req.user.role !== 'admin') { res.status(403).json({ error: '無權限' }); return null; }
    return group;
  }

  const sanitizeMaxMembers = (v) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= 1 && n <= 100000 ? n : null;
  };
  // 網域：小寫、去掉開頭的 @、只留合法網域格式、去重、最多 10 個。
  const sanitizeEmailDomains = (v) => {
    const list = Array.isArray(v) ? v : String(v ?? '').split(/[\s,;、，]+/);
    const out = [];
    for (const raw of list) {
      const d = String(raw ?? '').trim().toLowerCase().replace(/^@+/, '');
      if (/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(d) && !out.includes(d)) out.push(d);
    }
    return out.slice(0, 10);
  };

  // 專案範本清單（管理員維護）：開班時選範本，評量就鎖定。
  router.get('/project-templates', (_req, res) => {
    res.json({ templates: (db.data.projectTemplates ?? []).map(publicTemplate) });
  });

  router.post('/groups', (req, res) => {
    const { name, companyName, memberIds, focusDimensionIds, targetHeadcount, dimensionNotes, templateId, eventDate } = req.body ?? {};
    let { assessmentId, exclusive } = req.body ?? {};
    // 選了專案範本：評量、附加問卷與專屬班級都以範本為準；不能另選別的評量。
    let template = null;
    if (templateId !== undefined && templateId !== null && templateId !== '') {
      template = (db.data.projectTemplates ?? []).find((t) => t.id === templateId);
      if (!template) return res.status(400).json({ code: 'UNKNOWN_TEMPLATE', error: '專案範本不存在' });
      if (assessmentId !== undefined && assessmentId !== template.assessmentId) {
        return res.status(400).json({ code: 'TEMPLATE_LOCKED', error: `這個班使用專案範本「${template.name}」，評量已鎖定，不能另選別的評量` });
      }
      assessmentId = template.assessmentId;
      exclusive = template.exclusive === true;
    }
    if (typeof name !== 'string' || !name.trim() || (companyName !== undefined && typeof companyName !== 'string')) {
      return res.status(400).json({ error: '請輸入班別名稱' });
    }
    // 不認得的題庫 id 會讓前端整個班級畫面找不到題庫設定；沒帶時沿用預設的 ai-competency。
    if (assessmentId !== undefined && (!isKnownAssessment(assessmentId) || isClassOnlyAssessment(assessmentId))) return res.status(400).json({ error: '評量不存在' });
    if (assessmentId !== undefined && !isEnabledAssessment(assessmentId)) return res.status(403).json({ code: 'ASSESSMENT_DISABLED', error: '這份評量目前未開放，請先請管理者啟用' });
    const group = {
      id: randomUUID(),
      name: name.trim(),
      companyName: (companyName?.trim() || template?.clientName) ?? '',
      assessmentId: typeof assessmentId === 'string' ? assessmentId : 'ai-competency',
      coachId: req.user.id,
      coachName: req.user.name,
      memberIds: [],
      exclusive: exclusive === true,
      // 自動提醒（作答期限、lib/autoReminders.js）：新班級預設開啟；既有班級沒有這個欄位＝關閉，教練自己決定。
      autoRemind: true,
      ...(template && { templateId: template.id, extraAssessmentIds: sanitizeExtras(db, template.extraAssessmentIds, assessmentId) }),
      focusDimensionIds: sanitizeFocusDimensionIds(focusDimensionIds),
      targetHeadcount: sanitizeTargetHeadcount(targetHeadcount),
      dimensionNotes: sanitizeDimensionNotes(dimensionNotes),
      groupComment: '',
      groupTips: [],
      startDate: null,
      endDate: null,
      publishedAt: null,
      joinCode: null,
      joinCodeCreatedAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    if (!db.data.groups) db.data.groups = [];
    db.data.groups.push(group);
    // 已有帳號的人：教練只能「邀請」，本人接受才加入（管理員直接生效）。
    const split = splitNewMembers(db, group, sanitizeMemberIds(memberIds), req.user);
    group.memberIds = split.memberIds;
    // 範本有預設階段、而且填了上課日：自動帶出全部階段日期（存成絕對日期，之後改範本不影響這個班）。
    if (template?.stages?.length && eventDate) {
      if (!toYmd(eventDate)) { db.data.groups.pop(); return res.status(400).json({ error: '上課日格式不正確' }); }
      group.stages = generateStages(template.stages, eventDate);
      group.eventDate = toYmd(eventDate);
      syncDatesFromStages(group);
    }
    db.persist();
    auditLog(req, 'create_group', { groupId: group.id, groupName: group.name, assessmentId: group.assessmentId, invited: split.invitedIds.length });
    res.status(201).json({ group, invitedIds: split.invitedIds });
  });

  router.get('/groups/:id', (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: '班別不存在' });
    if (group.coachId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: '無權限' });
    }
    // 新資料在送出時就已寫死 groupId，精準對應「這一梯」；舊資料（groupId 為 null）
    // 沒有這個歸屬，退回原本「用當下成員名單反查」的方式相容，確保既有正式站資料
    // 不會從報告中消失。兩者擇一，不會重複計入。
    const excluded = new Set(group.excludedUserIds ?? []);
    // X2：管理員、教練不是受測者——他們的作答與別人對他們的評分也不進統計（和被排除的人同樣處理）。
    const staff = new Set(staffIdsOf(db, group));
    const memberSubs = db.data.submissions
      .map(normalizeSubmission)
      // 被排除（不列入統計）的人：他的作答與別人對他的評分都不進班級報告、統計與匯出。
      .filter((n) => !excluded.has(n.userId) && !excluded.has(n.rateeId) && !staff.has(n.userId) && !staff.has(n.rateeId))
      // 課後問卷只以彙總呈現（GET /groups/:id/course-survey），不進班級的作答明細。
      .filter((n) => n.assessmentId !== COURSE_SURVEY_ID)
      .filter((n) => (n.groupId
        ? n.groupId === group.id
        : !n.surveyGroupId && group.memberIds.includes(n.userId) && n.assessmentId === group.assessmentId))
      .map((n) => ({ ...n, answers: undefined }));
    // 班級成員的姓名與 Email（Sprint 11）：取代以前的全站名冊，前端只需要「這個班的人」。
    const members = (group.memberIds ?? [])
      .map((id) => db.data.users.find((u) => u.id === id))
      .filter(Boolean)
      .map((u) => ({ id: u.id, name: u.name, email: u.email, disabled: Boolean(u.disabled), excluded: excluded.has(u.id) || staff.has(u.id), staff: staff.has(u.id) }));
    // 還在等對方接受的班級邀請（教練不能直接把已有帳號的人加進班級）。
    const invites = (db.data.groupInvites ?? [])
      .filter((i) => i.groupId === group.id && i.status === 'pending')
      .map((i) => {
        const u = db.data.users.find((x) => x.id === i.userId);
        return u ? { id: i.id, userId: u.id, name: u.name, email: u.email } : null;
      })
      .filter(Boolean);
    res.json({
      // learnerIds：算人頭的成員（X2：不含管理員、教練、停用與被排除的人）；前端的應填人數、完成率一律用它。
      group: { ...group, phase: getGroupPhase(group), learnerIds: learnerIdsOf(db, group), stageProgress: stageProgressForGroup(db, group), reminderSummary: groupReminderSummary(db, group), stageReminders: stageReminderCounts(db, group) },
      submissions: stripRaterDetails(memberSubs),
      // 班級與資料的一致性警告（例如成員有批次匯入的作答屬於別份評量）。
      warnings: groupWarnings(db.data, group),
      members,
      invites,
      memberInvites: listMemberInvites(group.id),
      mailConfigured: isMailConfigured(),
      // 班級行動概況（Sprint 26）：只有人數；少於 3 位成員時不顯示。
      goalSummary: goalSummaryForGroup(db, group),
      // 教練會談與會後反思的彙總（Sprint 40）：場次、繳交率、會談回饋平均（≥3 份才有）；沒有姓名與內容。
      coachingSummary: coachingSummaryForGroup(db, group.id),
      // 學員「選擇分享給教練」的發展目標（預設私密）；只含本班評量、本班成員，且不含追蹤筆記。
      sharedGoals: (db.data.goals ?? [])
        .filter((g) => g.sharedWithCoach === true
          && group.memberIds.includes(g.userId)
          && (g.assessmentId ?? 'ai-competency') === (group.assessmentId ?? 'ai-competency'))
        .map((g) => sharedGoalForCoach(g, db.data.users.find((u) => u.id === g.userId))),
    });
  });

  // 課後問卷彙總（課後學習成效問卷，見 docs/post-course-survey-design.md）。
  // 只回彙總：完成率、平均、答對人數、開放題文字（不附姓名）；少於 3 人的項目不顯示。
  // 被排除（不列入統計）的人不計入應填與彙總。
  router.get('/groups/:id/course-survey', (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: '班別不存在' });
    if (group.coachId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: '無權限' });
    }
    if (!(group.extraAssessmentIds ?? []).includes(COURSE_SURVEY_ID)) return res.json({ attached: false });
    // 彙總的對象是「已經交了問卷的人」，不受之後的排除或退班影響：否則教練可以把某位學員排除再重新查詢，
    // 用前後差回推他的個別答案（差分攻擊）。應填人數 = 目前未排除的成員 ∪ 已交的人（排除一位尚未交的人
    // 只會改變分母，不洩漏任何答案）。
    const excluded = new Set(group.excludedUserIds ?? []);
    const latest = new Map();
    for (const sub of db.data.submissions) {
      if (sub.assessmentId !== COURSE_SURVEY_ID || sub.surveyGroupId !== group.id) continue;
      const prev = latest.get(sub.userId);
      if (!prev || new Date(sub.createdAt) > new Date(prev.createdAt)) latest.set(sub.userId, sub);
    }
    const subs = [...latest.values()];
    const expectedIds = new Set([...(group.memberIds ?? []).filter((id) => !excluded.has(id)), ...latest.keys()]);
    const summary = summarizeCourseSurvey(subs, expectedIds.size);
    if (summary.hidden) return res.json({ attached: true, ...summary });
    // 追蹤信的同意與到期日只在人數足夠時提供（人數少時會直接等於個人的答案與作答日期）。
    const consented = subs.filter((s) => s.answers?.d7 === 'yes');
    const firstAt = consented.map((s) => new Date(s.createdAt).getTime()).sort((a, b) => a - b)[0];
    const addDays = (t, d) => new Date(t + d * 864e5).toISOString().slice(0, 10);
    res.json({
      attached: true,
      ...summary,
      followUp: {
        consented: consented.length,
        due30: firstAt ? addDays(firstAt, 30) : null,
        due60: firstAt ? addDays(firstAt, 60) : null,
        // 追蹤問卷的完成率（到期人數少於 3 人不顯示）；只有人數與比例，沒有任何個別答案。
        ...followUpProgress(db, subs),
      },
    });
  });

  // 排除／恢復「不列入統計」：資料不刪除，只是不進這個班的報告、統計與匯出，也不再被催交。
  // 用在掃碼報到「先收後審」時，名單外或誤填的人。排除記錄在班級上，即使之後把人移出班級也仍然有效。
  router.put('/groups/:id/exclusions', (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: '班別不存在' });
    if (group.coachId !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: '無權限' });
    // 一次一位（userId）或一次多位（userIds，「客戶名單」流程勾選後一次送出）；全部通過檢查才會套用，沒有「做一半」。
    const { userId, userIds, excluded } = req.body ?? {};
    const ids = Array.isArray(userIds) ? [...new Set(userIds)] : [userId];
    if (typeof excluded !== 'boolean' || ids.length === 0 || ids.length > 200 || ids.some((x) => typeof x !== 'string')) {
      return res.status(400).json({ code: 'INVALID_EXCLUSION', error: '請指定成員與是否排除' });
    }
    const users = [];
    for (const id of ids) {
      const user = db.data.users.find((u) => u.id === id);
      const isMember = (group.memberIds ?? []).includes(id);
      const hasData = db.data.submissions.some((s) => s.groupId === group.id && s.userId === id);
      if (!user || (!isMember && !hasData)) return res.status(404).json({ error: '這個人不在這個班級裡' });
      users.push(user);
    }
    const set = new Set(group.excludedUserIds ?? []);
    for (const id of ids) { if (excluded) set.add(id); else set.delete(id); }
    group.excludedUserIds = [...set];
    forgetRemovals(db, group.id, ids); // 教練的決定優先，窗口不能再恢復
    group.updatedAt = new Date().toISOString();
    db.persist();
    for (const user of users) auditLog(req, excluded ? 'exclude_member' : 'restore_member', { groupId: group.id, groupName: group.name, userId: user.id, email: user.email });
    res.json({ group: { ...group, phase: getGroupPhase(group) } });
  });

  // 取消尚未被接受的班級邀請。
  router.delete('/groups/:id/invites/:inviteId', (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: '班別不存在' });
    if (group.coachId !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: '無權限' });
    const inv = (db.data.groupInvites ?? []).find((i) => i.id === req.params.inviteId && i.groupId === group.id);
    if (inv && inv.status === 'pending') {
      inv.status = 'cancelled';
      db.persist();
    }
    res.json({ ok: true });
  });

  // 依範本與上課日重新帶出全部階段（會取代現有階段）。
  router.post('/groups/:id/stages/apply-template', (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: '班別不存在' });
    if (group.coachId !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: '無權限' });
    const template = (db.data.projectTemplates ?? []).find((t) => t.id === group.templateId);
    if (!template?.stages?.length) return res.status(400).json({ code: 'NO_TEMPLATE_STAGES', error: '這個班沒有使用帶階段的專案範本' });
    const eventDate = toYmd(req.body?.eventDate);
    if (!eventDate) return res.status(400).json({ error: '請填上課日' });
    group.stages = generateStages(template.stages, eventDate);
    group.eventDate = eventDate;
    syncDatesFromStages(group);
    group.updatedAt = new Date().toISOString();
    db.persist();
    auditLog(req, 'set_group_stages', { groupId: group.id, groupName: group.name, count: group.stages.length, fromTemplate: template.id });
    res.json({ group: { ...group, phase: getGroupPhase(group) } });
  });

  // 附加問卷（一班多份問卷）：一次只看一份，和主要評量分開，不合併分數。
  router.get('/groups/:id/extra/:assessmentId', (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: '班別不存在' });
    if (group.coachId !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: '無權限' });
    const { assessmentId } = req.params;
    if (!generalExtras(db, group).includes(assessmentId)) return res.status(404).json({ error: '這個班沒有附加這份問卷' });
    const learners = new Set(learnerIdsOf(db, group));
    res.json({
      assessmentId,
      members: db.data.users.filter((u) => learners.has(u.id)).map((u) => ({ id: u.id, name: u.name, email: u.email })),
      submissions: db.data.submissions.filter((s) => learners.has(s.userId) && isExtraSubmission(s, group, assessmentId))
        .map((s) => ({ ...normalizeSubmission(s), answers: undefined })),
    });
  });

  router.put('/groups/:id', (req, res) => {
    const groups = db.data.groups ?? [];
    const idx = groups.findIndex((g) => g.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: '班別不存在' });
    if (groups[idx].coachId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: '無權限' });
    }
    const { name, companyName, assessmentId, memberIds, groupComment, groupTips, focusDimensionIds, targetHeadcount, dimensionNotes, startDate, endDate, exclusive, autoRemind, inviteSubject, inviteBody, maxMembers, joinEmailDomains, extraAssessmentIds, stages, learningOptions, materials } = req.body ?? {};
    if ((name !== undefined && typeof name !== 'string') || (companyName !== undefined && typeof companyName !== 'string')) {
      return res.status(400).json({ error: '名稱格式不正確' });
    }
    if (assessmentId !== undefined && (!isKnownAssessment(assessmentId) || isClassOnlyAssessment(assessmentId))) return res.status(400).json({ error: '評量不存在' });
    // 使用專案範本開的班：評量鎖定，不能事後改成別份（範本被刪除就不再鎖）。
    if (assessmentId !== undefined && assessmentId !== groups[idx].assessmentId && groups[idx].templateId) {
      const locked = (db.data.projectTemplates ?? []).find((t) => t.id === groups[idx].templateId);
      if (locked) return res.status(400).json({ code: 'TEMPLATE_LOCKED', error: `這個班使用專案範本「${locked.name}」，評量已鎖定，不能改成別份評量` });
    }
    if (assessmentId !== undefined && assessmentId !== groups[idx].assessmentId && !isEnabledAssessment(assessmentId)) {
      return res.status(403).json({ code: 'ASSESSMENT_DISABLED', error: '這份評量目前未開放，請先請管理者啟用' });
    }
    // 學習發展方式與自備教材（S1，見 lib/learningOptions.js）：先驗證，不合格就整筆不存。
    const nextLearning = learningOptions !== undefined ? sanitizeLearningOptions(learningOptions, groups[idx]) : undefined;
    if (nextLearning === null) return res.status(400).json({ error: '學習發展方式格式不正確' });
    const nextMaterials = materials !== undefined ? sanitizeMaterials(materials) : undefined;
    if (nextMaterials?.error) return res.status(400).json({ code: 'INVALID_MATERIALS', error: nextMaterials.error });
    let invitedIds = [];
    let nextMemberIds;
    if (memberIds !== undefined) {
      const before = groups[idx].memberIds ?? [];
      const split = splitNewMembers(db, groups[idx], sanitizeMemberIds(memberIds, groups[idx].memberIds), req.user);
      nextMemberIds = split.memberIds;
      invitedIds = split.invitedIds;
      const added = nextMemberIds.filter((id) => !before.includes(id));
      const removed = before.filter((id) => !nextMemberIds.includes(id));
      if (added.length || removed.length || invitedIds.length) {
        auditLog(req, 'change_group_members', { groupId: groups[idx].id, groupName: groups[idx].name, added, removed, invited: invitedIds });
      }
    }
    const isISODate = (v) => v === null || (typeof v === 'string' && !isNaN(Date.parse(v)));
    // 階段（Sprint T1）：整份取代；空陣列＝改回只用開始日／截止日。有階段的班，開始日與截止日由階段同步，不能另外改。
    let nextStages;
    if (stages !== undefined) {
      const r = stages.length === 0 ? { stages: [] } : sanitizeStages(stages);
      if (r.error) return res.status(400).json({ error: r.error });
      nextStages = r.stages;
    } else if ((startDate !== undefined || endDate !== undefined) && hasCustomStages(groups[idx])) {
      return res.status(400).json({ code: 'STAGES_ACTIVE', error: '這個班已用階段管理時程，請直接改各階段的日期' });
    }
    groups[idx] = {
      ...groups[idx],
      ...(name !== undefined && { name: name.trim() }),
      ...(companyName !== undefined && { companyName: companyName.trim() }),
      ...(assessmentId !== undefined && { assessmentId }),
      ...(exclusive !== undefined && { exclusive: exclusive === true }),
      ...(autoRemind !== undefined && { autoRemind: autoRemind === true }),
      ...(extraAssessmentIds !== undefined && { extraAssessmentIds: sanitizeExtras(db, extraAssessmentIds, assessmentId ?? groups[idx].assessmentId) }),
      // 邀請信的自訂主旨與內文（見 lib/inviteMail.js）：空字串＝改回預設的信。
      // 報到限制（掃碼報到的保護，見 lib/joinCode.js）：人數上限（null＝不限）與限定 Email 網域（空陣列＝不限）。
      ...(maxMembers !== undefined && { maxMembers: sanitizeMaxMembers(maxMembers) }),
      ...(joinEmailDomains !== undefined && { joinEmailDomains: sanitizeEmailDomains(joinEmailDomains) }),
      ...(inviteSubject !== undefined && { inviteSubject: typeof inviteSubject === 'string' ? inviteSubject.trim().slice(0, MAX_INVITE_SUBJECT) : '' }),
      ...(inviteBody !== undefined && { inviteBody: typeof inviteBody === 'string' ? inviteBody.trim().slice(0, MAX_INVITE_BODY) : '' }),
      ...(nextMemberIds !== undefined && { memberIds: nextMemberIds }),
      ...(groupComment !== undefined && { groupComment: String(groupComment).slice(0, 10000) }),
      ...(groupTips !== undefined && {
        groupTips: Array.isArray(groupTips)
          ? groupTips.slice(0, 100).map((t) => String(t ?? '').slice(0, 1000))
          : [],
      }),
      ...(focusDimensionIds !== undefined && { focusDimensionIds: sanitizeFocusDimensionIds(focusDimensionIds) }),
      ...(targetHeadcount !== undefined && { targetHeadcount: sanitizeTargetHeadcount(targetHeadcount) }),
      ...(dimensionNotes !== undefined && { dimensionNotes: sanitizeDimensionNotes(dimensionNotes) }),
      ...(startDate !== undefined && isISODate(startDate) && { startDate: startDate ?? null }),
      ...(endDate !== undefined && isISODate(endDate) && { endDate: endDate ?? null }),
      ...(nextStages !== undefined && { stages: nextStages }),
      ...(nextLearning && { learningOptions: nextLearning }),
      ...(nextMaterials && { materials: nextMaterials.materials }),
      updatedAt: new Date().toISOString(),
    };
    if (nextStages?.length) syncDatesFromStages(groups[idx]);
    if (nextStages !== undefined) auditLog(req, 'set_group_stages', { groupId: groups[idx].id, groupName: groups[idx].name, count: nextStages.length });
    if (nextLearning || nextMaterials) auditLog(req, 'set_group_learning', { groupId: groups[idx].id, groupName: groups[idx].name, options: groups[idx].learningOptions, materials: (groups[idx].materials ?? []).length });
    if (autoRemind !== undefined) auditLog(req, 'set_group_auto_remind', { groupId: groups[idx].id, groupName: groups[idx].name, autoRemind: groups[idx].autoRemind });
    if (extraAssessmentIds !== undefined) auditLog(req, 'set_group_extra_assessments', { groupId: groups[idx].id, groupName: groups[idx].name, extraAssessmentIds: groups[idx].extraAssessmentIds });
    db.persist();
    res.json({ group: { ...groups[idx], phase: getGroupPhase(groups[idx]) }, invitedIds });
  });

  // 發布班級報告（admin 或該班 coach 皆可）。
  router.post('/groups/:id/publish', (req, res) => {
    const groups = db.data.groups ?? [];
    const idx = groups.findIndex((g) => g.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: '班別不存在' });
    if (groups[idx].coachId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: '無權限' });
    }
    groups[idx].publishedAt = new Date().toISOString();
    groups[idx].updatedAt = new Date().toISOString();
    db.persist();
    auditLog(req, 'publish_group', { groupId: groups[idx].id, groupName: groups[idx].name });
    res.json({ group: { ...groups[idx], phase: getGroupPhase(groups[idx]) } });
  });

  // ── 報到 QR Code ──────────────────────────────────────────
  // 產生／重新產生報到代碼。重新產生會讓舊代碼立即失效（單一代碼欄位，非多代碼列表）。
  router.post('/groups/:id/join-code', (req, res) => {
    const groups = db.data.groups ?? [];
    const idx = groups.findIndex((g) => g.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: '班別不存在' });
    if (groups[idx].coachId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: '無權限' });
    }
    groups[idx].joinCode = generateJoinCode(db);
    groups[idx].joinCodeCreatedAt = new Date().toISOString();
    // 產生報到 QR 的目的就是讓學員現場掃碼馬上作答；若還沒設定開始時間，
    // 直接開啟，避免學員到現場掃了碼卻看到「尚未開放作答」而卡住。
    let autoOpened = false;
    if (!groups[idx].startDate) {
      groups[idx].startDate = new Date().toISOString();
      autoOpened = true;
    }
    groups[idx].updatedAt = new Date().toISOString();
    db.persist();
    auditLog(req, 'generate_join_code', { groupId: groups[idx].id, groupName: groups[idx].name, autoOpened });
    res.json({ group: { ...groups[idx], phase: getGroupPhase(groups[idx]) }, autoOpened });
  });

  // 撤銷報到代碼（可逆——之後仍可重新產生新的代碼）。
  router.delete('/groups/:id/join-code', (req, res) => {
    const groups = db.data.groups ?? [];
    const idx = groups.findIndex((g) => g.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: '班別不存在' });
    if (groups[idx].coachId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: '無權限' });
    }
    groups[idx].joinCode = null;
    groups[idx].joinCodeCreatedAt = null;
    groups[idx].updatedAt = new Date().toISOString();
    db.persist();
    auditLog(req, 'revoke_join_code', { groupId: groups[idx].id, groupName: groups[idx].name });
    res.json({ group: { ...groups[idx], phase: getGroupPhase(groups[idx]) } });
  });

  // 取消發布（可逆，admin 或該班 coach 皆可）。
  router.delete('/groups/:id/publish', (req, res) => {
    const groups = db.data.groups ?? [];
    const idx = groups.findIndex((g) => g.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: '班別不存在' });
    if (groups[idx].coachId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: '無權限' });
    }
    groups[idx].publishedAt = null;
    groups[idx].updatedAt = new Date().toISOString();
    db.persist();
    auditLog(req, 'unpublish_group', { groupId: groups[idx].id, groupName: groups[idx].name });
    res.json({ group: { ...groups[idx], phase: getGroupPhase(groups[idx]) } });
  });

  // ── 寄送催交提醒信（Sprint 6 驗收條件 6.5、6.6）───────────────
  // 對象判定跟前端 ProgressPanel 的「複製提醒訊息」一致：只看自評提交；還有人
  // 沒做課前就只催課前（課程還沒上，不該叫已做完課前的人去做課後），全員課前
  // 都完成後才改催課後。課前階段也會寄給「待加入」名單（已登錄 Email、尚未
  // 註冊）的人——他們顯然還沒作答，信裡的連結帶報到代碼，註冊完直接進班。
  router.post('/groups/:id/remind', asyncHandler(async (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: '班別不存在' });
    if (group.coachId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: '無權限' });
    }
    if (!isMailConfigured()) {
      return res.status(503).json({ code: 'CONFIG_ERROR', error: '尚未設定寄信服務，請聯絡管理員設定 SMTP。' });
    }
    // 不在施測期間內寄催交信沒有意義：學員點進去也會被擋在「尚未開放／已截止」。判斷在 lib/completion.js（客戶窗口共用）。
    const state = completionState(db, group);
    if (!state.open) {
      return res.status(409).json({ code: 'NOT_IN_PROGRESS', error: '目前不在施測期間，無法寄送提醒信。' });
    }
    const last = group.lastReminderSentAt ? new Date(group.lastReminderSentAt).getTime() : 0;
    const waitMs = last + REMINDER_COOLDOWN_MS - Date.now();
    if (waitMs > 0) {
      return res.status(429).json({
        code: 'REMINDER_COOLDOWN',
        error: `這個班 1 小時內已寄過提醒信，請 ${Math.ceil(waitMs / 60000)} 分鐘後再試。`,
        retryAfterSeconds: Math.ceil(waitMs / 1000),
      });
    }

    const phase = state.chasePre ? 'pre' : 'post';
    // 邀請制：還沒加入的人（邀請仍有效）也要催，信裡附他專屬的邀請連結。
    let recipients = [
      ...state.left.map((m) => ({ who: { userId: m.id }, name: m.name, email: m.email })),
      ...(state.chasePre ? state.invites.map((i) => ({ who: { inviteId: i.id }, name: i.name, email: i.email, link: inviteLink(i.code, appBaseUrl()) })) : []),
    ];
    // 已開放給客戶窗口的班：同一人 7 天最多 1 次，和窗口的催辦合併計算。
    const shared = isOpenToClient(db, group);
    const total = recipients.length;
    if (shared) recipients = recipients.filter((r) => !remindedRecently(db, group.id, r.who));
    const skippedRecent = total - recipients.length;

    if (recipients.length === 0) {
      return res.json({ phase, sent: 0, failed: [], skippedRecent, group: { ...group, phase: getGroupPhase(group) } });
    }

    const phaseLabel = phase === 'pre' ? '課前' : '課後';
    const failed = [];
    let sent = 0;
    // 一人一封（個人化稱呼，也不會把全班信箱互相曝光在收件人欄位）。
    const undo = shared ? recipients.map((r) => recordReminder(db, group.id, r.who, 'coach')) : [];
    for (const [i, r] of recipients.entries()) {
      const result = await sendMail({ to: r.email, ...buildReminderMail({ group, name: r.name, phaseLabel, link: r.link }) });
      if (result.ok) sent += 1;
      else { failed.push(r.email); undo[i]?.(); }
    }

    // 全部失敗（通常是 SMTP 設定錯）時不進冷卻，讓教練修好設定後可以馬上重試。
    if (sent > 0) {
      group.lastReminderSentAt = new Date().toISOString();
      group.updatedAt = group.lastReminderSentAt;
      db.persist();
    }
    auditLog(req, 'send_reminders', { groupId: group.id, phase, sent, failed: failed.length });
    res.json({ phase, sent, failed, skippedRecent, group: { ...group, phase: getGroupPhase(group) } });
  }));

  // Sprint T3：「學員 × 階段」狀態矩陣。目標、追蹤、羅盤他評只給人數（個人格 'class-only'），在這裡就不回個人狀態。
  router.get('/groups/:id/stage-matrix', (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: '班別不存在' });
    if (group.coachId !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: '無權限' });
    res.json(stageMatrixForGroup(db, group));
  });

  // Sprint T3：只寄「這個人」逾期的項目（信裡只列他自己逾期的階段）。1 小時內同一人只寄一次（記憶體內計時，重啟即清，不新增個資）。
  const personReminderAt = new Map();
  router.post('/groups/:id/members/:userId/remind', asyncHandler(async (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: '班別不存在' });
    if (group.coachId !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: '無權限' });
    if (!isMailConfigured()) return res.status(503).json({ code: 'CONFIG_ERROR', error: '尚未設定寄信服務，請聯絡管理員設定 SMTP。' });
    const userId = req.params.userId;
    if (!learnerIdsOf(db, group).includes(userId)) return res.status(404).json({ error: '這位不是這個班的受測者' });
    let stages = overdueStagesOf(db, group, userId);
    // 開放給客戶窗口的班：課前／課後的手動提醒和窗口合併，7 天最多 1 次；其他逾期項目照舊。
    const isMain = (s) => s.type === 'pre' || s.type === 'post';
    const shared = isOpenToClient(db, group);
    if (shared && stages.some(isMain) && remindedRecently(db, group.id, { userId })) {
      stages = stages.filter((s) => !isMain(s));
      if (!stages.length) return res.status(429).json({ code: 'REMINDED_RECENTLY', error: '這位學員 7 天內已經被提醒過（含客戶窗口的提醒），請過幾天再寄。' });
    }
    if (!stages.length) return res.status(409).json({ code: 'NOTHING_OVERDUE', error: '這位學員目前沒有逾期的項目，不需要提醒。' });
    const key = `${group.id}|${userId}`;
    const waitMs = (personReminderAt.get(key) ?? 0) + REMINDER_COOLDOWN_MS - Date.now();
    if (waitMs > 0) {
      return res.status(429).json({ code: 'REMINDER_COOLDOWN', error: `1 小時內已提醒過這位學員，請 ${Math.ceil(waitMs / 60000)} 分鐘後再試。`, retryAfterSeconds: Math.ceil(waitMs / 1000) });
    }
    const user = db.data.users.find((u) => u.id === userId);
    if (!user?.email || user.preferences?.notifyAssessment === false) {
      return res.json({ sent: 0, note: '沒有寄出（對方沒有可用的信箱，或已關閉通知）。' });
    }
    const undo = shared && stages.some(isMain) ? recordReminder(db, group.id, { userId }, 'coach') : null;
    const md = (ymd) => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`;
    const r = await sendMail({
      to: user.email,
      subject: `【${group.name}】還有項目已過截止日`,
      text: [
        `${user.name || '同學'} 你好：`,
        '',
        `在「${group.name}」裡，下面的項目已經過了截止日，還沒完成：`,
        ...stages.map((s) => `・${s.name}（截止 ${md(s.endDate)}）`),
        '',
        '如果還來得及，請盡快登入平台完成；有困難可以直接跟你的教練說。',
        `前往平台：${appBaseUrl()}/`,
        '',
        `（此信由評測平台代 ${group.coachName || '授課教練'} 寄出，只提醒你自己的項目。不想收到這類信，可到「個人設定 → 通知偏好」關閉「評測提醒」。）`,
      ].join('\n'),
    });
    if (r.ok) personReminderAt.set(key, Date.now());
    else undo?.();
    if (undo) db.persist();
    auditLog(req, 'send_member_reminder', { groupId: group.id, stages: stages.length, sent: r.ok ? 1 : 0 }); // 不記是哪位學員
    res.json({ sent: r.ok ? 1 : 0, stages: stages.map((s) => s.name) });
  }));

  // 提醒「還沒設定發展目標」的成員（Sprint 26）。教練看不到是哪幾位沒設定，只能對全體未設定者發送；
  // 尊重成員的「評測提醒」通知偏好；同班 1 小時冷卻；成員少於 3 位時不開放（等於點名）。
  router.post('/groups/:id/remind-goals', asyncHandler(async (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: '班別不存在' });
    if (group.coachId !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: '無權限' });
    if (!isMailConfigured()) {
      return res.status(503).json({ code: 'CONFIG_ERROR', error: '尚未設定寄信服務，請聯絡管理員設定 SMTP。' });
    }
    if (!learningOptionsOf(group).goals) return res.status(409).json({ code: 'GOALS_OFF', error: '這個班沒有開放「發展目標」，不寄這項提醒。' });
    const summary = goalSummaryForGroup(db, group);
    if (summary.hidden) {
      return res.status(409).json({ code: 'TOO_FEW', error: `班級成員少於 ${GOAL_MIN_N} 位，不開放這項提醒（避免等於點名個人）。` });
    }
    const last = group.lastGoalReminderSentAt ? new Date(group.lastGoalReminderSentAt).getTime() : 0;
    const waitMs = last + REMINDER_COOLDOWN_MS - Date.now();
    if (waitMs > 0) {
      return res.status(429).json({ code: 'REMINDER_COOLDOWN', error: `這個班 1 小時內已寄過提醒信，請 ${Math.ceil(waitMs / 60000)} 分鐘後再試。`, retryAfterSeconds: Math.ceil(waitMs / 1000) });
    }
    const recipients = membersWithoutGoal(db, group).filter((m) => m.email && m.preferences?.notifyAssessment !== false);
    let sent = 0;
    for (const m of recipients) {
      const r = await sendMail({
        to: m.email,
        subject: `【${group.name}】選一件事，開始你的第一步`,
        text: [
          `${m.name || '同學'} 您好：`,
          '',
          `您在「${group.name}」的評測報告已經有了，下一步是從結果裡選一件這兩週做得到的事。`,
          '登入平台、打開您的報告，按「就做這件事」就完成設定，只有您自己看得到。',
          '',
          `前往平台：${appBaseUrl()}/`,
          '',
          `（此信由評測平台代 ${group.coachName || '授課教練'} 寄出；已設定目標的人不會收到。不想收到這類信，可到「個人設定 → 通知偏好」關閉「評測提醒」。）`,
        ].join('\n'),
      });
      if (r.ok) sent += 1;
    }
    if (sent > 0) {
      group.lastGoalReminderSentAt = new Date().toISOString();
      db.persist();
    }
    auditLog(req, 'send_goal_reminders', { groupId: group.id, sent });
    res.json({ sent });
  }));

  // 教練工作台（Sprint 29）：每班的待辦人數（只有人數、沒有名單）。
  router.get('/workbench', (req, res) => {
    const closable = closableGroups(db, req.user);
    res.json({ groups: buildWorkbench(db, req.user), closable, timeline: buildTimeline(db, req.user, new Set(closable.map((c) => c.id))), mailConfigured: isMailConfigured() });
  });

  // 評語範本（Sprint 28）：存在教練帳號上，換電腦、換手機都在。整批取代；數量與長度有上限。
  const MAX_TEMPLATES = 30;
  const cleanTemplates = (input) => (Array.isArray(input) ? input : []).slice(0, MAX_TEMPLATES).map((t) => ({
    id: typeof t?.id === 'string' && t.id ? t.id.slice(0, 64) : randomUUID(),
    name: String(t?.name ?? '').trim().slice(0, 40),
    text: String(t?.text ?? '').slice(0, 2000),
    tips: (Array.isArray(t?.tips) ? t.tips : []).map((x) => String(x ?? '').slice(0, 300)).filter((x) => x.trim()).slice(0, 5),
  })).filter((t) => t.name && t.text.trim());
  router.get('/comment-templates', (req, res) => {
    res.json({ templates: cleanTemplates(req.user.commentTemplates) });
  });
  router.put('/comment-templates', (req, res) => {
    const templates = cleanTemplates(req.body?.templates);
    const user = db.data.users.find((u) => u.id === req.user.id);
    if (!user) return res.status(404).json({ error: '使用者不存在' });
    user.commentTemplates = templates;
    db.persist();
    res.json({ templates });
  });

  // 提醒「已被邀請、還沒完成」的評分者（Sprint 27）。只用在非嚴格隱私的 360° 題庫（如 70 題）：
  // 嚴格隱私題庫（領導力羅盤）連「誰完成了」都不能讓教練知道，所以這裡拒絕。
  // 教練只拿到寄出的人數，看不到評分者姓名；同班 1 小時冷卻；需 SMTP。
  router.post('/groups/:id/remind-raters', asyncHandler(async (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: '班別不存在' });
    if (group.coachId !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: '無權限' });
    if (isStrictPrivacy(group.assessmentId)) {
      return res.status(409).json({ code: 'STRICT_PRIVACY', error: '這份評量採嚴格隱私，不開放提醒評分者（避免洩漏誰已完成）。' });
    }
    if (!isMailConfigured()) {
      return res.status(503).json({ code: 'CONFIG_ERROR', error: '尚未設定寄信服務，請聯絡管理員設定 SMTP。' });
    }
    const last = group.lastRaterReminderSentAt ? new Date(group.lastRaterReminderSentAt).getTime() : 0;
    const waitMs = last + REMINDER_COOLDOWN_MS - Date.now();
    if (waitMs > 0) {
      return res.status(429).json({ code: 'REMINDER_COOLDOWN', error: `這個班 1 小時內已寄過提醒信，請 ${Math.ceil(waitMs / 60000)} 分鐘後再試。`, retryAfterSeconds: Math.ceil(waitMs / 1000) });
    }
    const pending = (db.data.raterInvites ?? [])
      .filter((i) => i.groupId === group.id && i.status !== 'revoked' && (i.usedPhases ?? []).length === 0);
    // 同一位評分者被多位受評者邀請時只寄一封，信裡列出要評的人數而不是姓名。
    const byRater = new Map();
    for (const inv of pending) byRater.set(inv.raterUserId, (byRater.get(inv.raterUserId) ?? 0) + 1);
    let sent = 0;
    for (const [raterId, count] of byRater) {
      const u = db.data.users.find((x) => x.id === raterId);
      if (!u?.email || u.disabled) continue;
      const r = await sendMail({
        to: u.email,
        subject: `【${group.name}】請完成您被邀請的 360° 評分`,
        text: [
          `${u.name || '您'} 您好：`,
          '',
          `您在「${group.name}」有 ${count} 份 360° 評分尚未完成。您的評分只會以類別（主管／同儕／部屬）彙總呈現，不會列出姓名。`,
          '登入平台後，到「360° 評測」就能看到要評的對象。',
          '',
          `前往平台：${appBaseUrl()}/`,
          '',
          `（此信由評測平台代 ${group.coachName || '授課教練'} 寄出；已完成的評分不會再收到提醒。）`,
        ].join('\n'),
      });
      if (r.ok) sent += 1;
    }
    if (sent > 0) {
      group.lastRaterReminderSentAt = new Date().toISOString();
      db.persist();
    }
    auditLog(req, 'send_rater_reminders', { groupId: group.id, sent });
    res.json({ sent });
  }));

  // 產出報告時留紀錄（Sprint 27；C2 擴充）。只記「哪一種報告、什麼時候」，不含任何個人資料：
  //   batch360＝360° 批次匯出（沒帶 kind 的舊前端視為這一種）、client＝班級報告客戶版、coach＝班級報告教練版、
  //   diagnosis＝羅盤的班級組織診斷。最後產出時間放在班級的 reportExports，結案前的檢查清單要用（closeSummary）。
  // 瀏覽器沒辦法知道使用者最後有沒有真的存成 PDF，所以記的是「按下列印／存為 PDF 的時間」。
  const REPORT_EXPORT_KINDS = new Set(['batch360', 'client', 'coach', 'diagnosis']);
  router.post('/groups/:id/report-export', (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: '班別不存在' });
    if (group.coachId !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: '無權限' });
    const kind = req.body?.kind === undefined ? 'batch360' : String(req.body.kind);
    if (!REPORT_EXPORT_KINDS.has(kind)) return res.status(400).json({ error: '報告類型不正確' });
    const count = Math.max(0, Math.min(500, Math.floor(Number(req.body?.count) || 0)));
    group.reportExports = { ...(group.reportExports ?? {}), [kind]: { at: new Date().toISOString() } };
    db.persist();
    if (kind === 'batch360') auditLog(req, 'export_360_batch', { groupId: group.id, count });
    else auditLog(req, 'export_group_report', { groupId: group.id, kind });
    res.json({ ok: true });
  });

  // 批量匯入名單。
  router.post('/groups/:id/roster', (req, res) => {
    const groups = db.data.groups ?? [];
    const group = groups.find((g) => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: '班別不存在' });
    if (group.coachId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: '無權限' });
    }
    const { entries } = req.body ?? {};
    if (!Array.isArray(entries)) return res.status(400).json({ error: '名單格式不正確' });

    const emailRe = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
    const invitesData = (db.data.memberInvites ??= []);
    // added＝直接加入（管理員）；invited＝已有帳號、發了班級邀請等本人接受；
    // pending＝新建了邀請連結給尚未註冊的人；existing＝已經有有效邀請（沿用，不重複建立）。
    const result = { added: 0, pending: 0, invited: 0, existing: 0, invalid: [] };

    for (const raw of entries) {
      const email = (raw.email || '').trim().toLowerCase();
      const name = (raw.name || '').trim();
      if (!emailRe.test(email)) { result.invalid.push(raw.email || '(空白)'); continue; }
      const existing = db.data.users.find((u) => u.email === email && u.role !== 'admin');
      if (existing?.disabled) { result.invalid.push(email); continue; }
      if (existing) {
        if (group.memberIds.includes(existing.id)) continue;
        if (req.user.role === 'admin') { group.memberIds.push(existing.id); result.added += 1; continue; }
        // 已有帳號：教練只能邀請，本人接受才加入。
        const split = splitNewMembers(db, group, [...group.memberIds, existing.id], req.user);
        if (split.invitedIds.length > 0) result.invited += 1;
      } else {
        // 尚未註冊：建立專屬邀請（Sprint 19）。同班同 Email 已有「未過期、未使用」的邀請就沿用。
        const alive = invitesData.find((i) => i.groupId === group.id && i.email === email && inviteState(i) === 'invited');
        if (alive) {
          if (name && !alive.name) alive.name = name.slice(0, 100);
          result.existing += 1;
        } else {
          invitesData.push(newMemberInvite(db.data, { groupId: group.id, email, name, createdBy: req.user.id }));
          result.pending += 1;
        }
      }
    }
    group.updatedAt = new Date().toISOString();
    db.persist();
    auditLog(req, 'import_roster', { groupId: group.id, groupName: group.name, added: result.added, invited: result.invited, pending: result.pending, existing: result.existing });
    res.json({ group, result, memberInvites: listMemberInvites(group.id) });
  });

  // ── 學員邀請管理（Sprint 19）─────────────────────────────────
  // 重新產生：換一組新碼並把期限重設為 14 天（舊連結立即失效）。已加入的不能重新產生。
  router.post('/groups/:id/member-invites/:inviteId/regenerate', (req, res) => {
    const group = manageInvite(req, res);
    if (!group) return;
    const inv = (db.data.memberInvites ?? []).find((i) => i.id === req.params.inviteId && i.groupId === group.id);
    if (!inv || inv.status === 'revoked') return res.status(404).json({ error: '邀請不存在' });
    if (inv.status === 'joined') return res.status(409).json({ code: 'ALREADY_JOINED', error: '這位學員已經加入了，不需要重新邀請。' });
    inv.code = generateInviteCode(db.data);
    inv.expiresAt = inviteExpiry();
    db.persist();
    auditLog(req, 'regenerate_member_invite', { groupId: group.id, inviteId: inv.id });
    res.json({ memberInvite: inviteForCoach(inv, appBaseUrl()) });
  });

  // 撤銷：連結立即失效，名單不再顯示（資料保留供稽核）。已加入者撤銷不會把人移出班級。
  router.delete('/groups/:id/member-invites/:inviteId', (req, res) => {
    const group = manageInvite(req, res);
    if (!group) return;
    const inv = (db.data.memberInvites ?? []).find((i) => i.id === req.params.inviteId && i.groupId === group.id);
    if (inv && inv.status === 'invited') {
      inv.status = 'revoked';
      inv.revokedAt = new Date().toISOString();
      db.persist();
      auditLog(req, 'revoke_member_invite', { groupId: group.id, inviteId: inv.id });
    }
    res.json({ ok: true });
  });

  // 寄送邀請信（沒給 inviteIds 就寄這個班所有「有效、尚未加入」的邀請）。SMTP 沒設定時回 503，
  // 前端據此停用按鈕；其餘邀請功能（複製連結、匯出）完全不受影響。
  router.post('/groups/:id/member-invites/send', asyncHandler(async (req, res) => {
    const group = manageInvite(req, res);
    if (!group) return;
    if (!isMailConfigured()) {
      return res.status(503).json({ code: 'CONFIG_ERROR', error: '尚未設定寄信服務（SMTP），請先用「複製連結」或「匯出連結清單」自行寄出。' });
    }
    const ids = Array.isArray(req.body?.inviteIds) ? new Set(req.body.inviteIds) : null;
    const targets = (db.data.memberInvites ?? []).filter((i) => i.groupId === group.id
      && inviteState(i) === 'invited' && (!ids || ids.has(i.id)));
    let sent = 0;
    const failed = [];
    for (const inv of targets) {
      const result = await sendMail({ to: inv.email, ...inviteMailOf(group, inv) });
      if (result.ok) {
        sent += 1;
        inv.lastSentAt = new Date().toISOString();
        inv.sendCount = (inv.sendCount ?? 0) + 1;
      } else failed.push(inv.email);
    }
    if (sent > 0) db.persist();
    auditLog(req, 'send_member_invites', { groupId: group.id, sent, failed: failed.length });
    res.json({ sent, failed, memberInvites: listMemberInvites(group.id) });
  }));

  // 結案前先看會封存什麼：成員、作答、會談、未完成的邀請（只有人數）。
  router.get('/groups/:id/close-summary', (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: '班別不存在' });
    if (group.coachId !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: '無權限' });
    res.json({ summary: closeSummary(db, group) });
  });

  // 「刪除班別」改成「結案並封存」（Sprint A2）：資料全部保留，班級變唯讀（不能再產報告、寄信），報到碼與邀請失效。
  // 真正的刪除只留給管理員（admin.js 的 DELETE /admin/groups/:id，且要先封存）。路徑維持 DELETE /groups/:id 以相容舊前端。
  router.delete('/groups/:id', (req, res) => {
    const group = (db.data.groups ?? []).find((g) => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: '班別不存在' });
    if (group.coachId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: '無權限' });
    }
    const summary = closeSummary(db, group);
    archiveGroup(db, group, { reason: ARCHIVE_REASON_CLOSED, actor: { id: req.user.id, email: req.user.email } });
    db.persist();
    res.json({ ok: true, archived: true, summary });
  });

  return router;
}
