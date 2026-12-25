// 中小企業 AI 成熟度快速評估（行銷活動，2026-12）。
//
// 訪客免註冊作答（/ai-check）→ 前端先顯示簡要分數 → 留資料才拿到完整報告與 30 分鐘免費諮詢預約。
// 伺服器只在留資料時收到作答，並自己重算結果（不信任前端分數）。名單存在 campaignLeads，
// 不連結任何帳號；送出時寄通知信給活動窗口、寄報告給填答者，並（有設定時）POST 到外部 webhook（例如 Google Sheet）。
//
// 題目結構（題號 → 面向）與等級門檻在這裡；題目文字在前端 src/survey/data/aiMaturity.js。
// 兩邊的一致性由 src/test/ai-maturity.test.jsx 檢查，改一邊要改另一邊。
import { looksLikeTest, looksLikeTestName, testKeyOk } from './testData.js';
import { randomUUID } from 'node:crypto';
import { isMailConfigured, sendMail, appBaseUrl } from './mailer.js';

export const CAMPAIGN_ID = 'ai-maturity';
export const CAMPAIGN_PATH = '/ai-check';

export { DIMENSIONS, ITEM_IDS, LEVELS, SIZE_OPTIONS, scoreAiMaturity } from './aiMaturityItems.js';
import { ITEM_IDS, SIZE_OPTIONS, scoreAiMaturity } from './aiMaturityItems.js';

const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 清洗聯絡資料；缺必填回 { error }。 */
export function sanitizeContact(input) {
  const c = {
    name: text(input?.name, 40),
    company: text(input?.company, 80),
    title: text(input?.title, 40),
    size: SIZE_OPTIONS.includes(input?.size) ? input.size : '',
    email: text(input?.email, 120).toLowerCase(),
    phone: text(input?.phone, 40),
    industry: text(input?.industry, 40),
    painPoint: text(input?.painPoint, 120),
  };
  const missing = [['name', '姓名'], ['company', '公司名稱'], ['title', '職稱'], ['size', '員工人數'], ['email', 'Email'], ['phone', '電話或 LINE ID']]
    .filter(([k]) => !c[k]).map(([, label]) => label);
  if (missing.length) return { error: `請填寫：${missing.join('、')}` };
  if (!EMAIL_RE.test(c.email)) return { error: 'Email 格式不正確' };
  return { contact: c };
}

const sourceOf = (s) => {
  const out = {};
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'ref']) {
    const v = text(s?.[k], 60);
    if (v) out[k] = v;
  }
  return out;
};

/**
 * 建立一筆名單。
 * @returns {{ok:true, lead} | {ok:false, status:number, code:string, error:string}}
 */
export function createLead(db, body, { policyVersion, now = Date.now() } = {}) {
  const result = scoreAiMaturity(body?.answers);
  if (!result) return { ok: false, status: 400, code: 'INVALID_ANSWERS', error: '每一題都要作答（1–5）' };
  const c = sanitizeContact(body?.contact);
  if (c.error) return { ok: false, status: 400, code: 'INVALID_CONTACT', error: c.error };
  if (body?.consent?.privacy !== true) {
    return { ok: false, status: 400, code: 'CONSENT_REQUIRED', error: '請先勾選同意隱私權政策與聯絡方式' };
  }
  const answers = Object.fromEntries(ITEM_IDS.map((id) => [id, body.answers[id]]));
  const lead = {
    id: randomUUID(),
    campaign: CAMPAIGN_ID,
    createdAt: new Date(now).toISOString(),
    contact: c.contact,
    answers,
    result,
    consent: { privacy: true, marketing: body.consent.marketing === true, policyVersion, at: new Date(now).toISOString() },
    source: sourceOf(body?.source),
    status: 'new',
  };
  if (looksLikeTest(c.contact) || looksLikeTestName(c.contact?.company) || testKeyOk(body?.testKey)) lead.isTest = true; // 測試資料隔離
  (db.data.campaignLeads ??= []).push(lead);
  db.persist();
  return { ok: true, lead };
}

export const LEAD_STATUSES = ['new', 'contacted', 'booked', 'closed'];
export const STATUS_LABELS = { new: '新名單', contacted: '已聯絡', booked: '已預約', closed: '結案' };

// ── 通知與串接 ─────────────────────────────────────────────
const notifyTo = () => process.env.CAMPAIGN_NOTIFY_EMAIL || process.env.ADMIN_EMAIL || '';
export const bookingUrl = () => {
  const u = process.env.CAMPAIGN_BOOKING_URL ?? '';
  return /^https:\/\//.test(u) ? u : '';
};
/**
 * 嵌入活動頁的 Google 預約頁（CAMPAIGN_BOOKING_EMBED_URL）：只接受 Google 日曆預約時間表的網址，
 * 並補上 gv=true（Google 只允許帶這個參數的網址被嵌在別的網站）。不符合時回空字串，改用按鈕。
 */
