import { Router } from 'express';
import {
  activeLinkOf, getOrCreateLink, revokeLink, acceptLink, pairsFor, removePair, discStyleOf,
} from '../lib/styleCompare.js';
import { appBaseUrl } from '../lib/mailer.js';

// DISC 同事風格對照（見 lib/styleCompare.js）。
const linkView = (link) => (link ? { code: link.code, url: `${appBaseUrl()}/?compare=${link.code}`, expiresAt: link.expiresAt } : null);

export function createStyleCompareRouter({ db, requireAuth }) {
  const router = Router();

  router.get('/style-compare', requireAuth, (req, res) => {
    res.json({ link: linkView(activeLinkOf(db, req.user.id)), myStyle: discStyleOf(db, req.user.id), pairs: pairsFor(db, req.user.id) });
  });

  // 取得（沒有就建立）自己的對照連結。要先做過 DISC，對方才看得到你的風格。
  router.post('/style-compare/link', requireAuth, (req, res) => {
    if (!discStyleOf(db, req.user.id)) return res.status(409).json({ code: 'NEED_DISC', error: '先完成 DISC 行為風格評測，才能邀請同事比較。' });
    res.json({ link: linkView(getOrCreateLink(db, req.user)) });
  });

  // 收回連結：之後點這條連結的人不能再加入；已經建立的對照不受影響（要個別取消）。
  router.delete('/style-compare/link', requireAuth, (req, res) => {
    revokeLink(db, req.user.id);
    res.json({ link: null });
  });

  router.post('/style-compare/accept', requireAuth, (req, res) => {
    const out = acceptLink(db, req.body?.code, req.user);
    if (!out.ok) return res.status(out.status).json({ code: out.code, error: out.error });
    res.status(out.existed ? 200 : 201).json({ pairs: pairsFor(db, req.user.id), pairId: out.pair.id });
  });

  // 取消對照：任一方都可以；取消後雙方都看不到對方的風格。
  router.delete('/style-compare/pairs/:id', requireAuth, (req, res) => {
    if (!removePair(db, req.params.id, req.user.id)) return res.status(404).json({ code: 'NOT_FOUND', error: '找不到這組對照' });
    res.json({ pairs: pairsFor(db, req.user.id) });
  });

  return router;
}
