# CLAUDE.md

本檔記錄專案的設定、架構與 VPS 部署環境，供日後接續開發參考。

> 給接手維運的工程師：完整的架構說明、功能地圖、維運機制與常見 SOP，
> 請見 **[`docs/PLATFORM_MANUAL.md`](docs/PLATFORM_MANUAL.md)**。本檔是給
> AI 協作工具用的精簡速查表，兩者互補。

## 專案概述

領導力 / 職能線上評量系統。前端為填答與報告介面，後端提供帳號、評量提交、
教練後台與班級分析。核心評量為 **L9D（經贏® 領導力九大構面行為評量）**：
9 大構面 × 20 子能力 × 90 題（含反向題），詳見 `docs/leadership-9d-spec.md`。

## 技術棧

| 層 | 技術 |
|----|------|
| 前端 | React 19 + Vite 8 + Tailwind CSS 3 |
| 後端 | Node.js (**≥22**，`better-sqlite3` 的原生模組要求；Node 20 會在載入時 segfault) + Express 4 |
| 認證 | JWT（httpOnly cookie）+ bcryptjs |
| 儲存 | SQLite（`better-sqlite3`），檔案路徑為 `${DB_PATH}.sqlite3`；`DB_PATH` 預設 `/var/lib/ai-assessment/db.json`。舊版純 JSON 檔開機時會自動偵測並遷移，原檔保留不動 |
| 測試 | Vitest（前端）、`node --test`（後端） |

## 常用指令

前端（專案根目錄）：
```bash
npm install          # 安裝相依
npm run dev          # 本機開發（Vite）
npm test             # 跑 Vitest（CI 必須全綠）
npm run build        # 產出 dist/
npm run lint         # ESLint（提交前應為 0 problems）
npm run test:e2e     # Playwright 端對端（先關掉本機 dev server）
npm run manual:screenshots   # 重新產生使用手冊截圖到 docs/images/（見 PLATFORM_MANUAL「更新使用手冊與截圖」）
npm run generate-manual      # 手冊 PDF → public/user-manual.pdf（再複製一份到 docs/）
```

後端（`server/`）：
```bash
cd server
npm ci
npm run dev          # node --watch --env-file=.env
npm start            # node src/server.js
npm test             # node --test
```

## 目錄結構

```
src/
├── App.jsx, main.jsx, index.css
├── survey/
│   ├── AppShell.jsx, SurveyApp.jsx
│   ├── admin/        管理後台
│   ├── auth/         登入/註冊
│   ├── coach/        教練後台（班級管理、組織分析）CoachDashboard.jsx
│   ├── components/   ResultPanel、RadarChart、NarrativeReport、GroupNarrativeReport…
│   ├── dashboard/    UserDashboard（個人歷史/分析）
│   ├── profile/      個人設定
│   ├── data/assessments/   題庫設定（leadership-9d.js、ai-competency…）
│   └── utils/        scoring.js（計分）、narrative.js（敘事評語組裝）、color.js（設定色的 AA 對比處理）
├── styles/dark-status.css  深色模式狀態色（刻意與 index.css 分檔，見 PLATFORM_MANUAL 第 6 節「共用介面規範」）
└── test/             前端測試（含 narrative.test.js）
server/
├── src/server.js     Express 進入點
└── test/
deploy/               部署設定（見下）
docs/                 規格書（leadership-9d-spec.md / .pdf）
```

## 評量領域重點（L9D）

- 計分：`effectiveScore = reversed ? (6 - raw) : raw`（量表 1–5）。
- 子能力平均 → 構面平均 → 構面總分 → 全量表總分（90–450）。
- 落點 4 級：探索期(90–225)/發展期(226–315)/精熟期(316–405)/卓越(406–450)。
- 構面 5 級：精熟(≥4.2)/熟練(3.4–4.19)/發展中(2.6–3.39)/萌芽(1.8–2.59)/待啟蒙(<1.8)。
- 子能力評語 3 段：high(≥4.5)/mid(3.5–4.49)/low(<3.5)，見 `bandOf()`。
- 敘事段落以 `seed = hash(總分 | 構面ID)` 選模板 → 同報告穩定、跨人有變化。
- 三圈層：foundation / interpersonal / organizational（見 `leadership-9d.js` 的 `LAYERS`）。
- 設定驅動、向後相容：題庫有 `COMMENTARY` 才顯示敘事報告，無則不顯示也不報錯。
- **題庫文字可由管理者在後台覆寫**（Sprint 10，詳見 `docs/PLATFORM_MANUAL.md` 第 4.4 節）：只有名稱、題目文字、評語、
  等級說明這類文字欄位，不含計分。覆寫存在 `assessmentContent` collection、前端載入後**就地修改**題庫設定物件
  （`data/assessments/overrides.js`）；舊的作答結果是快照，`api/client.js` 會用目前文字更新其顯示用字
  （`refreshResult.js`）。改題庫設定檔時不要在模組載入時把這些文字複製到別處快取，否則覆寫不會生效。

## 構面說明與落差提示（Sprint 22）

- 題庫的 `DIMENSION_COMMENTARY`（構面 × high/mid/low，`bandOf` 同一組門檻 4.5／3.5）給報告顯示構面專屬說明；`COMMENTARY` 仍是子能力語句。L9D 與 70 題 360° 共用同一套（70 題多「應變與創新」）。文字修改不影響結構指紋與 `ITEM_VERSION`。構面名稱以系統名稱為準（領導影響力、建立關係、應變與創新、人才發展、自我成長）。
- 題庫的 `DIMENSION_DEFINITIONS`（構面 id → 一句話定義）給 360° 報告最前面的「評量項目與定義」用（`utils/report360.js` 的 `buildFramework`，數字與等級全從題庫設定算）；新增構面要補定義（有測試檢查 L9D 與八大構面都有）。
- 構面落差提示在 `utils/dimensionInsights.js`（規則＋學員可讀文字＋建議課程），目前只有「任務管理低、執行力高」，門檻暫定。新增規則要補測試（`src/test/dimension-text.test.js`）。

