import { Router } from 'express';
import { auditLog } from '../lib/helpers.js';
import { FUNNEL_STATUSES, buildFunnel, marketingRecipients, applyAccountState } from '../lib/funnel.js';

// 名單漏斗（Sprint D3）：活動名單（/ai-check）＋企業成熟度「同意顧問聯繫」的名單，合併成一家公司一列。
// 只有管理員。狀態、備註、下次聯繫日是帳戶（公司）層級；改狀態時，同一家公司底下的活動名單也同步成同一個狀態。
const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime());

export function createFunnelAdminRouter({ db, requireAuth, requireAdmin }) {
  const router = Router();
  router.use('/funnel', requireAuth, requireAdmin);

  router.get('/funnel', (req, res) => {
    const f = buildFunnel(db, { includeTest: req.query.includeTest === '1' });
    res.json({ ...f, statuses: FUNNEL_STATUSES });
  });

  router.patch('/funnel/accounts', (req, res) => {
    const { keys, status, note, nextContactAt } = req.body ?? {};
    if (!Array.isArray(keys) || keys.length === 0 || keys.some((k) => typeof k !== 'string' || !k)) return res.status(400).json({ error: '缺少帳戶資訊' });
    const account = buildFunnel(db, { includeTest: true }).accounts.find((a) => a.keys.some((k) => keys.includes(k)));
    if (!account) return res.status(404).json({ error: '找不到這個名單，可能已被刪除' });
    const patch = {};
    if (status !== undefined) { if (!FUNNEL_STATUSES.includes(status)) return res.status(400).json({ error: '狀態不正確' }); patch.status = status; }
    if (note !== undefined) { if (typeof note !== 'string') return res.status(400).json({ error: '備註格式不正確' }); if (note.trim().length > 500) return res.status(400).json({ error: '備註最多 500 字' }); patch.note = note.trim(); }
    if (nextContactAt !== undefined) {
      if (nextContactAt !== null && nextContactAt !== '' && !isDay(nextContactAt)) return res.status(400).json({ error: '下次聯繫日格式不正確' });
      patch.nextContactAt = nextContactAt || null;
    }
    if (Object.keys(patch).length === 0) return res.json({ account });
    applyAccountState(db, account, patch, req.user.id);
    if (patch.status) {
      // 活動名單本身也有狀態欄位（匯出與舊畫面用）：同一家公司底下的活動名單一併改成一樣的狀態。
      const ids = new Set(account.entries.filter((e) => e.source === 'campaign').map((e) => e.id));
      for (const l of db.data.campaignLeads ?? []) if (ids.has(l.id)) { l.status = patch.status; l.updatedAt = new Date().toISOString(); }
    }
    db.persist();
    auditLog(req, 'funnel.update', { fields: Object.keys(patch), status: patch.status ?? undefined });
    const updated = buildFunnel(db, { includeTest: true }).accounts.find((a) => a.keys.some((k) => keys.includes(k)));
    res.json({ account: updated });
  });

  // 行銷寄送名單：只有明確勾了「同意活動資訊」的人。每次匯出留稽核（只記筆數）。
  router.get('/funnel/marketing-recipients', (req, res) => {
    const { accounts } = buildFunnel(db, { includeTest: false });
    const recipients = marketingRecipients(accounts);
    auditLog(req, 'funnel.exportMarketing', { count: recipients.length });
    res.json({ recipients });
  });

  return router;
}