export const bookingEmbedUrl = () => {
  const raw = process.env.CAMPAIGN_BOOKING_EMBED_URL ?? '';
  let u;
  try { u = new URL(raw); } catch { return ''; }
  if (u.protocol !== 'https:' || u.hostname !== 'calendar.google.com' || !u.pathname.startsWith('/calendar/appointments/')) return '';
  u.searchParams.set('gv', 'true');
  return u.toString();
};
export const bookingConfig = () => ({ bookingUrl: bookingUrl(), bookingEmbedUrl: bookingEmbedUrl() });

function leadSummaryLines(lead) {
  const c = lead.contact;
  return [
    `姓名：${c.name}`, `公司：${c.company}`, `職稱：${c.title}`, `員工人數：${c.size}`,
    `Email：${c.email}`, `電話／LINE：${c.phone}`,
    `產業：${c.industry || '（未填）'}`, `最想解決的 AI 痛點：${c.painPoint || '（未填）'}`,
    '',
    `成熟度：${lead.result.level.name}（${lead.result.score} 分，平均 ${lead.result.average}）`,
    ...lead.result.dimensions.map((d) => `  ${d.name}：${d.average}`),
    '',
    `同意接收後續活動資訊：${lead.consent.marketing ? '是' : '否'}`,
    `來源：${Object.entries(lead.source).map(([k, v]) => `${k}=${v}`).join('、') || '（直接進站）'}`,
    `時間：${lead.createdAt}`,
  ];
}

/** 寄通知信給活動窗口（CAMPAIGN_NOTIFY_EMAIL，沒設定時用 ADMIN_EMAIL）。 */
export async function notifyNewLead(lead, { send = sendMail, configured = isMailConfigured() } = {}) {
  const to = notifyTo();
  if (!configured || !to) return { ok: false, code: 'CONFIG_ERROR' };
  return send({
    to,
    subject: `新名單：${lead.contact.company} ${lead.contact.name}（AI 成熟度 ${lead.result.level.name}）`,
    text: ['AI 成熟度快速評估有一筆新名單：', '', ...leadSummaryLines(lead), '', `管理後台：${appBaseUrl()}/admin`].join('\n'),
  });
}

/** 寄報告摘要給填答者（交易型：對方剛送出、要求拿報告）。 */
export async function sendLeadReport(lead, { send = sendMail, configured = isMailConfigured() } = {}) {
  if (!configured) return { ok: false, code: 'CONFIG_ERROR' };
  const r = lead.result;
  const book = bookingUrl();
  return send({
    to: lead.contact.email,
    subject: `${lead.contact.company} 的 AI 成熟度評估結果：${r.level.name}`,
    text: [
      `${lead.contact.name} 您好：`,
      '',
      `感謝您完成「免費 AI 成熟度量表」。${lead.contact.company} 目前落在「${r.level.name}」（${r.score} 分）。`,
      '',
      '各面向平均（1–5）：',
      ...r.dimensions.map((d) => `  ${d.name}：${d.average}`),
      '',
      `完整報告（含建議先做的三件事）：${appBaseUrl()}${CAMPAIGN_PATH}?report=${lead.id}`,
      '',
      '想進一步聊聊，請依序完成兩步：',
      '',
      '1. 先做深度版「企業 AI 成熟度評測」（約 9 分鐘），顧問會先看過，30 分鐘就能直接談做法。請用這個 Email 開始，不用設密碼：',
      `${appBaseUrl()}/company-check`,
      '',
      ...(book ? ['2. 預約 30 分鐘免費線上診斷聊：', book] : ['2. 我們的顧問會在 2 個工作天內與您聯絡，安排 30 分鐘免費線上診斷聊。']),
      '',
      '（這封信是您在評估頁留下聯絡資料後寄出的。如需更正或刪除資料，請直接回覆本信。）',
    ].join('\n'),
  });
}

/** POST 到外部 webhook（CAMPAIGN_WEBHOOK_URL，例如 Google Apps Script 寫入 Google Sheet）。失敗不影響送出。 */
export async function postLeadWebhook(lead, { url = process.env.CAMPAIGN_WEBHOOK_URL, fetchImpl = globalThis.fetch } = {}) {
  if (!url || !/^https:\/\//.test(url)) return { ok: false, code: 'NOT_CONFIGURED' };
  const payload = {
    id: lead.id, campaign: lead.campaign, createdAt: lead.createdAt,
    ...lead.contact,
    level: lead.result.level.name, score: lead.result.score, average: lead.result.average,
    ...Object.fromEntries(lead.result.dimensions.map((d) => [`dim_${d.id}`, d.average])),
    marketingConsent: lead.consent.marketing,
    ...lead.source,
  };
  try {
    const res = await fetchImpl(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    return { ok: false, code: 'SEND_ERROR', error: err?.message ?? String(err) };
  }
}

/** 給填答者自己看完整報告（只回結果與公司名稱，不回聯絡資料）。 */
export function publicReport(lead) {
  return { company: lead.contact.company, createdAt: lead.createdAt, result: lead.result };
}