## 兩套領導力評測與核心 7 構面（2026-11）

- **L9D 九大構面（90 題，高階／接班）**＝核心 7 ＋ 思辨與決策 ＋ 接班成熟度；**八大構面（70 題，`leadership-360-70`，目前為客戶專案專用）**＝核心 7 ＋ 應變與創新。沒有任何一套是十大構面，兩邊名稱都維持。
- 核心 7 構面（溝通力、建立關係、任務管理、執行力、領導影響力、人才發展、自我成長）在 `utils/coreDimensions.js`；兩套總分範圍不同（90–450／70–350）不能比總分，跨評量比較一律用核心構面平均。管理後台「各評量統計」底下有 `CoreCompareSection`。教練端刻意不做跨評量比較：教練不應看到學員在別的班或別的評量的結果。

## 榕光視覺系統（2026-11）

- 品牌已換成**榕耀管顧設計系統 v1.0**（UX-2，2026-12）：token 在 `tailwind.config.js`（沿用 `ink`／`brass`／`paper`／`slate` 名稱、只改色值：`ink-700`＝榕森綠 #153F36、`paper-100`＝頁面底 #F7F5EF、`brass-200`＝榕金 #D4A24C 填色用）；圓角只有 4／8／12／pill 四級，按鈕是藥丸形；`btn-sun` 是深底上的新芽綠按鈕。舊榕光的說明與樣張在 `docs/design/`（僅供對照）。深色模式在 `src/styles/dark.css`（CSS 變數、無 `!important`）。卡片用 `.surface`／`.surface-hero`，落點徽章用 `LevelBadge`（螢幕去 emoji，A4 列印報告不動）。桌機 lg 以上是左側導覽 `SideNav`。細節見 `docs/PLATFORM_MANUAL.md`「共用介面規範」。

- 互動元件對比（UX-1，值取自榕耀管顧設計系統 v1.0）：`index.css` 的 `--border-strong`（操作元件邊框）、`--border`（容器邊界）、`--focus`（焦點）三個 token，深色版在 `styles/dark.css`。**焦點樣式只由 `:focus-visible` 一條全域規則接管，元件不要再自訂 `focus:ring-*`／`focus:outline-none`**；新的可操作元件邊框用 `border-[color:var(--border-strong)]`，不要用 `border-slate-*`。視覺隱藏（sr-only）的單選／勾選，焦點會畫在包住它的 `<label>`。`src/test/ux-contrast.test.js` 會擋不達標的值。UX 規劃（UX-1 至 UX-6）在設計畫布，順序與驗收見 CHANGELOG。

- 狀態色（UX-3）：`tailwind.config.js` 的 emerald／amber／red 對映榕耀 success／warning／danger。**紅色只給錯誤**，分數下降與待辦數字不用紅（用中性色加符號／新芽綠）；src/survey 內不要寫死冷色 slate 色碼（`src/test/ux-status-colors.test.js` 會擋），要用 token 或暖色值（#26332F 正文、#56635E 輔助、#D3DAD4 線）。

- 深色與標題字體（UX-7）：深色色值是 `styles/dark.css` 開頭的 `--d-*` 變數（午夜藍／榕森綠），改色只動那一段；`.bg-ink-700` 在深色反轉成 `--d-block`（米白），亮綠 `--d-mint` 只給 `.btn-primary`。襯線標題（`font-serif`／`font-display`）只在官網、登入與政策頁、報告敘事，操作介面不用（`src/test/ux-serif.test.js` 擋）。

- 標誌（UX-6）：`public/` 的 `logo-mark*.svg`、`favicon.svg`、`icons/*.png` 來自榕耀設計系統的「決策榕樹」；UI 只引用 `favicon.svg`（小圖示）與 `logo-mark-reverse.svg`（深底），要換標誌就換這幾個檔，不要在元件裡內嵌 SVG。PNG 圖示用 Playwright 把 `logo-mark-small.svg` 置中到米白底後截圖產生。

- 語氣與符號（UX-5）：稱呼——**您**＝結果頁與報告敘事、A4／客戶版報告、給客戶的邀請信、教練與管理後台；**你**＝操作介面、通知信、目標／練習／反思、問卷等學員端。新增文字照這條選。**畫面與報告不用 emoji**（落點徽章 `badge` 不帶 emoji，顯示前仍經 `badgeText()` 處理舊快照）；`src/test/ux-tone.test.js` 會擋。

## 手機 App 化（PWA）

- 方向：不上架、不重寫，走 PWA 並把手機介面打磨到位。**計畫、問題清單、各 Sprint 的驗收條件在 `docs/MOBILE_APP_PLAN.md`**（M0–M6 已完成：含手機版報告閱讀版；之後的字級加大、圖表、後台卡片化見 CHANGELOG）。改手機介面的規範見 `docs/PLATFORM_MANUAL.md`「手機與安裝」：手機樣式只加在 `sm` 以下、手機／桌機不同元件用 `useIsMobile()`、頁首下方的元素用 `--app-header-h`。`e2e/mobile-layout.spec.js` 會擋 CI。
- 安裝引導在 `src/survey/pwa/`（`installPrompt.js` 判斷平台與是否提示、`InstallPrompt.jsx`）。
- `npm run audit:mobile`：手機尺寸走查 29 個畫面並量測（輸出到 `mobile-audit-out/`，不進版控、不擋部署）。手機樣式只加在 `sm` 以下，桌機版面不變。

## 360° 報告的圖表

- `utils/report360.js` 算出 `subRanking`、各子能力的各類評分者平均與群組間差距；`components/threesixty/GroupCharts.jsx` 畫圖（自有配色，群組用中文名稱）。參考區間帶 `REF_BAND` ＝ 子能力語句的「中」段（3.5–4.5）；群組間差距旗標：構面 ≥ 1.0、子能力 ≥ 1.5。改門檻改 `report360.js` 的常數即可。

## 報告 PDF 檔名

