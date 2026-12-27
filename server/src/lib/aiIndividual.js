// 個人 AI 應用力自評（ai-individual）的隱私規則與彙總，全部集中在這裡（docs/AI_INDIVIDUAL.md）。
//   - F4（曾把公司內部資料貼進個人 AI 帳號）的個人作答，任何端點都不回傳；5 人以上只給整體比例的區間（pastedBand），不給精確比例，不分部門、不分職務。
//   - 客戶端（客戶版報告、公司對照）只有 5 人以上的彙總。職務別只給人數，每類 5 人以上才列；不給各職務的分數，免得相減推回。
//   - 主管角色拿不到這份評量（lib/managerSummary.js 的白名單不含它）。
import { clientMinOf } from './clientThreshold.js';
import { mainVersion } from './comparable.js';
import { learnerIdsOf } from './learners.js';
import { scoreResponse } from './companyMaturity.js';

export const AI_ID = 'ai-individual';
export const AI_MIN = clientMinOf(AI_ID);
/** 高層與員工平均差多少才標示（參考值）。 */
export const GAP = 0.8;
const DIMS = ['A', 'B', 'C', 'D', 'E', 'F'];
const ITEM_IDS = DIMS.flatMap((d) => [1, 2, 3, 4].map((n) => `${d}${n}`));
export const JOBS = ['業務', '客服', '行政文書', '財務會計', '人資', '生產製造', '品保', '研發設計', '資訊', '管理職', '其他'];
export const FREQUENCY = ['沒有用', '每週 1–2 天', '每週 3–4 天', '幾乎每天'];
export const NEEDS = ['業務報價與開發', '客服與客戶溝通', '行政文書與報告', '財務會計與報表', '人資招募與訓練', '採購與庫存', '生產排程與品質', '研發設計', '資料分析與決策', '行銷內容', '其他'];
export const NEEDS_MAX = 3;

/** 送出時檢查並只留認得的欄位；缺漏或不合法回 null。 */
export function cleanAiAnswers(a) {
  if (!a || typeof a !== 'object') return null;
  if (!ITEM_IDS.every((id) => Number.isInteger(a[id]) && a[id] >= 1 && a[id] <= 5)) return null;
  const needs = Array.isArray(a.N1) ? [...new Set(a.N1)] : [];
  if (!JOBS.includes(a.P1) || !FREQUENCY.includes(a.P2) || !needs.length || needs.length > NEEDS_MAX || !needs.every((x) => NEEDS.includes(x))) return null;
  return { ...Object.fromEntries(ITEM_IDS.map((id) => [id, a[id]])), P1: a.P1, P2: a.P2, N1: needs };
}

/** 這份作答算不算這個班的：以本班名義送出（主要評量或附加問卷），或沒有班級歸屬、但和本班主要評量相同（同 coachScope）。 */
const belongs = (g, s) => (s.surveyGroupId ? s.surveyGroupId === g.id : s.groupId ? s.groupId === g.id : g.assessmentId === AI_ID);

/** 這些班裡，每位學員最近一次的自評（不含測試帳號與封存班；同一版題庫）。 */
export function submissionsOf(db, groups, { includeTest = false } = {}) {
  const testIds = new Set((db.data.users ?? []).filter((u) => u.isTest).map((u) => u.id)); const latest = new Map();
  for (const g of groups) {
    if (g.archivedAt) continue;
    const learners = new Set(learnerIdsOf(db, g).filter((id) => includeTest || !testIds.has(id)));
    for (const s of db.data.submissions ?? []) {
      if (s.assessmentId !== AI_ID || (s.raterType ?? 'self') !== 'self' || !learners.has(s.userId) || !belongs(g, s)) continue;
      const prev = latest.get(s.userId); if (!prev || new Date(s.createdAt) > new Date(prev.createdAt)) latest.set(s.userId, s);
    }
  }
  return mainVersion([...latest.values()]);
}
/** 單一班級：整班都是測試帳號時照算（示範與測試用），否則測試帳號不算進人數。 */
function classSubmissions(db, g) {
  const users = new Map((db.data.users ?? []).map((u) => [u.id, u]));
  return submissionsOf(db, [g], { includeTest: learnerIdsOf(db, g).every((id) => users.get(id)?.isTest) });
}

