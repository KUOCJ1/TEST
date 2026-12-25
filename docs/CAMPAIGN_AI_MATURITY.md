# 行銷活動：中小企業 AI 成熟度快速評估

> 活動頁：`https://assess.rong-rise.com/ai-check`（免註冊）。程式：`server/src/lib/aiMaturity.js`、`aiMaturityItems.js`、
> `routes/campaign.js`；前端 `src/survey/marketing/AiMaturityPage.jsx`、題目文字 `src/survey/data/aiMaturity.js`；
> 管理後台「活動名單」`src/survey/admin/CampaignLeadsTab.jsx`。

## 漏斗

1. 社群／廣告連結 → `/ai-check`（可帶 `?utm_source=fb&utm_campaign=…`，會記在名單上）。
2. 免註冊作答 18 題（6 個面向 × 3 題，1–5 分），每步一個面向。
3. 立即看到**簡要結果**：成熟度等級（觀望期／試用期／導入期／擴展期）與分數。
4. 留資料領**完整報告**：必填姓名、公司名稱、職稱、員工人數（10人以下／10–50人／51–199人／200人以上）、Email、電話或 LINE ID；
   選填產業別、最想用 AI 解決的一個問題。必須勾選同意隱私權政策與聯絡；「接收後續活動資訊」另外勾選（選填）。
5. 完整報告：六個面向分數、優先補強的兩個面向、建議先做的三件事、**預約 30 分鐘免費諮詢**按鈕，可列印／存 PDF。
6. 同時：寄報告摘要（含報告連結 `/ai-check?report=<id>`）給填答者、寄新名單通知給活動窗口、（有設定時）寫入 Google 試算表。

只作答、沒留資料的人，伺服器收不到任何資料。

## 一條路（M01，2026-12-25 決策）

`/ai-check`（快篩，唯一公開入口）→ 報告頁與報告信的「預約步驟」→ 第 1 步 `/company-check`（深度版）→ 第 2 步挑時段。
對外連結、廣告、QR Code 都只放 `/ai-check`。預約時段沒有鎖住，沒做深度版也約得到；顧問在面談前看「面談預備單」確認有沒有做。

官網（不在這個 repo）要改：

- [ ] 25 題線上評估的每個入口（選單、首頁按鈕、文章內連結、頁尾、連結彙整頁）改指 `https://assess.rong-rise.com/ai-check?utm_source=website`
- [ ] 25 題原網址設 301 轉到同一個網址，不要只刪頁面（舊文章、搜尋結果、已發出去的 QR Code 才不會斷）
- [ ] sitemap 移除 25 題頁面；結構化資料或分享圖若提到「25 題」一併改
- [ ] 舊 n8n 表單停收：先匯出既有名單，再停用 webhook 與自動回信流程；確認沒有其他流程共用
- [ ] 官網文案的「25 題」改成「18 題、約 5 分鐘、免註冊」；預約諮詢按鈕改指 `/ai-check`，不要直接放日曆連結
- [ ] 官網隱私權政策若寫到 25 題表單蒐集的資料，舊名單的保存與刪除要有交代

## 上線前要設定（`server/.env`，改完重啟服務）

| 變數 | 用途 | 沒設定時 |
|---|---|---|
| `CAMPAIGN_BOOKING_EMBED_URL` | **建議**：嵌在報告頁的 Google 預約頁（見下方「把預約頁嵌進報告頁」） | 改用 `CAMPAIGN_BOOKING_URL` 的按鈕 |
| `CAMPAIGN_BOOKING_URL` | Google 日曆「預約排程」頁的網址（https，例如 `calendar.app.google/…` 短網址）；有嵌入時當作「在新視窗開啟」的備用連結 | 結果頁改寫「顧問會在 2 個工作天內與您聯絡」 |
| `CAMPAIGN_NOTIFY_EMAIL` | 新名單通知信收件人 | 寄給 `ADMIN_EMAIL` |
| `CAMPAIGN_WEBHOOK_URL` | 每筆名單 POST JSON（例如寫入 Google 試算表） | 不串接 |