- 報告列印／存 PDF 的檔名由 `utils/reportFilename.js` 統一產生（`[班級]_[評量簡稱]_[類型]_[對象]_[YYYYMMDD]`），報告元件用 `useReportFilename(filename)` 把 `document.title` 設成檔名（瀏覽器另存 PDF 以它為預設檔名）。**新增任何可列印的報告都要接這個 hook，不要直接 `window.print()`**；新評量要有 `ABBR`（有測試檢查）。

## 領導力羅盤與接班準備度評測（Sprint 13–18，預設停用）

- 原創的領導力評量（取代 L9D 是長期方向，**目前 L9D 不動、兩者並存**）與獨立的接班準備度評測；設計、決策與實作紀錄都在 `docs/leadership-new/`（`04-platform-spec-v0.1.md` 第 16–22 節最重要）。
- 題庫設定由 `scripts/build-compass-config.mjs` 從 `docs/leadership-new/items-candidates-*.json` 產生 `compass-items.generated.js`（勿手改）；計分是各自獨立的純函式（`utils/compassScoring.js`、`utils/successionScoring.js`），**不走共用的 `scoring.js`**，題庫以 `SCORING`／`selectForm`／`REPORT` 讓 `SurveyApp`、`ResultPanel`、`PrintableReport` 分派到專屬元件。
- 沒有總分與排名；切分點（`THRESHOLDS`、`NARRATIVE_BANDS`、`STANCE_BANDS`）都是暫定值，試測後校準。
- 360° 隱私由伺服器強制（`server/src/lib/compassPrivacy.js`）：同類 ≥3 位才單獨顯示（「他評合計」不得被相減還原）、上級評分須受評者同意、教練看不到評分者身分、管理員還原須填理由並留稽核（admin 總覽也去識別化）。**他評須先有邀請**（`routes/invites.js`：受評者或班級教練邀請同班成員，`raterInvites`）；教練對已有帳號的人只能發班級邀請（`groupInvites`），本人接受才入班。改動這些規則要同步改政策文字與測試。稽核紀錄用 `auditLog(req, action, extra)`（`lib/helpers.js`）：同時寫日誌與資料庫 `auditLog` 集合，管理後台可查；新增敏感操作時記得呼叫。
- 後端 `KNOWN_ASSESSMENTS` 預設 `enabled: false`；啟用前要先部署新版隱私權政策（`POLICY_VERSION` `2026-12-05.1`；政策目前為「暫定版」`POLICY_META.provisional`，法務審閱後移除旗標）。
- 備份還原演練：`bash deploy/restore-drill.sh`（不動正式資料庫）。

## 隱私權政策與註冊同意（Sprint 12）

- 公開頁 `/privacy`、`/terms`；內容、版本、公開狀態在 `src/survey/legal/policy.js`。**2026-10-17 已公開**（`status: 'published'`，經營者與聯絡信箱已填）：每位沒有同意紀錄或版本落後的用戶登入後都會先看到同意畫面。若把 `status` 改回 `draft` 或清空欄位，頁面會顯示草稿標記，且對既有用戶的同意閘門會暫停。
- 註冊要帶 `acceptPolicy: true`（伺服器強制）；`user.consent = { version, acceptedAt }`；`POST /auth/consent` 給既有用戶補同意。
- `POLICY_VERSION` 前後端各一份（`server/src/lib/policy.js`、`src/survey/legal/policy.js`）必須一致，有測試檢查。
- 政策文字要對照程式行為：改了資料處理方式（第三方、蒐集欄位、保存）就要回來改文字。

## 推廣期試用帳號與 Email 驗證（2026-11-24）

- 推廣連結 `/start`（`App.jsx` 的 `TRIAL_START_PATH`）直接開註冊畫面。沒帶邀請碼／報到碼的註冊 → `user.trial = true`（`server/src/lib/trial.js`）：只看得到與作答 `TRIAL_ASSESSMENT_IDS`（AI 職能、DISC），他評、發展目標、微練習、邀請他評由伺服器回 403 `TRIAL_LOCKED`；前端用 `trial/TrialLock.jsx` 顯示「看得到但不能用」（`useIsTrial()`，元件外層包一層）。加入任何班級後由 `refreshTrial`（在 `currentUser` 裡）永久清掉旗標；管理員 `PATCH /admin/users/:id/trial`。**新增「學員功能」時要決定試用帳號能不能用，並在伺服器端擋。**
- Email 驗證（`lib/emailVerification.js`）：註冊時寄信、`?verify=token`（72 小時）、`POST /auth/verify-email`（不需登入）、`POST /auth/verify-email/send`（重寄，1 分鐘冷卻）。驗證完成時自動兌換寄到這個 Email 的 `memberInvites`（等同用了邀請連結）。不擋使用；提醒只給試用帳號（`trial/VerifyEmailBanner.jsx`）。

## DISC 同事風格對照（2026-12-01）

- `server/src/lib/styleCompare.js`、`routes/styleCompare.js`；集合 `styleCompareLinks`（每人一條有效連結，14 天、可收回）、`styleComparePairs`（兩人一組）。連結 `?compare=碼`：`App.jsx` 先把碼記在 localStorage（`compare/pendingCompare.js`），登入後依有無 DISC 導到作答或分析頁，結果頁的 `compare/StyleComparePanel.jsx` 自動接受。試用帳號可用。
- 只分享 DISC 主要／次要風格與四面向比例（`discStyleOf`），不回 Email 與帳號 id；任一方可取消。公開查詢 `GET /api/public/style-compare/:code` 只回邀請人姓名。已列入帳號刪除的搬移、下載資料與隱私權政策。合作建議文字在 `data/disc-compare.js`。

## 發展活動庫、360° 開放題、教練帶人指南（Sprint 45–47，2026-12）

