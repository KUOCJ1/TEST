// 建立並設為預設的 LINE 圖文選單。用法（在 VPS 上，token 由 .env 載入，不會被印出）：
//   cd /opt/ai-assessment/server && node --env-file=.env scripts/line-richmenu.mjs ../docs/line/richmenu.png
// 重複執行會建立新選單並設為預設；舊選單可在 OA Manager 刪除。
import { readFileSync } from 'node:fs';
const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
if (!token) { console.error('缺少 LINE_CHANNEL_ACCESS_TOKEN（請用 --env-file=.env）'); process.exit(1); }
const imgPath = process.argv[2];
if (!imgPath) { console.error('請指定圖片路徑'); process.exit(1); }
const menu = JSON.parse(readFileSync(new URL('../../docs/line/richmenu.json', import.meta.url), 'utf8'));
const H = { Authorization: `Bearer ${token}` };
async function call(url, opt) {
  const r = await fetch(url, opt);
  const t = await r.text();
  if (!r.ok) { console.error(`失敗 ${r.status}: ${t.slice(0, 200)}`); process.exit(1); }
  return t ? JSON.parse(t) : {};
}
const { richMenuId } = await call('https://api.line.me/v2/bot/richmenu', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(menu) });
await call(`https://api-data.line.me/v2/bot/richmenu/${richMenuId}/content`, { method: 'POST', headers: { ...H, 'Content-Type': 'image/png' }, body: readFileSync(imgPath) });
await call(`https://api.line.me/v2/bot/user/all/richmenu/${richMenuId}`, { method: 'POST', headers: H });
console.log('完成，圖文選單 ID：', richMenuId);
