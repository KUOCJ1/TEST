import { refreshResultsInPlace } from '../data/assessments/refreshResult';

const BASE = import.meta.env.VITE_API_BASE || '/api';
export const API_BASE = BASE;

async function request(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      credentials: 'include',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('無法連線到伺服器，請稍後再試');
  }

  let data = null;
  try { data = await res.json(); } catch { /* no json */ }

  if (!res.ok) {
    const err = new Error(data?.error || `請求失敗（${res.status}）`);
    err.status = res.status;
    err.code = data?.code;
    err.data = data;
    throw err;
  }
  // 作答結果裡存的是送出當下的構面名稱與等級說明；改用目前題庫文字顯示（見 refreshResult.js）。
  return refreshResultsInPlace(data);
}

export const api = {
  // 回傳完整 { user, joinedGroup }：joinedGroup 只有帶了有效報到代碼時才會有值，
  // 供呼叫端（AuthContext）判斷要不要直接導去對應的評量。
  register: (payload) => request('/auth/register', { method: 'POST', body: payload }),
  login: (payload) => request('/auth/login', { method: 'POST', body: payload }),
  // Google 登入與第一次登入的會員資料（Sprint 52）
  authProviders: () => request('/auth/providers'),
  googleLogin: (payload) => request('/auth/google', { method: 'POST', body: payload }),
  // 專用入口（/company-check）：Email 登入連結，不用設密碼。
  requestEntryLink: (payload) => request('/auth/entry-link', { method: 'POST', body: payload }),
  verifyEntryLink: (token) => request('/auth/entry-link/verify', { method: 'POST', body: { token } }),
  linkGoogle: (credential) => request('/auth/google/link', { method: 'POST', body: { credential } }).then((d) => d.user),
  completeOnboarding: (payload) => request('/auth/onboarding', { method: 'POST', body: payload }).then((d) => d.user),
  logout: () => request('/auth/logout', { method: 'POST' }),
  // 既有用戶補同意隱私權政策與服務條款（Sprint 12）。
  acceptPolicy: () => request('/auth/consent', { method: 'POST', body: { accept: true } }).then((d) => d.user),
  me: () => request('/auth/me').then((d) => d.user),
  // 啟動時查登入狀態：未登入回 { user: null }（200），不會在 console 留 401。
  session: () => request('/auth/session').then((d) => d.user),
  // Email 驗證（推廣期）：點信裡的連結時呼叫（可不登入）；登入後可重寄。
  // DISC 同事風格對照（推廣期）
  styleCompare: () => request('/style-compare'),
  createCompareLink: () => request('/style-compare/link', { method: 'POST' }).then((d) => d.link),
  revokeCompareLink: () => request('/style-compare/link', { method: 'DELETE' }),
  acceptCompare: (code) => request('/style-compare/accept', { method: 'POST', body: { code } }),
  removeComparePair: (id) => request(`/style-compare/pairs/${id}`, { method: 'DELETE' }),
  publicCompareInfo: (code) => request(`/public/style-compare/${encodeURIComponent(code)}`),
  verifyEmail: (token) => request('/auth/verify-email', { method: 'POST', body: { token } }),
  resendVerifyEmail: () => request('/auth/verify-email/send', { method: 'POST' }),
  updateProfile: (payload) => request('/auth/profile', { method: 'PATCH', body: payload }).then((d) => d.user),
  changePassword: (payload) => request('/auth/password', { method: 'POST', body: payload }),
  forgotPassword: (email) => request('/auth/forgot-password', { method: 'POST', body: { email } }),
  requestSetPassword: () => request('/auth/password/set-request', { method: 'POST' }),
  resetPassword: (payload) => request('/auth/reset-password', { method: 'POST', body: payload }),

  assessments: () => request('/assessments').then((d) => d.assessments),
  assessmentContent: () => request('/assessments/content').then((d) => d.content),
  benchmark: (assessmentId) => request(`/assessments/${assessmentId}/benchmark`),
  // dimensionIds 可傳多個（一次評測結果常有不只一個值得延伸的構面），回傳
  // [{ dimensionId, articles }]，跟傳入順序一致。
  features: () => request('/features').then((d) => d.features),
  // 主管角色（docs/MANAGER_ROLE.md；開關關閉時一律 404）
  team: () => request('/team').then((d) => d.members),
  teamMember: (id, groupId) => request(`/team/${encodeURIComponent(id)}${groupId ? `?groupId=${encodeURIComponent(groupId)}` : ''}`),
  teamPlan: (id, groupId) => request(`/team/${encodeURIComponent(id)}/plan?groupId=${encodeURIComponent(groupId)}`).then((d) => d.plan),
  decidePlan: (id, groupId, body) => request(`/team/${encodeURIComponent(id)}/plan/decision`, { method: 'POST', body: { groupId, ...body } }).then((d) => d.plan),
  addTeamPlanNote: (id, groupId, text, goal = {}) => request(`/team/${encodeURIComponent(id)}/plan/notes`, { method: 'POST', body: { groupId, text, ...goal } }).then((d) => d.plan),
  previewRemind: (id, body) => request(`/team/${encodeURIComponent(id)}/remind/preview`, { method: 'POST', body }),
  remindMember: (id, body) => request(`/team/${encodeURIComponent(id)}/remind`, { method: 'POST', body }),
  coachPlan: (groupId, learnerId) => request(`/coach/groups/${groupId}/plans/${encodeURIComponent(learnerId)}`).then((d) => d.plan),
  adminManagers: () => request('/admin/managers').then((d) => d.assignments),
  myPlans: () => request('/team/my-plans'),
  savePlanDraft: (groupId, body) => request(`/team/my-plans/${groupId}/draft`, { method: 'PUT', body }),
  discardPlanDraft: (groupId) => request(`/team/my-plans/${groupId}/draft`, { method: 'DELETE' }),
  submitPlan: (groupId) => request(`/team/my-plans/${groupId}/submit`, { method: 'POST' }),
  setPlanProgress: (groupId, body) => request(`/team/my-plans/${groupId}/progress`, { method: 'PATCH', body }),
  completePlan: (groupId) => request(`/team/my-plans/${groupId}/complete`, { method: 'POST' }),
  addPlanNote: (groupId, text, itemId) => request(`/team/my-plans/${groupId}/notes`, { method: 'POST', body: { text, ...(itemId && { itemId }) } }),
  managerInviteInfo: (code) => request(`/team/invite/${encodeURIComponent(code)}`),
  acceptManagerInvite: (code) => request(`/team/invite/${encodeURIComponent(code)}/accept`, { method: 'POST', body: { acceptPledge: true } }),
  myManagers: () => request('/team/my-managers').then((d) => d.managers),
  setManagerShare: (id, assessmentId, shared) => request(`/team/my-managers/${id}/shares`, { method: 'PUT', body: { assessmentId, shared } }).then((d) => d.manager),
  groupManagers: (groupId) => request(`/coach/groups/${groupId}/managers`),
  previewManagers: (groupId, rows) => request(`/coach/groups/${groupId}/managers/preview`, { method: 'POST', body: { rows } }),
  importManagers: (groupId, rows) => request(`/coach/groups/${groupId}/managers`, { method: 'POST', body: { rows } }),
  reassignManager: (groupId, id, body) => request(`/coach/groups/${groupId}/managers/${id}`, { method: 'PATCH', body }),
  removeManager: (groupId, id) => request(`/coach/groups/${groupId}/managers/${id}`, { method: 'DELETE' }),
  sendManagerInvites: (groupId, inviteId) => request(`/coach/groups/${groupId}/managers/send`, { method: 'POST', body: inviteId ? { inviteId } : {} }),
  // 客戶窗口（docs/CLIENT_PM_ROLE.md）
  clientPmStatus: () => request('/client-pm/status'),
  clientPmViewers: () => request('/client-pm/mine').then((d) => d.viewers),
  clientInviteInfo: (code) => request(`/client-pm/invite/${encodeURIComponent(code)}`),
  acceptClientInvite: (code) => request(`/client-pm/invite/${encodeURIComponent(code)}/accept`, { method: 'POST', body: { acceptPledge: true } }),
  clientPm: () => request('/client-pm'),
  clientPmGroup: (id) => request(`/client-pm/groups/${encodeURIComponent(id)}`),
  setClientDigest: (off) => request('/client-pm/digest', { method: 'PUT', body: { off } }),
  previewClientRemind: (id, ref) => request(`/client-pm/groups/${encodeURIComponent(id)}/remind/preview`, { method: 'POST', body: { ref } }),
  sendClientRemind: (id, ref) => request(`/client-pm/groups/${encodeURIComponent(id)}/remind`, { method: 'POST', body: { ref } }),
  projectClientPms: (projectId) => request(`/coach/projects/${projectId}/client-pms`),
  inviteClientPm: (projectId, body) => request(`/coach/projects/${projectId}/client-pms`, { method: 'POST', body }),
  updateClientPm: (projectId, id, body) => request(`/coach/projects/${projectId}/client-pms/${id}`, { method: 'PATCH', body }),
  sendClientPmInvite: (projectId, id) => request(`/coach/projects/${projectId}/client-pms/${id}/send`, { method: 'POST' }),
  removeClientPm: (projectId, id) => request(`/coach/projects/${projectId}/client-pms/${id}`, { method: 'DELETE' }),
  previewClientRoster: (id, rows) => request(`/client-pm/groups/${encodeURIComponent(id)}/roster/preview`, { method: 'POST', body: { rows } }),
  importClientRoster: (id, rows) => request(`/client-pm/groups/${encodeURIComponent(id)}/roster`, { method: 'POST', body: { rows } }),
  removeClientMember: (id, ref) => request(`/client-pm/groups/${encodeURIComponent(id)}/remove`, { method: 'POST', body: { ref } }),
  restoreClientMember: (id, ref) => request(`/client-pm/groups/${encodeURIComponent(id)}/restore`, { method: 'POST', body: { ref } }),
  setClientManager: (id, body) => request(`/client-pm/groups/${encodeURIComponent(id)}/manager`, { method: 'POST', body }),
  clientPmReport: (id) => request(`/client-pm/groups/${encodeURIComponent(id)}/report`),
  groupClientReport: (id) => request(`/coach/groups/${id}/client-report`),
  releaseClientReport: (id) => request(`/coach/groups/${id}/client-report`, { method: 'POST' }),
  withdrawClientReport: (id) => request(`/coach/groups/${id}/client-report`, { method: 'DELETE' }),
  clientPmUsage: () => request('/admin/client-pm-usage').then((d) => d.usage),
  coachPrep: (groupId, payload) => request(`/coach/groups/${groupId}/prep`, { method: 'POST', body: payload }).then((d) => d.draft),
  // 這筆結果適用的學習發展方式（依所屬班級設定）與教練自備教材。
  learningOptions: ({ assessmentId, submissionId } = {}) => {
    const params = new URLSearchParams({ ...(assessmentId && { assessmentId }), ...(submissionId && { submissionId }) });
    return request(`/learning-options?${params.toString()}`);
  },
  learningResources: (assessmentId, dimensionIds, submissionId = null) => {
    const params = new URLSearchParams({ assessmentId, ...(submissionId && { submissionId }) });
    dimensionIds.forEach((id) => params.append('dimensionId', id));
    return request(`/learning-resources?${params.toString()}`)
      .then((d) => d.byDimension)
      .catch(() => []); // 非必要的附加功能，任何失敗都不能讓報告頁面壞掉。
  },
  // fire-and-forget：呼叫端不 await，記錄失敗也不該影響文章正常開啟。
  trackArticleClick: (payload) => request('/learning-resources/track-click', { method: 'POST', body: payload }).catch(() => {}),
  adminLearningResourceStats: () => request('/admin/learning-resources/stats').then((d) => d.stats),
  adminAssessments: () => request('/admin/assessments').then((d) => d.assessments),
  toggleAssessment: (id, enabled) =>
    request(`/admin/assessments/${id}`, { method: 'PATCH', body: { enabled } }).then((d) => d.assessment),

  // 專案範本（客戶專案開班用）：教練讀清單；管理員維護。
  coachProjectTemplates: () => request('/coach/project-templates').then((d) => d.templates),
  adminProjectTemplates: () => request('/admin/project-templates').then((d) => d.templates),
  createProjectTemplate: (body) => request('/admin/project-templates', { method: 'POST', body }).then((d) => d.template),
  updateProjectTemplate: (id, body) => request(`/admin/project-templates/${id}`, { method: 'PUT', body }).then((d) => d.template),
  deleteProjectTemplate: (id) => request(`/admin/project-templates/${id}`, { method: 'DELETE' }),

  createSubmission: (payload) =>
    request('/submissions', { method: 'POST', body: payload }).then((d) => d.submission),
  mySubmissions: () => request('/submissions/me').then((d) => d.submissions),
  // 課後學習成效問卷（ai-course-post）：撤回／重新同意 30、60 天追蹤信；教練端取得班級彙總（只含彙總、不含姓名）。
  setCourseFollowUp: (consent) => request('/course-survey/follow-up', { method: 'PATCH', body: { consent } }),
  // 課後問卷的 30／60 天追蹤問卷：我的狀態、送出。
  getMyFollowUps: () => request('/course-follow-ups/me'),
  submitFollowUp: (stage, answers) => request(`/course-follow-ups/${stage}`, { method: 'POST', body: { answers } }),
  getCourseSurveySummary: (groupId) => request(`/coach/groups/${groupId}/course-survey`),
  // 360° 開放題（Sprint 46）：伺服器已套用匿名門檻。
  // 行銷活動：中小企業 AI 成熟度快速評估（免登入）
  aiMaturityConfig: () => request('/public/ai-maturity/config'),
  submitAiMaturity: (body) => request('/public/ai-maturity/leads', { method: 'POST', body }),
  aiMaturityReport: (id) => request(`/public/ai-maturity/report/${encodeURIComponent(id)}`),
  // 管理員工作台（D1）與名單漏斗（D3：活動名單＋企業評測的顧問聯繫名單，一家公司一列）
  adminWorkbench: () => request('/admin/workbench'),
  // 身分還原的候選名單：只有真的有嚴格隱私他評資料的受評者（D4）
  revealCandidates: (assessmentId) => request(`/admin/reveal-candidates?assessmentId=${encodeURIComponent(assessmentId)}`).then((d) => d.candidates ?? []),
  adminFunnel: (includeTest = false) => request(`/admin/funnel${includeTest ? '?includeTest=1' : ''}`),
  adminUpdateFunnelAccount: (body) => request('/admin/funnel/accounts', { method: 'PATCH', body }).then((d) => d.account),
  adminMarketingRecipients: () => request('/admin/funnel/marketing-recipients').then((d) => d.recipients ?? []),
  campaignLeads: () => request('/admin/campaign-leads').then((d) => d.leads ?? []),
  updateCampaignLead: (id, body) => request(`/admin/campaign-leads/${id}`, { method: 'PATCH', body }).then((d) => d.lead),
  deleteCampaignLead: (id) => request(`/admin/campaign-leads/${id}`, { method: 'DELETE' }),
  // 企業 AI 成熟度評測（company_ai_maturity）：受測者端與管理員端
  companyMaturityConfig: () => request('/company-maturity/config'),
  companyMaturityMe: () => request('/company-maturity/me'),
  companyMaturityNotice: () => request('/company-maturity/notice', { method: 'POST' }),
  saveCompanyMaturityDraft: (body) => request('/company-maturity/draft', { method: 'PUT', body }),
  submitCompanyMaturity: (version) => request('/company-maturity/submit', { method: 'POST', body: { version } }).then((d) => d.report),
  companyMaturityResult: (id) => request(`/company-maturity/results/${encodeURIComponent(id)}`).then((d) => d.report),
  adminCompanyMaturityResponses: (includeTest = false) => request(`/admin/company-maturity/responses${includeTest ? '?includeTest=1' : ''}`).then((d) => d.responses ?? []),
  adminCompanyMaturitySheet: (id) => request(`/admin/company-maturity/responses/${encodeURIComponent(id)}`).then((d) => d.sheet),
  // 面談紀錄（C3-3）：顧問面談後留下的紀錄，掛在企業作答底下，只有管理員
  adminCompanyMeetings: (responseId) => request(`/admin/company-maturity/responses/${encodeURIComponent(responseId)}/meetings`).then((d) => d.meetings),
  adminCreateCompanyMeeting: (responseId, body) => request(`/admin/company-maturity/responses/${encodeURIComponent(responseId)}/meetings`, { method: 'POST', body }).then((d) => d.meeting),
  adminUpdateCompanyMeeting: (meetingId, body) => request(`/admin/company-maturity/meetings/${encodeURIComponent(meetingId)}`, { method: 'PATCH', body }).then((d) => d.meeting),
  adminDeleteCompanyMeeting: (meetingId) => request(`/admin/company-maturity/meetings/${encodeURIComponent(meetingId)}`, { method: 'DELETE' }),
  adminDeleteCompanyMaturity: (id) => request(`/admin/company-maturity/responses/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  adminAssignCompanyProject: (id, projectId) => request(`/admin/company-maturity/responses/${encodeURIComponent(id)}/project`, { method: 'PUT', body: { projectId } }),
  adminCompanyComparison: (projectId, includeTest = false) => request(`/admin/company-maturity/projects/${encodeURIComponent(projectId)}/comparison${includeTest ? '?includeTest=1' : ''}`).then((d) => d.comparison),
  aiGroupSummary: (groupId) => request(`/ai-individual/groups/${encodeURIComponent(groupId)}/summary`),
  aiClassAverage: (submissionId) => request(`/ai-individual/class-average/${encodeURIComponent(submissionId)}`).then((d) => d.dimensions),
  adminCompanyMaturityConfig: () => request('/admin/company-maturity/config'),
  adminSaveCompanyMaturityConfig: (settings) => request('/admin/company-maturity/config', { method: 'PUT', body: { settings } }),
  adminResetCompanyMaturityConfig: () => request('/admin/company-maturity/config/reset', { method: 'POST' }),
  // 追蹤 360°（Sprint 51）
  myPulse: (assessmentId) => request(`/pulse360/me?${new URLSearchParams({ assessmentId })}`),
  startPulse: (body) => request('/pulse360', { method: 'POST', body }).then((d) => d.pulse),
  cancelPulse: (id) => request(`/pulse360/${id}`, { method: 'DELETE' }),
  pulsesToRate: () => request('/pulse360/to-rate').then((d) => d.items ?? []),
  submitPulse: (id, body) => request(`/pulse360/${id}/responses`, { method: 'POST', body }),
  rateePulses: (rateeId, assessmentId) => request(`/pulse360/ratee/${rateeId}?${new URLSearchParams({ assessmentId })}`).then((d) => d.pulses ?? []),
  rateeComments: (rateeId, assessmentId) => request(`/submissions/ratee/${rateeId}/comments?${new URLSearchParams({ assessmentId })}`).then((d) => d.comments ?? []),
  rateeSubmissions: (rateeId, assessmentId, opts = {}) => {
    const qs = new URLSearchParams({ assessmentId, ...(opts.deanonymize ? { deanonymize: '1' } : {}) });
    return request(`/submissions/ratee/${rateeId}?${qs}`).then((d) => d.submissions);
  },

  setCompassManagerShare: (granted) =>
    request('/auth/compass-manager-share', { method: 'PUT', body: { granted } }).then((d) => d.user),

  // 他評邀請（領導力羅盤等嚴格隱私題庫）：受評者或教練發出邀請，評分者才能評。
  raterInvitesMine: () => request('/rater-invites/mine'),
  groupRaterInvites: (groupId) => request(`/rater-invites/group/${groupId}`).then((d) => d.invites),
  createRaterInvite: (payload) => request('/rater-invites', { method: 'POST', body: payload }).then((d) => d.invite),
  deleteRaterInvite: (id) => request(`/rater-invites/${id}`, { method: 'DELETE' }),
  // 班級邀請：教練邀請已有帳號的人入班，本人接受才加入。
  groupInvites: () => request('/groups/invites').then((d) => d.invites),
  acceptGroupInvite: (id) => request(`/groups/invites/${id}/accept`, { method: 'POST' }),
  declineGroupInvite: (id) => request(`/groups/invites/${id}/decline`, { method: 'POST' }),
  coachCancelGroupInvite: (groupId, inviteId) => request(`/coach/groups/${groupId}/invites/${inviteId}`, { method: 'DELETE' }),

  adminOverview: () => request('/admin/overview'),
  health: () => request('/health'),
  adminSystemStatus: () => request('/admin/system-status'),
  adminMarkTestUser: (id, isTest) => request(`/admin/users/${id}/test`, { method: 'PATCH', body: { isTest } }),
  adminArchivedGroups: () => request('/admin/archived-groups').then((d) => d.groups ?? []),
  adminTestAi: () => request('/admin/ai-status/test', { method: 'POST' }),
  // AI 營運員（docs/AI_OPERATOR_API.md）：金鑰、待核准、最近活動。
  operatorKeys: () => request('/admin/ai-operator/keys'),
  operatorCreateKey: (payload) => request('/admin/ai-operator/keys', { method: 'POST', body: payload }),
  operatorRevokeKey: (id) => request(`/admin/ai-operator/keys/${id}`, { method: 'DELETE' }),
  operatorApprovals: () => request('/admin/ai-operator/approvals'),
  operatorApprove: (id) => request(`/admin/ai-operator/approvals/${id}/approve`, { method: 'POST' }),
  operatorReject: (id) => request(`/admin/ai-operator/approvals/${id}/reject`, { method: 'POST' }),
  operatorActivity: () => request('/admin/ai-operator/activity'),
  // 稽核紀錄（只讀）與管理員還原嚴格隱私題庫的評分者身分（要填理由，會寫入稽核紀錄）。
  adminAuditLog: ({ action = '', actor = '', before = '', limit = 50 } = {}) => {
    const qs = new URLSearchParams({ limit: String(limit), ...(action && { action }), ...(actor && { actor }), ...(before && { before }) });
    return request(`/admin/audit-log?${qs}`);
  },
  revealRaters: (rateeId, payload) => request(`/submissions/ratee/${rateeId}/reveal`, { method: 'POST', body: payload }),
  adminAssessmentContent: (id) => request(`/admin/assessment-content/${id}`).then((d) => d.content),
  adminSaveContentDraft: (id, overrides) =>
    request(`/admin/assessment-content/${id}/draft`, { method: 'PUT', body: { overrides } }).then((d) => d.content),
  adminDiscardContentDraft: (id) =>
    request(`/admin/assessment-content/${id}/draft`, { method: 'DELETE' }).then((d) => d.content),
  adminPublishContent: (id, note) =>
    request(`/admin/assessment-content/${id}/publish`, { method: 'POST', body: { note } }).then((d) => d.content),
  adminRollbackContent: (id, version, note) =>
    request(`/admin/assessment-content/${id}/rollback`, { method: 'POST', body: { version, note } }).then((d) => d.content),
  batchImport: (payload) => request('/admin/batch-import', { method: 'POST', body: payload }),
  // 移除某份評量「批次匯入」的作答（學員自己填的不受影響），回傳 { removed }。
  // 移除前預覽：{ count, ratees:[{name,email}] }。
  countImportedSubmissions: (assessmentId) => request(`/admin/batch-import/${assessmentId}`),
  deleteImportedSubmissions: (assessmentId) => request(`/admin/batch-import/${assessmentId}`, { method: 'DELETE' }),
  setUserRole: (userId, role) =>
    request(`/admin/users/${userId}/role`, { method: 'PATCH', body: { role } }).then((d) => d.user),
  endUserTrial: (userId) =>
    request(`/admin/users/${userId}/trial`, { method: 'PATCH', body: { trial: false } }).then((d) => d.user),
  setUserDisabled: (userId, disabled) =>
    request(`/admin/users/${userId}/disabled`, { method: 'PATCH', body: { disabled } }).then((d) => d.user),
  transferGroup: (groupId, coachId) =>
    request(`/admin/groups/${groupId}/coach`, { method: 'PATCH', body: { coachId } }).then((d) => d.group),
  generateResetToken: (userId) =>
    request(`/admin/users/${userId}/reset-token`, { method: 'POST' }),

  coachOverview: () => request('/coach/overview'),
  groupExtra: (id, assessmentId) => request(`/coach/groups/${id}/extra/${assessmentId}`),
  // 全站名冊已移除（Sprint 11）：教練只能搜尋，至少 2 個字、最多 10 筆。
  coachUserSearch: (q) => request(`/coach/user-search?q=${encodeURIComponent(q)}`).then((d) => d.users),
  coachGroups: () => request('/coach/groups').then((d) => d.groups),
  createGroup: (payload) => request('/coach/groups', { method: 'POST', body: payload }).then((d) => d.group),
  getGroup: (id) => request(`/coach/groups/${id}`),
  applyStagesTemplate: (id, eventDate) => request(`/coach/groups/${id}/stages/apply-template`, { method: 'POST', body: { eventDate } }).then((d) => d.group),
  adminGroupRetestRisk: () => request('/admin/group-retest-risk'),
  updateGroup: (id, payload) => request(`/coach/groups/${id}`, { method: 'PUT', body: payload }).then((d) => d.group),
  // 「刪除班別」已改成結案並封存（資料保留）；函式名稱保留以相容既有呼叫。
  deleteGroup: (id) => request(`/coach/groups/${id}`, { method: 'DELETE' }),
  closeGroup: (id) => request(`/coach/groups/${id}`, { method: 'DELETE' }),
  groupCloseSummary: (id) => request(`/coach/groups/${id}/close-summary`).then((d) => d.summary),
  adminUnarchiveGroup: (id) => request(`/admin/groups/${id}/unarchive`, { method: 'POST' }),
  adminDeleteArchivedGroup: (id) => request(`/admin/groups/${id}`, { method: 'DELETE' }),
  importRoster: (id, entries) =>
    request(`/coach/groups/${id}/roster`, { method: 'POST', body: { entries } }),
  // 邀請制入班（Sprint 19）：每位學員一組專屬邀請連結，狀態與寄送紀錄見 docs/onboarding-invitations-spec.md。
  regenerateMemberInvite: (groupId, inviteId) =>
    request(`/coach/groups/${groupId}/member-invites/${inviteId}/regenerate`, { method: 'POST' }).then((d) => d.memberInvite),
  revokeMemberInvite: (groupId, inviteId) =>
    request(`/coach/groups/${groupId}/member-invites/${inviteId}`, { method: 'DELETE' }),
  // 沒給 inviteIds 就寄這個班所有有效、尚未加入的邀請。SMTP 沒設定時後端回 503（code: CONFIG_ERROR）。
  sendMemberInvites: (groupId, inviteIds) =>
    request(`/coach/groups/${groupId}/member-invites/send`, { method: 'POST', body: inviteIds ? { inviteIds } : {} }),
  // 排除／恢復「不列入統計」（掃碼報到先收後審用）：資料不刪除，只是不進班級報告、統計與匯出。
  setGroupExclusions: (id, userIds, excluded) => request(`/coach/groups/${id}/exclusions`, { method: 'PUT', body: { userIds, excluded } }).then((d) => d.group),
  setGroupExclusion: (id, userId, excluded) =>
    request(`/coach/groups/${id}/exclusions`, { method: 'PUT', body: { userId, excluded } }).then((d) => d.group),
  publishGroup: (id) => request(`/coach/groups/${id}/publish`, { method: 'POST' }).then((d) => d.group),
  unpublishGroup: (id) => request(`/coach/groups/${id}/publish`, { method: 'DELETE' }).then((d) => d.group),
  // 回傳 { phase, sent, failed:[email], group }；群組帶新的 lastReminderSentAt（冷卻用）。
  coachWorkbench: () => request('/coach/workbench'),
  commentTemplates: () => request('/coach/comment-templates').then((d) => d.templates),
  saveCommentTemplates: (templates) => request('/coach/comment-templates', { method: 'PUT', body: { templates } }).then((d) => d.templates),
  remindGroupRaters: (id) => request(`/coach/groups/${id}/remind-raters`, { method: 'POST' }),
  // kind：batch360（預設，360° 批次匯出）、client／coach（班級報告客戶版／教練版）、diagnosis（羅盤班級組織診斷）
  logReportExport: (id, count = 0, kind = 'batch360') => request(`/coach/groups/${id}/report-export`, { method: 'POST', body: { count, kind } }),
  groupStageMatrix: (id) => request(`/coach/groups/${id}/stage-matrix`),
  remindGroupMember: (id, userId) => request(`/coach/groups/${id}/members/${userId}/remind`, { method: 'POST' }),
  remindGroupGoals: (id) => request(`/coach/groups/${id}/remind-goals`, { method: 'POST' }),
  adminRetention: () => request('/admin/retention'),
  sendGroupReminders: (id) => request(`/coach/groups/${id}/remind`, { method: 'POST' }),

  upsertComment: (submissionId, payload) =>
    request(`/submissions/${submissionId}/comment`, { method: 'POST', body: payload }).then((d) => d.comment),
  deleteComment: (submissionId, commentId) =>
    request(`/submissions/${submissionId}/comment/${commentId}`, { method: 'DELETE' }),

  myGroups: () => request('/groups/mine').then((d) => d.groups),
  groupMembers: () => request('/groups/mine/members').then((d) => d.members),
  // 已登入使用者掃到（另一個）班級的 QR：直接加入，不需重新註冊/登入。
  joinGroup: (joinCode) => request('/groups/join', { method: 'POST', body: { joinCode } }).then((d) => d.joinedGroup),

  // 個人發展目標（僅本人可讀寫）
  myGoals: (assessmentId) =>
    request(`/goals${assessmentId ? `?assessmentId=${encodeURIComponent(assessmentId)}` : ''}`).then((d) => d.goals),
  createGoal: (body) => request('/goals', { method: 'POST', body }).then((d) => d.goal),
  // 課後四週微練習（Sprint 38，僅本人）
  // 本人的資料權利（Sprint 39）：下載我的資料（JSON）、申請刪除帳號（7 天內可取消）
  exportMyData: () => request('/me/export'),
  twoFactorStatus: () => request('/auth/2fa'),
  twoFactorSetup: () => request('/auth/2fa/setup', { method: 'POST' }),
  twoFactorEnable: (code) => request('/auth/2fa/enable', { method: 'POST', body: { code } }),
  twoFactorDisable: (password, code) => request('/auth/2fa/disable', { method: 'POST', body: { password, code } }),
  logoutAllDevices: () => request('/auth/logout-all', { method: 'POST' }),
  adminReset2fa: (userId) => request(`/admin/users/${userId}/2fa`, { method: 'DELETE' }),
  lineStatus: () => request('/me/line'),
  lineCreateCode: () => request('/me/line/code', { method: 'POST' }),
  lineUnlink: () => request('/me/line', { method: 'DELETE' }),
  // 有密碼的帳號傳密碼字串；用 Google 登入、沒有密碼的帳號傳 { confirmEmail }。
  requestDeletion: (secret) => request('/me/deletion', { method: 'POST', body: secret && typeof secret === 'object' ? secret : { password: secret } }).then((d) => d.user),
  cancelDeletion: () => request('/me/deletion/cancel', { method: 'POST' }).then((d) => d.user),
  // 教練會談與會後反思（Sprint 40）
  groupSessions: (groupId) => request(`/coach/groups/${groupId}/sessions`).then((d) => d.sessions),
  createSession: (groupId, body) => request(`/coach/groups/${groupId}/sessions`, { method: 'POST', body }).then((d) => d.session),
  updateSession: (id, body) => request(`/coach/sessions/${id}`, { method: 'PATCH', body }).then((d) => d.session),
  deleteSession: (id) => request(`/coach/sessions/${id}`, { method: 'DELETE' }),
  replyReflection: (sessionId, userId, text) => request(`/coach/sessions/${sessionId}/reflections/${userId}/reply`, { method: 'POST', body: { text } }).then((d) => d.session),
  myReflections: () => request('/reflections').then((d) => d.sessions),
  submitReflection: (sessionId, body) => request(`/reflections/${sessionId}`, { method: 'PUT', body }).then((d) => d.session),
  myPractice: () => request('/practice').then((d) => d.practice),
  startPractice: (body) => request('/practice', { method: 'POST', body }).then((d) => d.practice),
  markPracticeWeek: (week, done = true) => request(`/practice/weeks/${week}`, { method: 'POST', body: { done } }).then((d) => d.practice),
  stopPractice: () => request('/practice', { method: 'DELETE' }).then((d) => d.practice),
  updateGoal: (id, body) => request(`/goals/${id}`, { method: 'PATCH', body }).then((d) => d.goal),
  deleteGoal: (id) => request(`/goals/${id}`, { method: 'DELETE' }),
  // 發展閉環（Sprint 20）：延後檢視日、追蹤紀錄（一句話＋自評 1–5）。都回傳更新後的目標。
  snoozeGoal: (id, days = 7) => request(`/goals/${id}/snooze`, { method: 'POST', body: { days } }).then((d) => d.goal),
  addGoalCheckin: (id, body) => request(`/goals/${id}/checkins`, { method: 'POST', body }).then((d) => d.goal),
  removeGoalCheckin: (id, checkinId) => request(`/goals/${id}/checkins/${checkinId}`, { method: 'DELETE' }).then((d) => d.goal),
  adminDevelopmentFunnel: () => request('/admin/development-funnel'),
  // 完全公開、免登入：QR 報到連結在使用者登入前就要能顯示班級資訊。
  // 邀請連結落地頁：註冊前先查「誰邀請你加入哪個班」與被邀請的 Email（有邀請碼才查得到）。
  publicInviteInfo: (code) => request(`/public/invite/${encodeURIComponent(code)}`),
  // 已登入、還沒入班的人輸入邀請碼；Email 必須和邀請上的相同。
  redeemInvite: (code) => request('/invites/redeem', { method: 'POST', body: { code } }).then((d) => d.joinedGroup),
  publicJoinInfo: (code) => request(`/public/join/${encodeURIComponent(code)}`),

  // 我的學習清單（僅本人可讀寫，見 server/src/routes/readingList.js）
  myReadingList: () => request('/reading-list').then((d) => d.items),
  addToReadingList: (body) => request('/reading-list', { method: 'POST', body }).then((d) => d.item),
  markReadingListItem: (id, read) => request(`/reading-list/${id}`, { method: 'PATCH', body: { read } }).then((d) => d.item),
  removeReadingListItem: (id) => request(`/reading-list/${id}`, { method: 'DELETE' }),

  generateJoinCode: (groupId) =>
    request(`/coach/groups/${groupId}/join-code`, { method: 'POST' }),
  // 敬業度調查（docs/ENGAGEMENT_SURVEY.md）；受訪者的匿名填答不走這裡，見 engagement/answerClient.js。
  projects: () => request('/coach/projects'),
  createProject: (body) => request('/coach/projects', { method: 'POST', body }),
  updateProject: (id, body) => request(`/coach/projects/${id}`, { method: 'PATCH', body }),
  deleteProject: (id) => request(`/coach/projects/${id}`, { method: 'DELETE' }),
  assignToProject: (id, kind, itemId) => request(`/coach/projects/${id}/${kind}/${itemId}`, { method: 'PUT' }),
  unassignFromProject: (id, kind, itemId) => request(`/coach/projects/${id}/${kind}/${itemId}`, { method: 'DELETE' }),
  engagementList: (type = 'engagement') => request(`/engagement?surveyType=${type}`),
  engagementApproveBank: (version, surveyType = 'engagement') => request('/engagement/bank/approve', { method: 'POST', body: { version, surveyType } }).then((d) => d.bank),
  engagementCreate: (body) => request('/engagement', { method: 'POST', body }).then((d) => d.survey),
  leaderScenarios: (submissionId) => request(`/wpv-leader/scenarios/${submissionId}`),
  leaderScenarioSubmit: (submissionId, answers) => request(`/wpv-leader/scenarios/${submissionId}`, { method: 'POST', body: { answers } }),
  leaderGroupScenarios: (groupId) => request(`/wpv-leader/groups/${groupId}/scenarios`),
  leaderSettings: () => request('/admin/wpv-leader'),
  leaderSaveSettings: (body) => request('/admin/wpv-leader', { method: 'PUT', body }),
  engagementSettings: (type = 'wpv') => request(`/engagement/settings/${type}`).then((d) => d.settings),
  engagementSaveSettings: (settings, type = 'wpv') => request(`/engagement/settings/${type}`, { method: 'PUT', body: { settings } }).then((d) => d.settings),
  // 團隊負責人（心理安全感主管版，docs/PSYSAFE_SURVEY.md）
  psysafeMine: () => request('/psysafe/mine').then((d) => d.surveys),
  psysafeGet: (id) => request(`/psysafe/${id}`),
  psysafeAnswer: (id, answers) => request(`/psysafe/${id}/answers`, { method: 'PUT', body: { answers } }),
  engagementGet: (id) => request(`/engagement/${id}`),
  engagementCall: (id, path, method = 'POST', body = {}) => request(`/engagement/${id}${path}`, { method, body: method === 'GET' ? undefined : body }),
  revokeJoinCode: (groupId) =>
    request(`/coach/groups/${groupId}/join-code`, { method: 'DELETE' }).then((d) => d.group),
};