- 計畫：`docs/IMPROVEMENT_PLAN_2026-12.md`。
- 發展活動庫（Sprint 45）：`data/development-activities.js`（子能力 id → 做中學／向人學／自己學）；結果頁 `components/DevelopmentActivities.jsx` 用 `focusDimension` 找焦點構面、列最低的兩個子能力。**新增子能力要補活動**（有測試）。
- 360° 開放題（Sprint 46）：獨立集合 `raterComments`（`server/src/lib/raterComments.js`），**不放進作答紀錄**；只從 `GET /submissions/ratee/:id/comments` 取得，伺服器套 `planVisibility`（與前端 `utils/report360.js` 同一套規則，`src/test/rater-open-comments.test.jsx` 檢查兩邊一致，改一邊要改另一邊）。他評作答頁 `components/RaterOpenComments.jsx`；嚴格隱私題庫不收。已列入帳號刪除（受評者的搬移、評分者的去識別化）與下載資料。
- 追蹤 360°（Sprint 51）：`server/src/lib/pulse360.js`（規則與寄信）、`routes/pulse360.js`；集合 `pulseChecks`、`pulseResponses`（已列入刪除與下載資料）。30 天一次、學員挑評分者（預設上一輪的人）、匿名門檻同 `planVisibility` 且**全部回覆或截止後才給結果**；教練看彙總。題目由前端依題庫送題號（`utils/pulse.js`），伺服器不帶前端題庫。前端 `analysis/PulseSection.jsx`、`components/PulseResultCard.jsx`、`coach/CoachPulseSummary.jsx`；入口 `?pulse=id`。`PULSE_INTERVAL_DAYS` 環境變數只給 E2E 用。
- 教練帶人指南（Sprint 47）：`coach/CoachingGuide.jsx`（在 `MemberDrawer`），文字在 `data/coaching-guide.js`（每個構面帶人重點＋3 個提問，**新增構面要補**，有測試）；盲點只用 `build360Report` 的 `blind`（他評不足時自然為空），不得顯示個別評分者。

## 自動提醒中樞與 LINE（Sprint 49，2026-12）

- `server/src/lib/reminders.js`：所有自動提醒的共同出口。**新增任何自動提醒都要用 `createSender(kind)`（`senderFactory`）寄，不要直接 `sendMail`**，才會吃到「每人每 7 天 1 則」與 LINE／Email 通道選擇；在 `server.js` 的 `steps` 陣列裡排位置（順序＝優先順序）。交易型通知（教練新評語、會後反思、教練手動催交）刻意不走這裡。
- 新提醒在 `lib/autoReminders.js`（班級作答期限、選目標、360° 評分者）與 `lib/courseFollowUp.js`（`sendFollowUpNudges`）。班級開關 `group.autoRemind`（新班級預設 true、舊班級 undefined＝關閉）；教練只拿 `groupReminderSummary` 的次數。**360° 提醒只能寄給評分者本人，不可寄給受評者**（會洩漏誰完成了）。
- `reminderLog` 與 `lineLinkCodes` 是屬於使用者的集合：已加進帳號刪除（purge）與下載資料；`user.line = { userId, linkedAt }` 同理。
- LINE（`lib/line.js`、`routes/line.js`）預設停用，env 兩個值齊全才啟用；webhook 用 `req.rawBody` 驗簽（`app.js` 的 `express.json verify` 只對 `/api/line/webhook` 保留）。政策已在 `2026-12-05.1` 加入 LINE；啟用步驟見 `docs/LINE_SETUP.md`。

## 隱私升級：保存期限與帳號安全（Sprint 50，2026-12）

- 完整的個資盤點、SOP 與每季檢查在 `docs/PRIVACY_COMPLIANCE.md`；**改了蒐集欄位、保存期限、第三方或安全措施，要同步改那份文件與 `policy.js` 並升 `POLICY_VERSION`（前後端各一份，目前 `2026-12-18.4`）**。
- `lib/retention.js`：過期紀錄清理（天數常數寫在檔頭）＋閒置帳號生命週期（預設關閉，`INACTIVE_ACCOUNT_MONTHS`）。**新增「屬於使用者且會累積」的集合時，要決定它的保存期限並加進 `sweepStaleRecords`**。
- 兩步驟驗證（`lib/totp.js`、`routes/auth.js` 的 `/auth/2fa/*`）：只給教練與管理員；密鑰加密金鑰優先用 `TOTP_ENC_KEY`、沒有才用 `JWT_SECRET`（輪替 `JWT_SECRET` 前先確認，見合規手冊 §5）；登入失敗回 `TOTP_REQUIRED`／`INVALID_TOTP`，前端 `LoginPage` 據此顯示驗證碼欄位。**`publicUser` 是白名單，不要把 `totp`／`line` 的內容放進去**。
- 密碼強度在 `auth.js` 的 `passwordProblem`；通知細項開關鍵在 `routes/auth.js` 的 `BOOLEAN_PREFS`（`remindDeadline`／`remindRater`／`remindFollowUp`）。

## 題庫下架（2026-12）

- L9D 與八大構面 70 題因 IP 已交給掄元團隊而下架，計畫與階段在 `docs/RETIRE_L9D.md`。機制：`.env` 的 `RETIRED_ASSESSMENT_IDS`（`server/src/lib/retired.js`）在 `createApp` 時把題庫標 `retired` 並強制停用，管理者不能重新啟用、學員的「我的作答」與自己的報告不列出，資料保留。**結案：只要平台上不再提供**，階段 2、3 不做；題庫程式碼與規格書保留但不對外。改到相關檔案時不要把 L9D 重新放回公開頁面、公開說明頁或使用手冊。新增題庫下架同理，不要另外寫一套。

## 企業 AI 成熟度評測（2026-12-18）