寄信需要 SMTP（`SMTP_HOST`／`SMTP_USER`／`SMTP_PASS`）。沒設定 SMTP 時名單照樣存在後台，只是不寄信。

### 把預約頁嵌進報告頁

客戶看完報告就在同一頁挑時段，Google 會寫進行事曆、寄確認信與 Meet 連結，已有行程的時段自動關閉。

1. Google 日曆 → 點預約時間表 → **分享** → 「網站嵌入」→ 選「內嵌預約排程」→ 複製代碼。
2. 代碼裡 `src="…"` 的網址（`https://calendar.google.com/calendar/appointments/schedules/…`）填進 `CAMPAIGN_BOOKING_EMBED_URL`。
   短網址 `calendar.app.google/…` 不能嵌（Google 不允許），請放在 `CAMPAIGN_BOOKING_URL` 當備用連結。
3. 重啟服務。repo 裡的 CSP 已加上 `frame-src https://calendar.google.com`。正式站 Nginx 的 CSP 目前是 Report-Only（不會擋），
   `deploy.sh` 不會覆蓋 `/etc/nginx` 的設定；日後要把 CSP 改成正式啟用時，記得用 repo 裡新版的 `deploy/nginx/ai-assessment-behind-traefik.conf`。

### 每月名額

Google 日曆預約排程頁可以設定「每天最多預約數」與可預約的時段，每月 8 個名額請在那裡控制（平台不限制報名數，
報名多於名額時，在「活動名單」把狀態改成「已聯絡」，另行安排）。

### Google 試算表串接（選用）

1. 開一份 Google 試算表 → 擴充功能 → Apps Script，貼上：

```javascript
function doPost(e) {
  const data = JSON.parse(e.postData.contents);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  const cols = ['createdAt', 'company', 'name', 'title', 'size', 'email', 'phone', 'industry', 'painPoint',
    'level', 'score', 'dim_strategy', 'dim_usecases', 'dim_data', 'dim_people', 'dim_tools', 'dim_governance',
    'marketingConsent', 'utm_source', 'utm_medium', 'utm_campaign', 'id'];
  if (sheet.getLastRow() === 0) sheet.appendRow(cols);
  sheet.appendRow(cols.map((c) => data[c] ?? ''));
  return ContentService.createTextOutput('ok');
}
```

2. 部署 → 新增部署作業 → 類型「網頁應用程式」→ 執行身分「我」、存取權「任何人」→ 部署，複製網址（`https://script.google.com/macros/s/…/exec`）。
3. 把網址填進 `CAMPAIGN_WEBHOOK_URL`，重啟服務。這個網址等同寫入權限，不要公開。
4. 試算表裡是個資：只分享給需要追蹤名單的人；當事人要求刪除時，後台與試算表都要刪（隱私權政策已寫明）。

## 營運

- 管理後台 → **活動名單**：看名單、改狀態（新名單／已聯絡／已預約／結案）、寫備註、匯出 CSV（Excel 可直接開；
  開頭是 `= + - @` 的值會加單引號，避免公式注入）、刪除（留稽核紀錄）。
- 保存期限：留資料後 **2 年**自動刪除（`lib/retention.js` 的 `CAMPAIGN_LEAD_RETENTION_DAYS`）。
- 防濫用：每個 IP 每 15 分鐘最多送出 60 筆（`CAMPAIGN_SUBMIT_LIMIT`，見下節）；表單有隱藏欄位擋機器人。
- 寄給填答者的報告信只含結果，不含其他人的資料；報告連結只顯示公司名稱與結果，不顯示聯絡資料。

## 講座現場與流量限制

同一個會場的 Wi-Fi 對外通常只有一個 IP，所有人共用一份額度。

- **送出名單**：預設每個 IP 每 15 分鐘 60 筆，寫在 `server/.env` 的 `CAMPAIGN_SUBMIT_LIMIT`，**不設就是 60**。
  超過 60 人同時送出的場次，可事先調高（例如 `150`）並重啟服務，活動後改回來。填 0、負數或文字會當作沒設定。
  額度算的是「送出次數」，欄位填錯被退回、機器人陷阱擋下的也算。
