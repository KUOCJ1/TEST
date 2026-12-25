import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { auditLog } from '../lib/helpers.js';
import { pruneFunnelStates } from '../lib/funnel.js';
import { POLICY_VERSION } from '../lib/policy.js';
import {
  createLead, notifyNewLead, sendLeadReport, postLeadWebhook, publicReport, bookingConfig, LEAD_STATUSES,
} from '../lib/aiMaturity.js';

// 每個 IP 每 15 分鐘可以送出幾筆名單。講座現場多人共用同一個對外 IP，所以預設放到 60；
// 可用 CAMPAIGN_SUBMIT_LIMIT 調整。填錯（0、負數、非整數）一律用預設，不會變成全擋或不限。
const DEFAULT_SUBMIT_LIMIT = 60;
const submitLimit = () => {
  const n = Number(process.env.CAMPAIGN_SUBMIT_LIMIT);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_SUBMIT_LIMIT;
};

// 行銷活動：中小企業 AI 成熟度快速評估（見 lib/aiMaturity.js）。
// 公開端點掛在 /api/public/ai-maturity；管理端點掛在 /api/admin/campaign-leads（只有管理員）。
export function createCampaignPublicRouter({ db }) {
  const router = Router();
  const submitLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: process.env.AUTH_RATE_LIMIT ? 10000 : submitLimit(),
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: '送出次數過多，請稍後再試' },
  });
  const readLimiter = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false, message: { error: '請求過於頻繁，請稍後再試' } });

  router.get('/ai-maturity/config', readLimiter, (_req, res) => {
    res.json(bookingConfig());
  });

  router.post('/ai-maturity/leads', submitLimiter, (req, res) => {
    // 機器人陷阱：真人看不到這個欄位，有填就當作成功但不存。
    if (typeof req.body?.website === 'string' && req.body.website.trim()) return res.status(201).json({ ok: true });
    const out = createLead(db, req.body, { policyVersion: POLICY_VERSION });
    if (!out.ok) return res.status(out.status).json({ code: out.code, error: out.error });
    const { lead } = out;
    // 通知、報告信與 webhook 都在背景跑，失敗不影響填答者拿到報告。
    Promise.allSettled([notifyNewLead(lead), sendLeadReport(lead), postLeadWebhook(lead)]).then((rs) => {
      const failed = rs.filter((r) => r.status === 'rejected' || r.value?.ok === false && r.value?.code !== 'NOT_CONFIGURED' && r.value?.code !== 'CONFIG_ERROR');
      if (failed.length) console.error('[campaign] 名單通知有失敗', lead.id, failed.map((r) => r.value?.code ?? r.reason?.message));
    });
    res.status(201).json({ id: lead.id, result: lead.result, ...bookingConfig() });
  });

  router.get('/ai-maturity/report/:id', readLimiter, (req, res) => {
    const lead = (db.data.campaignLeads ?? []).find((l) => l.id === req.params.id);
    if (!lead) return res.status(404).json({ code: 'NOT_FOUND', error: '找不到這份報告' });
    res.json({ ...publicReport(lead), ...bookingConfig() });
  });

  return router;
}

export function createCampaignAdminRouter({ db, requireAuth, requireAdmin }) {
  const router = Router();
  router.use(requireAuth, requireAdmin);

  router.get('/campaign-leads', (_req, res) => {
    const leads = [...(db.data.campaignLeads ?? [])].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json({ leads });
  });

  router.patch('/campaign-leads/:id', (req, res) => {
    const lead = (db.data.campaignLeads ?? []).find((l) => l.id === req.params.id);
    if (!lead) return res.status(404).json({ error: '找不到這筆名單' });
    const { status, note, isTest } = req.body ?? {};
    if (typeof isTest === 'boolean') lead.isTest = isTest; // 手動標記或取消「測試資料」
    if (status !== undefined) {
      if (!LEAD_STATUSES.includes(status)) return res.status(400).json({ error: '狀態不正確' });
      lead.status = status;
    }
    if (note !== undefined) lead.note = typeof note === 'string' ? note.trim().slice(0, 500) : '';
    lead.updatedAt = new Date().toISOString();
    db.persist();
    res.json({ lead });
  });

  // 刪除（例如當事人要求刪除）：留稽核，只記 id 不記內容。
  router.delete('/campaign-leads/:id', (req, res) => {
    const before = (db.data.campaignLeads ?? []).length;
    db.data.campaignLeads = (db.data.campaignLeads ?? []).filter((l) => l.id !== req.params.id);
    if (db.data.campaignLeads.length === before) return res.status(404).json({ error: '找不到這筆名單' });
    pruneFunnelStates(db); // 備註可能含個人資料：這家公司已經沒有任何聯絡資料時，帳戶狀態一起刪
    db.persist();
    auditLog(req, 'delete_campaign_lead', { leadId: req.params.id });
    res.json({ ok: true });
  });

  return router;
}
