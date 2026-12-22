// 建置後產生 /ai-check 與 /company-check 專屬的靜態入口，讓 LINE／Facebook 等不跑 JS 的 crawler
// 讀到這支活動的標題、描述與分享圖（SPA 其他路由仍共用 dist/index.html）。
// 用法：npm run build 後由 postbuild 自動執行。
import fs from "node:fs";
import path from "node:path";

const SRC = "dist/index.html";
const OUT_DIR = "dist/ai-check";
const OUT = path.join(OUT_DIR, "index.html");

const TITLE = "免費 AI 成熟度量表｜榕耀管顧";
const DESC =
  "18 個問題、約 5 分鐘，從策略、應用、資料、人才、工具到風險治理六個面向，看清公司導入 AI 走到哪一步。完成後立即看到落點與建議，可預約 30 分鐘免費線上診斷聊。";
const IMAGE = "https://assess.rong-rise.com/og-ai-check.png";
const URL = "https://assess.rong-rise.com/ai-check";

const edits = [
  [/<title>[^<]*<\/title>/, `<title>${TITLE}</title>`],
  [/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${DESC}" />`],
  [/<meta property="og:site_name" content="[^"]*" \/>/, `<meta property="og:site_name" content="榕耀管顧 RongRise Consulting" />`],
  [/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${TITLE}" />`],
  [/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${DESC}" />`],
  [/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${URL}" />`],
  [/<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${IMAGE}" />`],
  [/<meta property="og:image:alt" content="[^"]*" \/>/, `<meta property="og:image:alt" content="免費 AI 成熟度量表：18 題、5 分鐘，看清公司導入 AI 走到哪一步" />`],
  [/<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${TITLE}" />`],
  [/<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${DESC}" />`],
  [/<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${IMAGE}" />`],
];

if (!fs.existsSync(SRC)) {
  console.error(`[prerender-ai-check] 找不到 ${path.resolve(SRC)}，請先 vite build`);
  process.exit(1);
}

let html = fs.readFileSync(SRC, "utf8");
for (const [re, replacement] of edits) {
  if (!re.test(html)) {
    console.error(`[prerender-ai-check] index.html 缺少預期的 meta：${re}`);
    process.exit(1);
  }
  html = html.replace(re, replacement);
}

if (!fs.existsSync(path.join("dist", "og-ai-check.png"))) {
  console.error("[prerender-ai-check] 找不到 dist/og-ai-check.png（public/og-ai-check.png 應一起建置）");
  process.exit(1);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT, html, "utf8");
console.log(`[prerender-ai-check] 已產生 ${OUT}`);

// /company-check（企業 AI 成熟度評測的專用入口）：只換標題、描述與網址，分享圖沿用網站預設。
{
  const TITLE2 = "企業 AI 成熟度評測｜榕光評測";
  const DESC2 = "約 9 分鐘，看看公司現在的 AI 做到哪一步、下一步先補什麼。給老闆與高階主管，免費拿到報告，想聊再預約 30 分鐘免費線上諮詢。";
  const URL2 = "https://assess.rong-rise.com/company-check";
  const edits2 = [
    [/<title>[^<]*<\/title>/, `<title>${TITLE2}</title>`],
    [/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${DESC2}" />`],
    [/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${TITLE2}" />`],
    [/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${DESC2}" />`],
    [/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${URL2}" />`],
    [/<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${TITLE2}" />`],
    [/<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${DESC2}" />`],
  ];
  let html2 = fs.readFileSync(SRC, "utf8");
  for (const [re, replacement] of edits2) {
    if (!re.test(html2)) {
      console.error(`[prerender-ai-check] index.html 缺少預期的 meta：${re}`);
      process.exit(1);
    }
    html2 = html2.replace(re, replacement);
  }
  fs.mkdirSync("dist/company-check", { recursive: true });
  fs.writeFileSync("dist/company-check/index.html", html2, "utf8");
  console.log("[prerender-ai-check] 已產生 dist/company-check/index.html");
}