- 被擋的人會看到「送出次數過多，請稍後再試」，答案還在畫面上，稍後再按一次即可；改用行動網路可以立刻送。
- **讀取**（打開信裡的報告連結）：每個 IP 每分鐘 60 次，不受這個設定影響。作答過程不會打 API。
- `/company-check` 的登入（寄登入連結、點連結、從這頁用 Google 登入）另有額度：寄信與完成登入各算一份，預設每個 IP 每 15 分鐘 60 次，
  用 `ENTRY_LOGIN_LIMIT` 調整。一般登入與註冊不變（5 分鐘 10 次）；亂試連結仍是 15 分鐘 30 次失敗就擋。
- 現場的 QR Code 仍建議只放 `/ai-check`：`/company-check` 要收信、登入，約 9 分鐘，適合會後做。

### 從外網確認限流（部署後做一次）

限流依訪客的真實 IP 計算，前提是 `TRUST_PROXY=2` 正確。VPS 本機測不出來，要從外面測。

1. **看伺服器看到的 IP**：手機關 Wi-Fi 用行動網路，管理員登入 → 管理 → 帳號與安全 → 系統狀態 →「連線診斷」。
   顯示的 IP 要和「我的 IP」網站一致。顯示 127.0.0.1 或內網位址，代表設太低，全站會共用一份額度。
2. **看上限與計數**：在自己的電腦（不是 VPS）執行。送的是空資料，會被退回，**不會產生名單**，但會用掉 3 次額度：

```bash
U=https://assess.rong-rise.com/api/public/ai-maturity/leads
for i in 1 2; do curl -s -o /dev/null -D - -X POST "$U" -H 'Content-Type: application/json' -d '{}' | grep -iE '^(HTTP|ratelimit-(limit|remaining))'; done
echo '--- 偽造來源，剩餘次數應該繼續減少'
curl -s -o /dev/null -D - -X POST "$U" -H 'Content-Type: application/json' -H 'X-Forwarded-For: 203.0.113.9' -d '{}' | grep -iE '^(HTTP|ratelimit-(limit|remaining))'
```

   預期：三次都是 `400`；`ratelimit-limit` 是 `60`；`ratelimit-remaining` 依序少 1，偽造那次**也繼續減少**。
   偽造那次如果跳回 59，代表偽造的 IP 被當真、限流可以被繞過，請先不要推廣。
3. **確認不同網路各算各的**：電腦改連手機熱點，再跑一次第 2 步，剩餘次數要從 59 重新開始。

## 題目與文字（初稿，待顧問審核）

題目、面向說明、建議與等級說明都在 `src/survey/data/aiMaturity.js`，改文字不用改伺服器。
**題號、面向、等級門檻**（平均 <2 觀望期、2–2.9 試用期、3–3.9 導入期、≥4 擴展期）在 `server/src/lib/aiMaturityItems.js`，
兩邊要一致（`src/test/ai-maturity.test.jsx` 會擋）。

## 程式備忘（原 CLAUDE.md，2026-12-17）

- 公開頁 `/ai-check`（`marketing/AiMaturityPage.jsx`，在 `App.jsx` 的 `MARKETING_PATHS`）：免註冊作答 → 簡要結果 → 留資料 → 完整報告＋預約諮詢；報告連結 `?report=<id>`。
- 題號／面向／門檻在 `server/src/lib/aiMaturityItems.js`（純模組，前端測試會 import），題目文字在 `src/survey/data/aiMaturity.js`，兩邊一致由 `src/test/ai-maturity.test.jsx` 擋。伺服器送出時自己重算結果。
- 名單集合 `campaignLeads`（不連結帳號，保存 2 年由 `sweepStaleRecords` 清）；公開端點 `/api/public/ai-maturity/*`（有 rate limit 與機器人陷阱），管理端 `/api/admin/campaign-leads`。新名單寄通知（`CAMPAIGN_NOTIFY_EMAIL`）、寄報告給填答者、可選 webhook（`CAMPAIGN_WEBHOOK_URL`）。匯出 CSV 要用 `csvSafe` 防公式注入（名單來自公開表單）。對象是企業主，稱呼用「您」。