const HIDDEN = { hidden: true, min: AI_MIN };
const pct = (k, n) => Math.round((k / n) * 100);
/** F4 的比例只給四級區間。5 人以上時，「全部都有」和「差一個人」同一級、「全部沒有」和「只有一個人」同一級；
 *  級距改細（例如 5% 一級）就會在 100% 時揭露每一個人，不要改。 */
export const pastedBand = (k, n) => (k * 4 >= n * 3 ? '75% 以上' : k * 2 >= n ? '50–74%' : k * 4 >= n ? '25–49%' : '未滿 25%');
const share = (options, subs, pick) => options.map((label) => ({ label, percent: pct(subs.filter((s) => pick(s).includes(label)).length, subs.length) }));
const needsShare = (subs) => share(NEEDS, subs, (s) => s.answers?.N1 ?? []);

/** 班級彙總。不到 5 人什麼數字都不給。 */
export function classSummary(db, group) {
  const subs = classSubmissions(db, group);
  if (subs.length < AI_MIN) return HIDDEN;
  const jobs = JOBS.map((label) => ({ label, n: subs.filter((s) => s.answers?.P1 === label).length })).filter((x) => x.n >= AI_MIN);
  const answered = subs.filter((s) => Number.isInteger(s.answers?.F4));
  return {
    n: subs.length, jobs, frequency: share(FREQUENCY, subs, (s) => [s.answers?.P2]), needs: needsShare(subs),
    pastedBand: answered.length >= AI_MIN ? pastedBand(answered.filter((s) => s.answers.F4 >= 4).length, answered.length) : null,
  };
}

/** 給本人看的班級平均：3 人以上才給（一般學員端規則），只有各構面平均。 */
export function classAverageFor(db, submission, min) {
  const group = (db.data.groups ?? []).find((g) => !g.archivedAt && (g.memberIds ?? []).includes(submission.userId) && belongs(g, submission));
  const subs = group ? classSubmissions(db, group) : [];
  return subs.length >= min ? dimensionAverages(subs).map((d) => ({ id: d.id, percent: d.avg * 20 })) : null;
}

function dimensionAverages(subs) {
  return DIMS.map((id) => {
    const v = subs.map((s) => (s.result?.dimensions ?? []).find((d) => d.id === id)?.average).filter(Number.isFinite);
    return { id, avg: v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null };
  });
}

const gapNote = (d) => (d >= GAP ? '高層看法明顯較樂觀' : d <= -GAP ? '員工走得比公司快' : null);

/** 公司對照：高層（企業版完整版最近一份）與員工（5 人以上）。只帶構面平均與 N1，不帶旗標、燈號、追問、預備單。 */
export function companyComparison(db, project, settings, { includeTest = false } = {}) {
  const responses = (db.data.companyMaturityResponses ?? []).filter((r) => r.status === 'submitted' && r.projectId === project.id && (includeTest || !r.isTest))
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  const full = responses.find((r) => r.version === 'full');
  const exec = full ? { submittedAt: full.submittedAt, dims: scoreResponse(full, settings).dims.map((d) => ({ id: d.id, name: d.name, avg: d.avg })), needs: full.n?.n1 ?? [] } : null;
  const subs = submissionsOf(db, (db.data.groups ?? []).filter((g) => g.projectId === project.id), { includeTest });
  const staff = subs.length < AI_MIN ? HIDDEN : { n: subs.length, dims: dimensionAverages(subs), needs: needsShare(subs) };
  const gaps = exec && !staff.hidden ? exec.dims.map((d) => {
    const s = staff.dims.find((x) => x.id === d.id)?.avg;
    if (d.avg == null || s == null) return { id: d.id, diff: null, note: null };
    const diff = Math.round((d.avg - s) * 100) / 100; return { id: d.id, diff, note: gapNote(diff) };
  }) : null;
  return { project: { id: project.id, name: project.name }, exec, starterOnly: !full && responses.length > 0, staff, gaps, threshold: GAP };
}
