// CSP 與 Service Worker 本機走查：用 dist/ 起一個真的伺服器，Playwright 走過主要畫面，
// 收集「在指定 CSP 下會違規的項目」與 service worker 註冊結果。不連正式站、不改任何設定。
//
// 用法：npm run build && node scripts/csp-audit.mjs [--policy=current|file:<path>|"<policy string>"]
//   --policy=current  （預設）用 server/src/app.js 的 CSP（與 Nginx 的 Report-Only 同一組）
// 輸出：每個違規項目一行（指令、被擋的來源、出現的畫面），最後是 service worker 狀態。
import { chromium } from 'playwright';
import fs from 'node:fs';
import { createApp, CSP } from '../server/src/app.js';
import { createDb } from '../server/src/db.js';

const arg = process.argv.find((a) => a.startsWith('--policy='))?.slice('--policy='.length) ?? 'current';
const policy = arg === 'current' ? CSP : arg.startsWith('file:') ? fs.readFileSync(arg.slice(5), 'utf8').trim() : arg;
process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '000000000000-audit.apps.googleusercontent.com';
process.env.CAMPAIGN_BOOKING_URL = 'https://calendar.app.google/audit';
process.env.CAMPAIGN_BOOKING_EMBED_URL = 'https://calendar.google.com/calendar/appointments/schedules/audit?gv=true';

const db = createDb(':memory:');
const app = createApp({ db, jwtSecret: 'audit-secret-please-change', staticDir: 'dist', cspMode: 'off' });
const server = app.listen(0);
const base = `http://localhost:${server.address().port}`;

const violations = new Map();
const consoleErrors = [];
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await ctx.route('**/*', async (route) => {
  // Google 與其他外部主機：不真的連線（沙箱沒有外網），但請求仍會經過 CSP 檢查。
  const url = route.request().url();
  if (!url.startsWith(base)) return route.fulfill({ status: 204, body: '' });
  const res = await route.fetch();
  const headers = { ...res.headers(), 'content-security-policy-report-only': policy };
  return route.fulfill({ response: res, headers });
});
const page = await ctx.newPage();
let where = '/';
await page.addInitScript(() => {
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push({ d: e.violatedDirective, b: e.blockedURI, s: e.sourceFile ? new URL(e.sourceFile, location.href).pathname : '' }));
});
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`[${where}] ${m.text().slice(0, 200)}`); });
const collect = async () => {
  const list = await page.evaluate(() => { const l = window.__csp ?? []; window.__csp = []; return l; }).catch(() => []);
  for (const v of list) {
    const blocked = v.b === 'data' ? 'data:' : v.b === 'inline' ? "'inline'" : v.b.replace(/[?#].*$/, '');
    const key = `${v.d} | ${blocked}`;
    const e = violations.get(key) ?? { pages: new Set(), n: 0 };
    e.pages.add(where); e.n += 1; violations.set(key, e);
  }
};
const visit = async (path, fn) => { where = path; await page.goto(base + path, { waitUntil: 'networkidle' }).catch(() => {}); if (fn) await fn(); await page.waitForTimeout(400); await collect(); };

// 公開頁
for (const p of ['/', '/login', '/register', '/privacy', '/terms', '/ai-check']) await visit(p);
await visit('/login', async () => { await page.getByRole('button', { name: /Google/ }).first().click({ timeout: 2000 }).catch(() => {}); });

// 登入後
const email = `audit${Date.now()}@example.com`;
const reg = await ctx.request.post(`${base}/api/auth/register`, { data: { name: '稽核', email, password: 'abcdef12', acceptPolicy: true, company: 'X', title: 'Y' } });
if (!reg.ok()) console.error('註冊失敗', reg.status(), await reg.text());
for (const p of ['/home', '/company-maturity', '/analysis', '/360', '/learning', '/profile']) await visit(p);
await visit('/survey/ai-competency');

// service worker
where = '/';
await page.goto(base + '/', { waitUntil: 'networkidle' });
const sw = await page.evaluate(async () => {
  if (!('serviceWorker' in navigator)) return { supported: false };
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 8000))]);
  return { supported: true, ready: Boolean(reg), scope: reg?.scope ?? null, state: reg?.active?.state ?? null, script: reg?.active?.scriptURL ?? null };
});
const swRes = await ctx.request.get(`${base}/sw.js`);

console.log(`政策：${arg === 'current' ? '目前（app.js／Nginx 的 CSP）' : arg}`);
console.log(`\n違規項目（${violations.size}）：`);
for (const [k, v] of violations) console.log(`  ${k}  ×${v.n}  出現在：${[...v.pages].join('、')}`);
if (!violations.size) console.log('  （沒有）');
console.log('\nService Worker：', JSON.stringify(sw), `\nGET /sw.js → ${swRes.status()} ${swRes.headers()['content-type']} cache-control=${swRes.headers()['cache-control']}`);
const dep = (await swRes.text()).match(/define\(\["\.\/(workbox-[^"]+)"/)?.[1];
if (dep) {
  const r = await ctx.request.get(`${base}/${dep}.js`);
  console.log(`sw.js 依賴 ${dep}.js → ${r.status()} ${r.headers()['content-type']}`);
}
console.log('\n主控台錯誤（去重）：');
for (const e of [...new Set(consoleErrors)].slice(0, 15)) console.log('  ', e);
await browser.close();
server.close();
