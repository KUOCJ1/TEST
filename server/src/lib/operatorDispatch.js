// 營運員執行既有功能的方式：直接呼叫既有路由的處理函式（in-process），不是 HTTP 轉發，也不是另寫一份邏輯。
//
// 為什麼不重寫：建班、改日期、報到碼、提醒信…已經有完整的驗證、封存擋下、冷卻、稽核。另寫一份一定會慢慢分岔
// （這次修的「我的分析」就是各元件各寫一份的後果）。這裡只做三件事：
//   1) 以「方法＋路徑」精確找到既有的處理函式（找不到就丟錯，不會落到別的路由）；
//   2) 用假的 req／res 呼叫，req.user 是營運員專用的代理身分，req.operator 讓稽核紀錄寫成 ai_operator；
//   3) 呼叫前後的白名單（輸入欄位、輸出欄位）由 routes/operator.js 的端點宣告負責。
// 既有路由原本的 requireAuth／requireCoach 中介層（讀 cookie）在這裡完全不會執行；router.param 的封存檢查也不會執行，
// 所以每個端點自己要先擋封存班（見 routes/operator.js 的 guardGroup）。

export const OPERATOR_USER_ID = 'ai_operator';

/** 營運員呼叫既有處理函式時的代理身分：admin 角色讓「這個班是不是你的」之類的所有權檢查放行。 */
export function operatorUser(key) {
  return {
    id: OPERATOR_USER_ID,
    role: 'admin',
    name: 'AI 營運員',
    email: 'ai-operator@system.invalid',
    operatorKeyId: key?.keyId ?? null,
  };
}

/** 在 router 的路由堆疊裡，以精確的 method＋path 找出處理函式鏈（略過 router.use 的中介層）。 */
export function findHandlers(router, method, path) {
  const m = method.toLowerCase();
  for (const layer of router.stack) {
    if (layer.route && layer.route.path === path && layer.route.methods[m]) {
      return layer.route.stack.map((l) => l.handle);
    }
  }
  throw new Error(`找不到既有路由 ${method.toUpperCase()} ${path}`);
}

function mockRes(finish) {
  const res = {
    statusCode: 200,
    locals: {},
    status(c) { res.statusCode = c; return res; },
    set() { return res; },
    setHeader() { return res; },
    header() { return res; },
    cookie() { return res; },
    clearCookie() { return res; },
    type() { return res; },
    json(body) { finish({ status: res.statusCode, body }); return res; },
    send(body) { finish({ status: res.statusCode, body }); return res; },
    end() { finish({ status: res.statusCode, body: undefined }); return res; },
  };
  return res;
}

/**
 * 依序執行處理函式鏈，回傳 { status, body }。
 * 處理函式丟出的錯誤會往上丟（由呼叫端轉成 500，內容不回給營運員）。
 */
export function runHandlers(handlers, { db, user, params = {}, body = {}, query = {}, ip = null, operator = null, method = 'POST' }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (r) => { if (!settled) { settled = true; resolve(r); } };
    const req = {
      user, params, body, query, ip, operator, method,
      headers: {}, cookies: {}, auditDb: db, originalUrl: '/api/operator', get: () => undefined,
    };
    const res = mockRes(finish);
    let i = 0;
    const next = (err) => {
      if (err) { settled = true; return reject(err); }
      const h = handlers[i++];
      if (!h) return finish({ status: res.statusCode, body: undefined });
      try {
        const r = h(req, res, next);
        if (r && typeof r.catch === 'function') r.catch((e) => { settled = true; reject(e); });
      } catch (e) { settled = true; reject(e); }
      return undefined;
    };
    next();
  });
}

/** 把一個 router 包成 call(method, path, args)。 */
export function createDispatcher(router, db) {
  return (method, path, args) => runHandlers(findHandlers(router, method, path), { db, method: method.toUpperCase(), ...args });
}