- 獨立題組 `company_ai_maturity`（登入後使用，**試用帳號可作答**），說明與驗收見 `docs/COMPANY_AI_MATURITY.md`。**不走通用的 `assessments`／`submissions`**：自成集合 `companyMaturityConfig`（一筆設定）與 `companyMaturityResponses`（每次作答一筆，草稿或已送出，逐題原始分數完整保存）。路由 `routes/companyMaturity.js`，純邏輯（計分、承受度、一致性、追問規則、報告、預備單）在 `lib/companyMaturity.js`（無 I/O，前端測試會 import），題庫 seed 由 `scripts/build-company-maturity-seed.py` 從 `docs/企業AI成熟度評測題庫_v1.xlsx` 產生（`lib/companyMaturitySeed.js`，勿手改；題庫文字以 Excel 為準，要改先回報）。
- **權限在伺服器**：受測者端點只回「受測者版報告」（`respondentReport`：無旗標、無燈號、無追問）；預備單、一致性旗標、承受度燈號、N5 全文只有 `/api/admin/company-maturity/*`（`requireAdmin`，教練也不行）。給前端的題庫設定（`publicConfig`）不含反向、承受度標籤、配對。**新增任何回傳作答的端點，要確認不洩漏這些欄位**（有測試）。
- 計分、區間與門檻全讀 `settings`（資料庫，`validateSettings` 通過才存）；程式內不寫死數字。追問規則是資料（`rules` 的 `all`／`any` 條件，`holds()` 固定判斷），不呼叫 AI。N6（同意預約）獨立勾選，預約按鈕與顧問聯繫名單只認 N6。
- 隱私：已列入帳號刪除（搬移）、下載資料、定期清理（已送出 2 年、草稿 90 天）；政策版本 `2026-12-18.4`。答案不經過 AI 小幫手或任何第三方。

## 行銷活動：中小企業 AI 成熟度快速評估（2026-12-17）

- 公開頁 `/ai-check`（`marketing/AiMaturityPage.jsx`，在 `App.jsx` 的 `MARKETING_PATHS`）：免註冊作答 → 簡要結果 → 留資料 → 完整報告＋預約諮詢；報告連結 `?report=<id>`。說明與設定見 `docs/CAMPAIGN_AI_MATURITY.md`。
- 題號／面向／門檻在 `server/src/lib/aiMaturityItems.js`（純模組，前端測試會 import），題目文字在 `src/survey/data/aiMaturity.js`，兩邊一致由 `src/test/ai-maturity.test.jsx` 擋。伺服器送出時自己重算結果。
- 名單集合 `campaignLeads`（不連結帳號，保存 2 年由 `sweepStaleRecords` 清）；公開端點 `/api/public/ai-maturity/*`（有 rate limit 與機器人陷阱），管理端 `/api/admin/campaign-leads`。新名單寄通知（`CAMPAIGN_NOTIFY_EMAIL`）、寄報告給填答者、可選 webhook（`CAMPAIGN_WEBHOOK_URL`）。匯出 CSV 要用 `csvSafe` 防公式注入（名單來自公開表單）。對象是企業主，稱呼用「您」。

## Google 登入與會員資料（Sprint 52，2026-12-18）

- 說明與設定：`docs/GOOGLE_LOGIN.md`。`GOOGLE_CLIENT_ID` 設定才顯示 Google 按鈕（`/api/auth/providers`）；`/api/auth/google` 驗 ID token（`lib/googleAuth.js`，不另裝套件），**新使用者先回 `signupRequired`、帶 `acceptPolicy` 再送一次才建帳號**；同 Email 的帳號**只有信箱已驗證才自動連結**，否則回 `LINK_REQUIRES_VERIFIED_EMAIL`，改由登入後 `/auth/google/link` 連結；邀請 Email 不符不建帳號、有 2FA 照樣要驗證碼。正式站用戶端與授權來源見 `docs/GOOGLE_LOGIN.md`。
- 會員資料（`lib/profile.js`）：公司、職稱必填，其餘選填；`needsProfile`（管理員除外）時 `requireAuth` 只放行 `PROFILE_ALLOWED`（`createApp({ enforceProfile })`，server.js 開啟、測試預設關閉；`PROFILE_GATE=off` 緊急關閉）。前端 `ProfileGate`（含政策同意）在 `App.jsx` 的 ConsentGate 之前。**給本人的回應用 `selfUser`（含 profile），給別人看的用 `publicUser`（不含）**。E2E 透過 API 註冊要帶 `company`／`title`（`acceptConsentIfAsked` 會順手填會員資料頁）。

## 邀請制入班（Sprint 19）

- 後台匯入 Email → 每位未註冊者一筆 `memberInvites`（`server/src/lib/memberInvites.js`；10 碼碼、14 天、單次、綁定 Email）。連結 `?invite=碼`；註冊／登入帶 `inviteCode`，或登入後 `POST /api/invites/redeem`。規格：`docs/onboarding-invitations-spec.md`。
- **不再依 Email 自動入班**（沒驗證信箱會被搶先註冊）；舊 `pendingMembers` 在啟動時轉成邀請。公開註冊與 QR 報到保留。
- 教練端 `coach/MemberInvitesPanel.jsx`；寄信走 `lib/inviteMail.js`＋`sendMail`（SMTP 未設定回 503，前端停用按鈕）。

## 發展目標與專屬班級（Sprint 20）

- 目標（`routes/goals.js`）：預設只有本人看得到；單一目標可 `sharedWithCoach`，教練在 `GET /coach/groups/:id` 的 `sharedGoals` 看到（不含追蹤筆記，見 `sharedGoalForCoach`）。追蹤紀錄 `checkins`、延後 `snooze`、檢視日可改。前端 `components/GoalItem.jsx` 為共用元件；站內提醒 `utils/goalReminders.js`；起手行動 `data/goal-starters.js`（新增構面要補，有測試）。
- 專屬班級：班級欄位 `exclusive`，`GET /assessments` 對一般學員只回本班評量；客戶專案流程見 `docs/CUSTOMER_PROJECT_PLAYBOOK.md`。

## 客戶版報告與報告後行動（Sprint 24–26）

- 班級報告 PDF 有客戶版（預設，無排名與個別頁）與教練版；管理者摘要、課前課後比較、課後問卷章節在 `GroupPrintableReport.jsx`，資料整理在 `utils/groupSummary.js`；手機閱讀版（`MobileReportViews.jsx`）要同步。計畫與決策見 `docs/IMPROVEMENT_PLAN_2026-11.md`。
- 結果頁 `FirstActionCard`（選一件事／一鍵回報）、第 3/10/24 天回報提醒（`notifications.js` `sendGoalNudges`）、教練的班級行動概況（只有人數，`lib/goalActivity.js`）。教練不得看到「誰沒設定目標」的名單。
- 回訪紀錄只記登入日期（`user.activeDays`，不進 `publicUser`），管理端 `GET /admin/retention` 彙總；政策已列。手動部署流程 `.github/workflows/deploy-vps.yml`（說明 `docs/AUTO_DEPLOY.md`，需自行設定 Secrets）。手機字級加大在 `index.css`（639px 以下基準 17px），雷達圖手機版只標百分比＋圖例。

## 360° 匿名門檻、課堂模式、入口連結檢查（Sprint 30–35）

- 360° 報告同儕／部屬少於 `MIN_GROUP_SHOWN`（3）位不單獨呈現分數，只併入「他評合計」（`utils/report360.js` 的 `shownTypes`／`hiddenTypes`；A4 與手機閱讀版都用它）；改報告畫面時用 `r.shownTypes`，不要自己用 `r.counts[t] > 0` 判斷。
- 教練「課堂模式」（`coach/ClassroomMode.jsx`、`utils/classroom.js`）：只有班級彙總，少於 3 位完成不給數字；不得加入姓名或個人分數。
- 他評匿名門檻（Sprint 36）：`planVisibility`——每類（含主管）≥3 位才單獨呈現；剩下的合計 1–2 位時把人數最少的已呈現類別併入；他評合計 < 3 位整份不顯示（`othersSuppressed`）。教練端 `coverage360.js`／`coachWorkbench.js` 的「他評不足」同步（合計 < 3 或同儕/部屬 1–2 位）。
- 日期輸入一律用 `utils/format.js` 的 `toDateInputValue`（當地日期）；不要用 `toISOString().slice(0, 10)`（台灣會少一天）。
- 走查：`npm run audit:mobile`（390 寬）、`npm run audit:desktop`（1280 寬），輸出 `mobile-audit-out/`、`desktop-audit-out/`（不進版控）；**要逐屏看截圖**，數字全綠不代表好用。新增入口（信件連結、導覽）要補 `e2e/entry-links.spec.js`。
- 計畫：`docs/IMPROVEMENT_PLAN_2026-11-C.md`。
- 學員端（Sprint 37–39）：報告一分鐘版 `utils/oneMinute.js`；四週微練習存在 `user.practice`（`routes/practice.js`，只有本人，第 2–4 週提醒信 `sendPracticeNudges`）；自助下載／刪除 `routes/me.js` + `lib/accountDeletion.js`——申請時把本人資料搬到 `user.deletionHold`（**新增任何「屬於某位使用者」的集合時，要同步加進 `requestDeletion`／`cancelDeletion`／`exportUserData`**），等待期間 `requireAuth` 只放行 `DELETION_ALLOWED` 的路徑，到期由 `purgeDueDeletions`（每小時）永久刪除，他評去識別化保留。
- 學員旅程（Sprint 41）：課後複測提示要課前滿 21 天或班級結束前 7 天（`nextStep.js` `retestDueAt`），之前是 `keep-going`；全站焦點構面只用 `utils/focus.js` 的 `focusDimension`（不要自己排序）；微練習與目標的行動用文字相同連結（`routes/practice.js` `links`，單一事實來源是目標行動的 done）；首頁只有一張 `ThisWeekCard`，新增學員待辦要加進 `utils/thisWeek.js` 而不是再加一條 chip；走查 `npm run audit:journey`。
- 教練會談與會後反思（Sprint 40）：集合 `coachingSessions`、`sessionReflections`（`lib/coaching.js`、`routes/coaching.js`、`coach/CoachingSessionsSection.jsx`、`components/ReflectionsPanel.jsx`）。反思全文只有該場會談的教練與管理者看得到；班級報告只放 `coachingSummaryForGroup` 的彙總（回饋 < 3 份不給平均）。期限預設 3 天、第 2 天提醒（`sendReflectionReminders`）。已列入刪除帳號的搬移與下載資料。

- 成長紀錄時間軸（Sprint 42）：`utils/growthTimeline.js` 把本人的目標／微練習／會談／反思整理成事件，穿插進 `JourneyTimeline`（分析頁）。新增「屬於使用者的活動」想進時間軸要改這支；只放本人資料，不放教練回覆全文與分數。

- 複測前回顧（Sprint 43）：`components/SinceLastCard.jsx` 在 `SurveyApp` 課後複測作答前顯示，資料來自 `summarizeSince`（與時間軸同一套事件）。

## 課後學習成效問卷（ai-course-post，班級限定）

- 客戶工作坊的課後問卷（韋能《AI 深度整合工作坊》）：滿意度、課前 vs 現在的能力自評、情境檢核、30 天承諾。設計稿 `docs/post-course-survey-design.md`；說明見 `docs/PLATFORM_MANUAL.md` 5.1。
- `assessments.classOnly`＋班級 `extraAssessmentIds`：只有附加了的班級成員看得到；**提交不寫 `groupId`**（寫 `surveyGroupId`），結果由伺服器 `lib/courseSurvey.js` 計算（標準答案只在伺服器）；教練只看彙總（`GET /coach/groups/:id/course-survey`，少於 3 人不顯示），個人明細不經 overview／ratee 回傳。
- 前後端題目結構的一致性由 `src/test/course-post.test.jsx` 檢查；改題目要兩邊一起改。30／60 天追蹤（Sprint 23）：`server/src/lib/courseFollowUp.js`，同意者在交問卷後滿 30／60 天收信（每人每階段一封、撤回即停），答案存 `courseFollowUps`；教練只看到完成人數與比例（到期 ≥ 3 人）。前後端題目一致性由 `src/test/course-follow-up.test.jsx` 檢查。

## 客戶專案專用（隱藏）題庫

- `assessments.hidden`（前端 `LIBRARY_HIDDEN`）：不出現在公開評測工具庫與一般學員的清單，只有教練、管理員與「班級使用它」的成員看得到；可以當班級的主要評量。`leadership-360-70`（經贏® 領導力八大構面行為評量，70 題 l1–l70，框架沿用 L9D，對照見 `docs/leadership-360-70-mapping.md`）是目前唯一的 hidden 題庫：森永專案專用。2026-11 曾短暫公開，但題目與公開的商用 360° 工具的架構與內容高度相似，**授權與歸屬確認前先改回專案專用**（要公開時：拿掉 `KNOWN_ASSESSMENTS` 與設定檔的 hidden／`LIBRARY_HIDDEN`，並補回首頁摘要 `ASSESSMENT_SUMMARIES` 與說明頁 `GUIDES`）。hidden 旗標以 `server/src/db.js` 的 `KNOWN_ASSESSMENTS` 為準，雙向同步（啟動時設定或清除資料庫裡的旗標）。與 `classOnly`（課後問卷，只能附加）是兩回事，見 `docs/PLATFORM_MANUAL.md` 5.00。批次匯入進來的帳號沒有密碼，教練不能直接加入班級（只能發邀請），要由管理員加入。

## 評量定義固定與防呆（Sprint 21）

- 改題庫「結構」（題數、題號、構面、子能力、反向題、量表、等級門檻）要先升版該題庫的 `ITEM_VERSION`，再更新 `src/test/fixtures/assessment-fingerprints.json`（`node scripts/print-fingerprints.mjs`）；測試會擋。文字修正不用。
- 批次上傳：選填 `phase` 欄（pre／post）標記課前課後，沒標記視為前測；缺題的列預設不匯入、欄位與評量對不上整檔擋下（`admin/batchValidation.js`）；匯錯了用「移除已匯入的作答」（先預覽再確認）。
- 客戶專案用「專案範本」開班（管理後台維護），評量鎖定；班級總覽有資料一致性警告（`lib/groupConsistency.js`）。

## 班級管理與 QR Code 報到

- 每筆作答提交都會寫入 `groupId`，精準對應提交當下所屬的班級（同一梯次）。班級報告
  （`GET /api/coach/groups/:id`）優先以 `groupId` 歸屬；`groupId` 為 `null` 的舊資料
  才退回「用當下成員名單反查」的相容邏輯，讓既有正式站資料不會從報告中消失。
  這個設計讓同一學員可重複參加多梯課程而不互相污染成績，也讓移出班級成員不會抹掉
  他當時的作答紀錄。
- 重複提交檢查以「班級 + 階段（課前/課後）」為鍵：同班同階段擋 409、同班課前→課後
  放行、不同梯次放行；不屬於任何班級時不擋（供「重新作答」與歷次趨勢功能使用）。
- QR Code 報到：班別多了 `joinCode`／`joinCodeCreatedAt` 欄位（單一代碼，重新產生會
  讓舊代碼立即失效；撤銷＝設為 `null`，可逆）。
  - `POST /api/coach/groups/:id/join-code`　產生／重新產生（限本班教練或 admin）。
    若班級尚未設定 `startDate` 會自動設為現在，避免學員掃碼後看到「尚未開放作答」。
  - `DELETE /api/coach/groups/:id/join-code`　撤銷。
  - `GET /api/public/join/:code`　**免登入**查詢班級／評量顯示資訊（不含成員或成績），
    代碼無效回 404，有獨立 rate limit。
  - `POST /api/groups/join`（需登入）　已登入使用者掃到另一個班級的 QR 時直接加入，
    不必重新註冊/登入。
  - `POST /api/auth/register`、`POST /api/auth/login` 可帶 `joinCode`，成功後自動加入
    對應班級，回應內含 `joinedGroup` 供前端導向該評量的作答頁。
  - 前端：`App.jsx` 讀取 `?join=CODE` 導向對應流程；`LoginPage.jsx` 顯示班級橫幅並把
    `joinCode` 併入註冊/登入請求；教練端 `GroupTab.jsx` → `QrCodeCard.jsx` 提供
    產生／重新產生／撤銷、複製連結、全螢幕投影（`qrcode` 套件以 `await import()`
    動態載入，避免灌進教練後台共用 chunk）。
- 帶有效 `joinCode` 的註冊/登入請求，rate limit 會放寬（預設每 5 分鐘 10 次 → 100 次），
  讓整班同時掃碼註冊不會被擋；額度仍有界，且綁定「持有教練發出的代碼」。

## Git 開發慣例

- 開發分支：`claude/ai-assessment-survey-4vhjun`（功能分支）。
- 推送：`git push -u origin <branch>`；推送後若無 PR 則建立 draft PR。
- 提交與 PR 前確保 `npm test`、`npm run build`、`npm run lint` 通過。

## VPS 部署環境

正式站：**https://assess.rong-rise.com**（單機、同網域）。完整指南見 `DEPLOYMENT.md`。

架構（本站採 Traefik 既有反向代理方案）：
```
Traefik (host 網路, 80/443, Cloudflare DNS challenge 自動簽 TLS)
   └─> Nginx (本機 127.0.0.1:8090, 不對外、不處理 TLS)
         ├─ /        靜態前端  /var/www/ai-assessment
         └─ /api     反向代理  →  後端 127.0.0.1:3101
```

關鍵路徑與埠（本站實況）：
- 前端原始碼：`/opt/ai-assessment/app`（git clone，checkout 功能分支）
- 後端程式：`/opt/ai-assessment/server`（由 `deploy.sh` rsync 同步）
- 前端靜態檔：`/var/www/ai-assessment`
- 資料檔：`/var/lib/ai-assessment/db.json.sqlite3`（SQLite，擁有者 `www-data`）；同目錄下的 `db.json`（若存在）是遷移前的舊檔快照，僅供備援參考，程式不會再讀寫它
- 後端埠 `PORT=3101`（3001 已被佔用）、Nginx 用 `8090`（8080 已被佔用）
- systemd 服務：`ai-assessment-api`

部署設定檔（repo 內 `deploy/`）：
- `deploy/deploy.sh` — 一鍵重新部署腳本
- `deploy/ai-assessment-api.service` — systemd unit
- `deploy/nginx/ai-assessment-behind-traefik.conf` — 本站使用（Traefik 後方）
- `deploy/nginx/ai-assessment.conf` — 獨立 Nginx + certbot 方案（非本站）
- `deploy/traefik/ai-assessment.yml` — Traefik 路由（需併入既有 dynamic.yml）

### 更新版本到 VPS（在 VPS 上執行）

```bash
cd /opt/ai-assessment/app
git fetch origin claude/ai-assessment-survey-4vhjun
git checkout claude/ai-assessment-survey-4vhjun
git pull origin claude/ai-assessment-survey-4vhjun
bash deploy/deploy.sh    # 重建前端 → 同步後端 → npm ci --omit=dev → 重啟服務 + reload nginx
```
`deploy.sh` 會保留 `.env` 與資料檔，結尾自動跑 `deploy/verify.sh`（PASS／WARN／FAIL，有 FAIL
結束代碼為 1）。部署後驗證：
```bash
bash deploy/verify.sh                 # 也可單獨重跑
curl -s localhost:3101/api/health     # {"ok":true,"version":{"commit":"<目前 commit>",...}}
```
`TRUST_PROXY` 要從外部網路開「管理後台 → 系統狀態」看「伺服器看到的你的 IP」才能確認。

> 注意：VPS 部署在 VPS 本機執行（`deploy.sh` 全是 `sudo systemctl`、`rsync` 等本機操作）。
> 雲端開發容器無法直接 SSH 部署到 VPS。

### 後端環境變數（`server/.env`，由 `server/.env.example` 複製）

必填鍵：`JWT_SECRET`、`PORT`（本站 3101）、`DB_PATH`、`ADMIN_EMAIL`、
`ADMIN_PASSWORD`、`NODE_ENV=production`。`.env` 已列入 `.gitignore`，不進版控。

選填鍵 `TRUST_PROXY`：本站架構 Traefik → Nginx → 這支 API 有兩層反向代理，且兩層都走
loopback，不設定的話 Express 會把所有請求都當成同一個 IP（Nginx 自己的位址），導致
註冊/登入 rate limit 形同全站共用一份額度。本站應設為 `2`，但**務必在部署後從外部
網路實際驗證** `req.ip` 讀到的是使用者真實 IP，不能只憑推論設定——設太高會讓偽造的
`X-Forwarded-For` 被當真、形同繞過限流，設太低則限流仍然全站共用。

選填鍵（寄信，Sprint 6）：`SMTP_HOST`／`SMTP_USER`／`SMTP_PASS`（三者齊全才啟用寄信）、
`SMTP_PORT`（預設 587）、`SMTP_FROM`。用於外部依賴狀態變化時寄告警信給 `ADMIN_EMAIL`
（`HEALTH_CHECK_INTERVAL_MINUTES`，預設 5 分鐘，0 關閉）與教練「寄送提醒信」
（`POST /api/coach/groups/:id/remind`，同班 1 小時冷卻）；未設定時兩者優雅停用。
學員通知信（複測提醒、教練評語通知，可在個人設定關閉）也走同一組 SMTP，
`NOTIFY_INTERVAL_MINUTES` 調整複測提醒檢查間隔（預設 60）。細節見
`docs/PLATFORM_MANUAL.md` 第 10.4 節。`AUTH_RATE_LIMIT` 只給 E2E 用，正式環境不要設。

> ⚠️ 安全守則：絕不在程式碼、提交訊息、文件或對話中索取或重現密碼、JWT 密鑰、
> SSH 金鑰等任何憑證。`.env` 僅在 VPS 上以實際值存在。

## CI

GitHub Actions `deploy.yml`：在功能分支 push 時 `npm ci` → `npm run build`
→ 部署到 GitHub Pages（base `/TEST/`，預覽用途，與正式 VPS 站獨立）。

## 疑難排解（VPS）

- 後端日誌：`sudo journalctl -u ai-assessment-api -f`
- Nginx 錯誤：`sudo tail -f /var/log/nginx/error.log`
- `502 Bad Gateway`：後端未啟動或埠不符 → 檢查服務與 `.env` 的 `PORT`。
- 登入後一直登出：確認 HTTPS 已啟用且 `NODE_ENV=production`（Secure cookie 需 HTTPS）。
- 整班掃 QR 註冊時出現「請求過於頻繁」：檢查 `.env` 的 `TRUST_PROXY` 是否已設定
  （見上方「後端環境變數」），未設定時所有使用者的請求都會被 rate limiter 當成同一
  個 IP。
- **整站 502、`verify.sh` 說 Nginx 沒在執行**（2026-12-05 事故）：`sudo journalctl -u nginx -n 30`。若是
  `bind() to 0.0.0.0:80 failed (98: Address already in use)`，代表有某個 Nginx 站台設定在聽 80／443，和 Traefik
  搶埠（本機同時有其他專案，例如 stock-watch 的舊 `listen 80`）。處理：用 `grep -rnE "^\s*listen" /etc/nginx/sites-available/`
  找出來（注意 `grep -r` 不跟 symlink，要查 `sites-available` 或用 `-R`），移除該站台在 `sites-enabled` 的捷徑（原檔保留）、
  `nginx -t` 通過才啟動。**本機所有站台只能聽 127.0.0.1 的高埠，80／443 只給 Traefik**；也不要啟動別專案宣告發布 80／443 的
  容器（如 calendar-caddy）。教訓：Nginx「reload 成功」不代表設定生效，改完要看 `systemctl is-active nginx`，並建議加外部監控。
- 備份：`bash deploy/backup.sh`（線上備份 + 完整性驗證 + 自動清舊檔，可排 cron；
  **不要**直接 `cp` 資料庫檔案——WAL 模式下服務執行中直接複製主檔案可能漏掉尚未
  checkpoint 的內容，細節見 `DEPLOYMENT.md`「備份與還原」）
