# 平台維運手冊

> 版本：2026-09　|　適用對象：**接手本系統維運與後續開發的工程師**
>
> 這份手冊回答「這個系統為什麼長這樣、整體怎麼運作、我要怎麼在不搞壞既有東西的
> 前提下繼續開發與維運」。跟其他文件的分工：
>
> | 文件 | 回答什麼問題 |
> |------|------|
> | **本檔（`docs/PLATFORM_MANUAL.md`）** | 架構、功能全貌、維運機制、系統目的——給**接手工程師**看 |
> | [`docs/user-manual.md`](./user-manual.md) | 畫面上每個按鈕做什麼——給**最終使用者**（學員／教練／管理者）看 |
> | [`CLAUDE.md`](../CLAUDE.md) | 給 Claude Code 這類 AI 協作工具的精簡速查表（指令、目錄結構、不可破壞的規則、文件索引）；細節都在本檔與模組文件 |
> | [`README.md`](../README.md) | 專案首頁，給第一次接觸的人 30 秒版本 |
> | [`DEPLOYMENT.md`](../DEPLOYMENT.md) | **從零開始**在一台全新 VPS 上架站的逐步操作手冊 |
> | [`docs/leadership-9d-spec.md`](./leadership-9d-spec.md) | L9D 評量的心理計量規格書（構面定義、計分公式、題目來源） |
>
> 本檔不重複 `DEPLOYMENT.md` 的逐行指令，而是解釋**為什麼**架構長這樣、各個環節
> **彼此的關係**，讓你在指令之外真正理解系統，也知道遇到沒寫在手冊裡的狀況時該
> 往哪裡查、往哪裡改。

---

## 目錄

1. [系統目的與商業脈絡](#1-系統目的與商業脈絡)
2. [架構總覽](#2-架構總覽)
3. [資料模型](#3-資料模型)
4. [評量引擎：設定驅動的核心設計](#4-評量引擎設定驅動的核心設計)
5. [四套評量題庫](#5-四套評量題庫)
6. [前端功能地圖（依角色）](#6-前端功能地圖依角色)
7. [後端 API 一覽](#7-後端-api-一覽)
8. [認證、權限與流量控制](#8-認證權限與流量控制)
9. [班級與 QR Code 報到機制](#9-班級與-qr-code-報到機制)
10. [第三方整合](#10-第三方整合)
11. [部署架構與維運](#11-部署架構與維運)
12. [測試與 CI](#12-測試與-ci)
13. [已知限制與技術債](#13-已知限制與技術債)
14. [常見維運情境 SOP](#14-常見維運情境-sop)

---

## 1. 系統目的與商業脈絡

「榕光評測」是**榕耀管理顧問**（RongRise Consulting，正式站
`https://assess.rong-rise.com`）用來支撐企業培訓與顧問業務的線上評測平台。
它不是一個通用問卷工具，而是圍繞著顧問公司實際的教學流程設計的：

1. **課前**：學員在正式課程開始前，先完成一份標準化評測，取得自己的職能／
   領導力／行為風格基準點。
2. **課中／課後**：教練（顧問公司的講師）透過教練後台查看整班的落點分布、
   針對個別學員或整班撰寫評語，並可要求同一批學員「課後」再測一次，
   系統自動比對課前 / 課後成績、量化學習成長。
3. **延伸學習**：報告頁最下方會依評測結果推薦「第二大腦」知識庫
   （`brain.rong-rise.com`）裡對應主題的文章，把「評測 → 診斷 → 學習」的
   閉環往下延伸一步，而不是評完測就結束（見第 10 節）。
4. **360° 多元評測**（部分題庫）：除了自評，也可以收集主管、同儕、部屬對
   同一人的評分，提供比自陳量表更立體的視角。

系統支援**多套題庫**（目前 4 套，見第 5 節），因為顧問公司針對不同課程／
不同客群設計了不同的評測工具，且未來會持續新增——這也是第 4 節「設定驅動」
架構存在的直接原因：新增一套題庫不需要改動計分引擎或報告元件本身。

三種角色、三種介面：

| 角色 | 是誰 | 主要任務 |
|------|------|---------|
| 學員 | 參加課程的企業員工/主管 | 填答評量、看個人報告與歷程 |
| 教練 | 顧問公司的講師 | 管理班級、看班級落點分析、撰寫評語、追蹤 360° 進度 |
| 管理者 | 顧問公司內部（CJ哥／營運） | 開關題庫、看全站統計、管理帳號角色、批次匯入名單 |

---

## 2. 架構總覽

單機部署、同網域，前後端分離但同源（省去 CORS 設定）：

```
瀏覽器
  │
  ├── /            React SPA 靜態檔（Vite build 產物）
  └── /api/*       Express REST API（JSON）
         │
         ├── SQLite（better-sqlite3，單一檔案）── 使用者／作答／題庫／班級／目標
         ├── OpenRouter API（外部）────────────── AI 聊天小幫手
         ├── 第二大腦 API（外部，brain.rong-rise.com）── 延伸閱讀文章
         └── SMTP 寄信服務（外部，選配）────────── 告警信、催交提醒信
```

正式站的實際反向代理層（VPS 上已有 Traefik 佔用 80/443，見第 11 節）：

```
Traefik (host 網路, 80/443, Cloudflare DNS challenge 自動簽 TLS)
   └─> Nginx (本機 127.0.0.1:8090, 不對外、不處理 TLS)
         ├─ /        靜態前端  /var/www/ai-assessment
         └─ /api     反向代理  →  後端 127.0.0.1:3101
```

### 技術棧

| 層 | 技術 | 備註 |
|----|------|------|
| 前端 | React 19 + Vite 8 + Tailwind CSS 3 | 手刻 SVG 圖表（雷達圖等），零圖表函式庫相依 |
| 前端路由 | react-router-dom 7 | `AppShell`／行銷頁皆 `lazy()` 拆分 chunk，見 `src/App.jsx` |
| 後端 | Node.js **≥22**（`better-sqlite3` 原生模組要求，Node 20 會在載入時 segfault）+ Express 4 | |
| 認證 | JWT（httpOnly cookie）+ bcryptjs | 見第 8 節 |
| 儲存 | SQLite（`better-sqlite3`，WAL 模式） | 每個 collection 的每筆記錄以 JSON 字串存一個 row，見第 3 節 |
| 前端測試 | Vitest + Testing Library | `src/test/` |
| 後端測試 | Node 內建 `node --test` + supertest | `server/test/` |
| E2E | Playwright（`@playwright/test` + `@axe-core/playwright`） | `e2e/`，`npm run test:e2e`，見第 12 節 |

### 前端目錄結構

```
src/
├── App.jsx, main.jsx, index.css       路由骨架、深色模式全域覆寫
├── survey/
│   ├── AppShell.jsx, SurveyApp.jsx    登入後主框架、作答流程
│   ├── admin/                         管理後台（AdminDashboard、批次匯入…）
│   ├── auth/                          登入/註冊/忘記密碼
│   ├── coach/                         教練後台（CoachDashboard、班級管理、360° 追蹤）
│   │                                   GroupWorkspace 拆成 GroupListPanel／
│   │                                   GroupOverviewSection／GroupSettingsSection
│   ├── components/                    ResultPanel、RadarChart、NarrativeReport、
│   │                                   LearningResources、GroupNarrativeReport…
│   │                                   printable-report/ 是 PrintableReport 依頁拆出的
│   │                                   子元件（CoverPage、LayerPage…）
│   ├── dashboard/                     UserDashboard（個人歷程/歷次趨勢）
│   ├── profile/                       個人設定
│   ├── data/assessments/              題庫設定（見第 4-5 節）
│   ├── marketing/                     行銷頁（About/HowItWorks/Showcase/FAQ）
│   ├── api/client.js                  唯一的後端 API 呼叫入口
│   └── utils/                         scoring.js（計分引擎）、narrative.js（敘事評語）、
│                                       suggestions.js（行動建議）
└── test/                              前端測試
```

### 後端目錄結構

```
server/src/
├── server.js                進入點（讀 .env、建立 db、監聽 PORT）
├── app.js                   createApp()：組裝所有 router，供正式環境與測試共用
├── db.js                    SQLite 初始化、collection 讀寫、KNOWN_ASSESSMENTS 種子
├── auth.js                  密碼雜湊、JWT 簽發/驗證
├── lib/
│   ├── authContext.js       requireAuth / requireAdmin / requireCoach 中介層
│   ├── buildInfo.js         讀 deploy.sh 寫入的 build-info.json（目前跑的是哪一版）
│   ├── health.js            外部依賴深度健康檢查＋狀態變化告警（見第 10.4 節）
│   ├── helpers.js           asyncHandler、輸入清洗（sanitizeXxx）
│   ├── joinCode.js          QR 報到代碼產生邏輯
│   ├── mailer.js            寄信（nodemailer + SMTP 環境變數，未設定時優雅降級）
│   ├── notifications.js     學員通知信：複測提醒、教練評語通知（見第 10.4 節）
│   └── learningResourceTopics.js   構面 → 第二大腦搜尋關鍵字對照表
└── routes/                  各功能的 Express Router（見第 7 節）
```

---

## 3. 資料模型

SQLite 只有一張實體表，用「collection + id」當複合主鍵，每筆記錄整包存成
JSON 字串（見 `server/src/db.js`）：

```sql
CREATE TABLE records (
  collection TEXT NOT NULL,   -- 'users' | 'submissions' | 'assessments' | 'groups' | 'goals'
  id TEXT NOT NULL,
  json TEXT NOT NULL,
  PRIMARY KEY (collection, id)
);
```

啟動時整批讀進記憶體陣列（`db.data.users`、`db.data.submissions` …），程式
邏輯全部對記憶體陣列操作，`db.persist()` 才用單一交易整批覆寫回 SQLite——
呼叫端介面因此跟舊版純 JSON 檔儲存完全相同，遷移對業務邏輯是透明的。這個
設計適合**課程規模、低併發**的使用情境（見第 13 節的規模限制）。

九個 collection 的角色：

| Collection | 內容 | 誰寫入 |
|---|---|---|
| `users` | 帳號（email、密碼雜湊、role: user/coach/admin、`disabled` 停用旗標（Sprint 11）、所屬 groupId、`preferences`——只收白名單鍵：`darkMode`／`defaultAssessmentId`／`notifyAssessment`／`notifyComment`） | 註冊/登入、管理者改角色、本人改設定 |
| `submissions` | 每一次評測作答（answers、算出來的 result、groupId、raterId/rateeId 用於 360°、教練評語、`commentNotifiedAt` 評語通知冷卻用） | 學員提交、教練留言 |
| `assessments` | 題庫 metadata（id/name/description/enabled），**不含題目本體**——題目在前端 `src/survey/data/assessments/*.js` | 開機自動種子（見下） |
| `groups` | 班級（成員名單、joinCode、startDate、發佈狀態、`lastReminderSentAt` 催交信冷卻用） | 教練建立/管理 |
| `goals` | 個人發展目標（含 `baselineAverage`、`reviewDate`，見第 10.2 節學習閉環；`reviewReminderSentAt` 記錄複測提醒信已寄） | 學員自己 |
| `readingList` | 學員從延伸閱讀加入的文章清單（url/title/excerpt/read…），只有本人讀得到（見 `routes/readingList.js`） | 學員自己 |
| `learningResourceClicks` | 延伸閱讀文章點擊事件（純計數用，供管理後台彙總，不對外曝光個人身分） | 前端 fire-and-forget 記錄 |
| `assessmentContent` | 題庫「文字層」覆寫（Sprint 10，見第 4.4 節）：每個題庫一筆，含 `draft`（草稿）、`published`（目前生效版本）、`history`（歷次發佈，最多 20 筆）。只存管理者改過的欄位，沒有紀錄＝完全用程式碼內建的題庫 | 管理者（後台「題庫內容」） |
| `systemStatus` | 系統狀態（目前只有一筆 `deepHealth`：外部依賴上一次檢查的結果，供告警比對「有沒有變化」，見第 10.4 節） | 後端排程 |

**新增題庫不需要寫遷移腳本**：`db.js` 開機時若 `assessments` 為空就用
`KNOWN_ASSESSMENTS` 陣列全新種子；若已非空（例如正式站既有資料庫），會逐一
比對，把「清單裡有、資料庫裡還沒有」的項目補進去（見第 14 節「新增一套
評量題庫」的 SOP，這是這個機制存在的原因）。

**舊版純 JSON 檔案自動遷移**：`DB_PATH` 若指向的檔案不是 SQLite（`.sqlite3`
不存在但原始 `DB_PATH` 存在），開機時會解析成 JSON、灌進新的 `${DB_PATH}.sqlite3`
檔案，原始檔案完全不動——不需要額外備份步驟就自帶「遷移前快照」。

---

## 4. 評量引擎：設定驅動的核心設計

這是整個系統最關鍵的架構決策，理解它才看得懂為什麼新增題庫這麼輕量：
**題庫是純資料設定，計分/報告邏輯完全共用一份程式碼**。

### 4.1 題庫設定檔的形狀

每套題庫是 `src/survey/data/assessments/` 底下一個檔案，匯出一組常數：

```js
ID, NAME, NAME_EN, ABBR, DESCRIPTION
SUPPORTS_360          // 是否開放 360° 多元評測
SCALE_MIN, SCALE_MAX  // 量表範圍（目前都是 1–5）
DIMENSIONS             // 構面陣列，每個構面帶自己的 questions
ALL_QUESTIONS, TOTAL_QUESTIONS, MIN_SCORE, MAX_SCORE   // 由 DIMENSIONS 衍生
LEVELS 或 PROFILES     // 落點/風格對照表（見 4.2）
dimensionRating(average)  // 單一構面平均分 → 評語標籤（依題庫語意客製）
PROFILE_MODE           // 選填，見 4.2
getProfileKey(dimensions)  // PROFILE_MODE 題庫選填，見 4.2
COMMENTARY             // 選填，有才顯示「敘事報告」章節
RATER_PROMPT           // 選填，SUPPORTS_360 題庫用；360° 他評頁「您正在評估
                        // 「王小明」＿＿」的語尾（見 SurveyApp.jsx），未提供時
                        // 用中性預設「的日常行為表現」。PROFILE_MODE 題庫尤其
                        // 該設，因為預設語氣（「行為表現」）暗示有優劣之分。
```

`src/survey/utils/scoring.js` 是**唯一**的計分引擎，`buildResult(answers, config)`
吃任何一份符合上述形狀的 config，跑出結構一致的 `result` 物件（`total`,
`dimensions`, `level`, `strongest`, `weakest`…）。`ResultPanel.jsx`、
`PrintableReport`、`GroupWorkspace`、`aggregateStats` 等所有報告相關元件都只認
這個 `result` 形狀，**完全不知道自己在渲染哪一套題庫**——這是「新增題庫不用
碰報告元件」的關鍵。

### 4.2 兩種計分模型：LEVELS vs PROFILES

系統裡有兩類本質不同的心理計量構念，共用同一個引擎但走不同分支：

**(A) 傳統「總分 → 成熟度」模型**（`ai-competency`、`leadership-9d`）：
構面有明確的「高分較好」語意，可以加總成一個有意義的總分，對照
`LEVELS`（`{min, max, badge, badgeEn, color, desc, advice}` 的陣列）判斷
整體落在哪個成熟度級距。`getLevel(total, config)`。

**(B) 「風格/原型輪廓」模型**（`disc`、`archetype`，`PROFILE_MODE: true`）：
構面之間**沒有優劣**，加總成單一總分沒有心理計量意義（例如 DISC 的四個
構面本來就可能同時都很高或都很低）。這類題庫不設 `LEVELS`，改設
`PROFILES`（物件，key 是某種構面組合、value 跟 `LEVELS` 條目同形狀）。

`getProfileLevel(dimensions, config)` 的推導邏輯是可插拔的：
```js
const key = typeof config.getProfileKey === 'function'
  ? config.getProfileKey(dimensions, config)   // 題庫自訂
  : defaultProfileKey(dimensions);             // 預設：分數最高兩個構面組合
return config.PROFILES[key] ?? config.PROFILES.default;
```
- **DISC** 的四個構面互相獨立（unipolar，各自可高可低），用預設邏輯：
  分數最高的兩個構面 key 化（如 `dominance+influence`）查表。
- **識己®** 的四組構面是**二元對立光譜**（bipolar，如「外向 vs 內向」），
  每一軸自己的分數落在哪一端才有意義，因此提供自己的 `getProfileKey()`：
  每一軸各自判斷 `average >= 3` 選哪一極，四軸端點組合成一個代碼（如
  `外念理序`），對照 16 種原創原型。

新增一套「風格輪廓型」題庫時，要先想清楚構面之間是 (A) 獨立可疊加、還是
(B) 二元對立，這決定要不要寫自己的 `getProfileKey`。

`ResultPanel.jsx` 依 `config.PROFILE_MODE` 切換呈現：PROFILE_MODE 不顯示
總分／達成率／百分位排名（顯示會誤導使用者以為有高低之分），「最強／
最弱構面」也改標成中性的「主要／次要風格」。

### 4.3 敘事報告與客製建議

- `COMMENTARY`（選填）：題庫若提供，`NarrativeReport` 元件才會渲染「敘事
  報告」章節，用 `seed = hash(總分 | 構面ID)` 選模板，確保同一份報告每次
  看到的文字穩定、但不同人之間有變化，避免罐頭感。目前只有 `leadership-9d`
  設了完整的 `COMMENTARY`（含三圈層 `LAYERS`：個人基礎/人際協作/組織領導）。
- `buildSuggestions(result, config)`（`utils/suggestions.js`）：依構面分數
  給「優先強化」「發揮優勢」的客製建議，不依賴 `COMMENTARY`，L9D 以外的
  題庫也有。
- **構面說明與落差提示（Sprint 22）**：
  - 題庫的 `DIMENSION_COMMENTARY`（構面 × high／mid／low，`bandOf` 同一組門檻 4.5／3.5）給報告顯示構面專屬說明；`COMMENTARY` 仍是子能力語句。L9D 與 70 題 360° 共用同一套（70 題多「應變與創新」）。文字修改不影響結構指紋與 `ITEM_VERSION`。構面名稱以系統名稱為準（領導影響力、建立關係、應變與創新、人才發展、自我成長）。
  - 題庫的 `DIMENSION_DEFINITIONS`（構面 id → 一句話定義）給 360° 報告最前面的「評量項目與定義」用（`utils/report360.js` 的 `buildFramework`，數字與等級全從題庫設定算）；新增構面要補定義（有測試檢查 L9D 與八大構面都有）。
  - 構面落差提示在 `utils/dimensionInsights.js`（規則＋學員可讀文字＋建議課程），目前只有「任務管理低、執行力高」，門檻暫定。新增規則要補測試（`src/test/dimension-text.test.js`）。

### 4.4 題庫文字的後台覆寫（Sprint 10）

題庫本體仍寫在 `src/survey/data/assessments/*.js`（那是預設值）；管理者可在「管理後台 → 題庫內容」
修改**文字層**欄位，修改存在資料庫的 `assessmentContent`，載入時蓋在程式碼題庫上面。
**不動計分**：題數、反向題、分數門檻、等級區間、風格型題庫的風格內容都不在範圍內。

| 可覆寫（白名單） | 設定位置 |
|---|---|
| 構面名稱、副標 | `DIMENSIONS[].name`／`subtitle` |
| 子能力名稱 | `DIMENSIONS[].subDimensions[].name` |
| 題目文字 | `DIMENSIONS[].questions[].text` |
| 子能力評語 | `COMMENTARY[subId].high／mid／low` |
| 落點等級說明、發展建議 | `LEVELS[].desc`／`advice`（風格型題庫除外） |

**資料流**

1. 後端：`routes/admin.js` 的 `/api/admin/assessment-content/:id`（`GET`、`PUT .../draft`、`DELETE .../draft`、
   `POST .../publish`、`POST .../rollback`）全部 `requireAdmin`；`GET /api/assessments/content`（任何登入者）
   只回**已發佈**版本。白名單與字數上限在 `lib/assessmentContent.js`（伺服器不知道前端題庫有哪些 id，
   所以只驗形狀、key 格式與長度；指向不存在 id 的覆寫由前端忽略）。發佈與還原寫稽核日誌；
   還原＝以舊內容發佈成**新版本**（版本號單調遞增，歷史不改寫）；`version: 0` 還原成內建原文。
2. 前端套用：`content/ContentProvider.jsx` 在 `AppShell` 最外層載入已發佈覆寫（逾時 4 秒就用內建，不擋畫面），
   呼叫 `data/assessments/overrides.js` 的 `applyContentOverrides()`——**就地修改**題庫設定物件
   （`ALL_QUESTIONS`、`COMMENTARY`、`LEVELS` 跟 `DIMENSIONS` 共用同一批物件，改一處全站一致）。
   第一次動手前先存原始快照，之後每次都先還原再套用，所以可以重複套用，`getBuiltinContent()` 隨時能給編輯器內建原文。
   套用後 `version` +1，`AppShell` 用它當 key 重新渲染已畫出的頁面（管理後台例外，避免洗掉編輯中的內容）。
3. **舊報告的顯示用字**：作答結果（`result`）是送出當下存下來的快照，裡面有當時的構面／副標／子能力名稱與
   等級說明。`api/client.js` 的 `request()` 會對每個回應呼叫 `refreshResultsInPlace()`
   （`data/assessments/refreshResult.js`），以 id 對應、用**目前**題庫文字換掉這些顯示用字——
   所以改錯字會傳到既有報告，也不會出現同一份報告「名稱是舊的、評語是新的」。**只換文字**，
   分數、等級 id、落點、顏色、答案都不動。風格型題庫的等級說明維持快照。
4. 預覽：`previewDraft()` 只在管理者自己分頁的記憶體套用草稿，頂端有橫幅，重新整理或「結束預覽」即恢復。

**測試**：`server/test/assessment-content.test.js`（白名單、權限、草稿／發佈／還原／歷史上限、不影響已作答資料）、
`src/test/content-overrides.test.jsx`（套用層、不碰計分欄位、Provider）、`content-editor.test.jsx`（編輯器）、
`refresh-result.test.js`（舊報告用字更新）、`e2e/admin-content-edit.spec.js`（改文字 → 預覽 → 發佈 → 學員看到 →
舊報告名稱更新 → 還原）。

**已知限制**：目前只有文字層；要增刪題目、改反向題或分數門檻，仍是改程式碼並視為新版本題庫（見第 14 節）。
覆寫是「蓋在程式碼上」的——程式碼裡的題庫文字之後若被工程師改了，沒有被覆寫的欄位會跟著變、被覆寫的欄位維持管理者的版本。

**改題庫設定檔時的守則**：不要在模組載入時把這些文字（名稱、題目、評語、等級說明）複製到別處快取，否則覆寫不會生效；要用就在使用當下從設定物件讀。

---

## 5. 四套評量題庫

| 題庫 ID | 名稱 | 模型 | 構面 | 題數 | 360° | 特色 |
|---|---|---|---|---|---|---|
| `ai-competency` | AI 全方位職能實戰課前評測 | LEVELS | 6 大構面 | 48 題（含反向題） | 否 | 課前評測，測 AI 工具使用職能 |
| `leadership-9d` | 經贏® 領導力九大構面行為評量（L9D） | LEVELS | 9 大構面 / 20 子能力 | 90 題（含反向題） | 是 | 行為錨定量表（BARS），三圈層分組，完整敘事報告；規格詳見 `docs/leadership-9d-spec.md` |
| `disc` | DISC 行為風格評測 | **PROFILE_MODE** | 4 大構面（互相獨立） | 32 題（含反向題） | 是 | 風格輪廓，6 種主流組合 + default，中性用語（無優劣） |
| `archetype` | 識己®性格原型評測 | **PROFILE_MODE** | 4 組性格光譜（二元對立） | 40 題（含反向題） | **否**（見下） | 16 種原創原型，自陳偏好量表 |

### 5.00 客戶專案專用（隱藏）題庫：`leadership-360-70`

`assessments` 紀錄帶 `hidden: true`（`db.js` 種子）：`GET /assessments` 對教練與管理員一律回傳；對一般學員只有在「自己的班級使用它（主要或附加評量）」時才回傳；前端題庫設定另有 `LIBRARY_HIDDEN = true`，不列入公開評測工具庫與說明頁。`hidden` 與 `classOnly`（課後問卷，只能附加、不能當班級主要評量）不同：hidden 的題庫可以當班級的主要評量。框架沿用 L9D（構面、子能力、圈層、等級、敘事評語），對照與差異見 `docs/leadership-360-70-mapping.md`。題號 `l1`–`l70` 對應客戶表單的題號，批次上傳（管理後台，`POST /admin/batch-import`）的欄位就是 `ratee_email, ratee_name, rater_type, rater_email, rater_name, l1…l70`；匯入的帳號沒有密碼（`source: 'imported'`），只能由管理員加入班級。測試：`server/test/batch-import-360.test.js`、`hidden-assessment.test.js`、`src/test/leadership-360-70.test.js`。

**來源與公開條件**：`leadership-360-70`（經贏® 領導力八大構面行為評量，70 題 l1–l70，框架沿用 L9D，對照見 `docs/leadership-360-70-mapping.md`）是目前唯一的 hidden 題庫，客戶甲專案專用。2026-11 曾短暫公開，但題目與公開的商用 360° 工具的架構與內容高度相似，**授權與歸屬確認前先改回專案專用**（要公開時：拿掉 `KNOWN_ASSESSMENTS` 與設定檔的 hidden／`LIBRARY_HIDDEN`，並補回首頁摘要 `ASSESSMENT_SUMMARIES` 與說明頁 `GUIDES`）。hidden 旗標以 `server/src/db.js` 的 `KNOWN_ASSESSMENTS` 為準，雙向同步（啟動時設定或清除資料庫裡的旗標）。與 `classOnly`（課後問卷，只能附加）是兩回事。批次匯入進來的帳號沒有密碼，教練不能直接加入班級（只能發邀請），要由管理員加入。2026-12 起此題庫與 L9D 已下架，見 `docs/RETIRE_L9D.md`。

### 5.0000 評量定義固定與防呆（Sprint 21）

- **版本與指紋**：每份評量設定檔匯出 `ITEM_VERSION`；`utils/assessmentFingerprint.js` 取「結構」（構面、子能力、題號、反向題、subId、量表、等級門檻；不含任何顯示文字）的雜湊，登記在 `src/test/fixtures/assessment-fingerprints.json`。改結構時：先升版 `ITEM_VERSION`，再 `node scripts/print-fingerprints.mjs > src/test/fixtures/assessment-fingerprints.json`。已有人作答的評量，舊結果是快照，不會跟著變，所以結構變更一律開新版本。
- **批次上傳驗證**：`admin/batchValidation.js`（`validateAndScore`、`columnReport`）。伺服器 `POST /admin/batch-import` 另外拒絕 `result.assessmentId` 與目標不一致的列。「移除已匯入的作答」先 `GET /admin/batch-import/:id` 預覽筆數與受評者。選填 `phase` 欄（pre／post）標記課前課後，沒標記視為前測；缺題的列預設不匯入、欄位與評量對不上整檔擋下；匯錯了用「移除已匯入的作答」（先預覽再確認）。
- **專案範本**：集合 `projectTemplates`（`lib/projectTemplates.js`），管理後台「專案範本」維護；教練 `GET /coach/project-templates`；`POST /coach/groups` 帶 `templateId` 時評量與專屬班級以範本為準，另選評量回 400 `TEMPLATE_LOCKED`，班級存 `templateId`，`PUT /coach/groups/:id` 不能改評量（範本被刪就不再鎖）。
- **班級一致性警告**：`lib/groupConsistency.js`，`GET /coach/groups/:id` 回 `warnings`，班級總覽最上方顯示。

### 5.000 360° 完整報告（PDF）

`utils/report360.js`（純函式 `build360Report`）整理資料、`components/ThreeSixtyReport.jsx` 負責版面（沿用 `#report-portal` 與列印樣式）。入口：班級總覽成員表的「360° 報告」（該成員有他評時）、`MultiRaterDashboard` 的「產出 360° 完整報告（PDF）」。適用非嚴格隱私的 360° 題庫（`SUPPORTS_360` 且非 `STRICT_RATER_PRIVACY`；領導力羅盤有專屬匿名報告）。規則：自評取最新一筆；每位評分者（類別＋填答者）取最新一筆；「他評合計」是所有他評評分者的等權重平均；差距＝自評 − 他評合計，≥ 0.5 為盲點、≤ −0.5 為被低估的優勢；他評落點用題庫的 `LEVELS` 門檻；沒有他評時報告以自評為依據。目前不含逐題層級（教練端 API 不回傳 `answers`）。

**圖表與門檻**：`utils/report360.js` 算出 `subRanking`、各子能力的各類評分者平均與群組間差距；`components/threesixty/GroupCharts.jsx` 畫圖（自有配色，群組用中文名稱）。參考區間帶 `REF_BAND` ＝ 子能力語句的「中」段（3.5–4.5）；群組間差距旗標：構面 ≥ 1.0、子能力 ≥ 1.5。改門檻改 `report360.js` 的常數即可。

**匿名門檻**：同儕／部屬少於 `MIN_GROUP_SHOWN`（3）位不單獨呈現分數，只併入「他評合計」（`shownTypes`／`hiddenTypes`；A4 與手機閱讀版都用它）；改報告畫面時用 `r.shownTypes`，不要自己用 `r.counts[t] > 0` 判斷。完整規則（`planVisibility`）見 `docs/DEVELOPER_REFERENCE.md` 9.2。

### 5.0000a 客戶版成效報告（Sprint 24）

`components/GroupPrintableReport.jsx`：班級報告有「客戶版／教練版」（工具列切換，預設客戶版，檔名 `detail` 帶版本）。客戶版不含 `RankingPage` 與 `MemberSummaryPage`（不出現個人姓名與排名）。新增章節：`ExecutiveSummaryPage`（`utils/groupSummary.js` 的 `buildExecutiveSummary`：參與率、優勢／發展各 3 個構面、建議下一步沿用 `DIM_DEVELOPMENT`、前後變化、行動成果）、`PrePostPage`（`buildPrePostChapter`，資料來自 `utils/prePost.js` 的 `buildPrePost`，只比配對樣本，`MIN_PAIRED = 3`，不足不出現）、`CourseSurveyPage`（呼叫 `GET /coach/groups/:id/course-survey`，沿用伺服器彙總與少於 3 人不顯示）。手機閱讀版（`GroupReadView`）同步；改報告內容要 A4 與閱讀版兩邊一起改。

### 5.0 班級前測分布與前後測比較

`utils/prePost.js`（純函式）＋ `coach/PrePostAnalysis.jsx`，顯示在教練「總覽」。每人每階段取最新一筆自評（沒有 phase 的舊資料視為前測）；比較只用配對樣本；構面用 `result.dimensions[].average`（1–5）才能跨題數比較。適用條件 `supportsPrePost(config)`：有 `LEVELS`，且不是 `PROFILE_MODE`／`SCORING`／`REPORT` 專屬計分的題庫；不適用的題庫仍用 `GroupGainReport`。人數少（一班十幾人）所以只提供描述統計與效果量 dz，不做顯著性檢定；dz 需 ≥5 人且差有變異才提供。

### 5.1 課後學習成效問卷（`ai-course-post`，班級限定）

為客戶工作坊（例如客戶乙《AI 深度整合工作坊》）設計的課後問卷，**不是一般評測**：
- **班級限定（`classOnly`）**：`assessments` 紀錄帶 `classOnly: true`；只有「班級附加了這份問卷」的成員在 `GET /assessments` 看得到，其他人（含教練、管理員）清單裡都沒有；首頁評測工具庫與建班選單也不列出（前端題庫設定 `CLASS_ONLY = true`）。
- **附加方式**：教練在「成員與設定」勾「附加課後學習成效問卷」→ 班級欄位 `extraAssessmentIds: ['ai-course-post']`（`PUT /coach/groups/:id`，只收存在、已啟用、classOnly 的 id，並寫稽核）。班級原本的 `assessmentId`（課前評測）不變。
- **提交**：`POST /submissions` 有獨立的 classOnly 分支（`routes/submissions.js`）：必須是附加班的成員、班級在開放期間內、每人每班一次；答案經 `lib/courseSurvey.js` 白名單清洗；**結果由伺服器計算**，不採用前端送來的 `result`。紀錄**刻意不寫 `groupId`**（寫 `surveyGroupId`），所以不會混進班級原本的課前／課後報告、統計、催交與匯出。
- **題型與計分**：前端題目與解析在 `data/assessments/ai-course-post.js`；標準答案、構面對應、欄位白名單在伺服器 `lib/courseSurvey.js`，兩邊的一致性由 `src/test/course-post.test.jsx` 檢查。構面沿用 `ai-competency` 的 id 與順序，結果頁可以把「課前評測／課前回溯／現在」放在一起比較。
- **隱私**：教練與班級承辦只看到彙總——`GET /coach/groups/:id/course-survey`：完成率永遠顯示；少於 3 人時不顯示任何彙總；開放文字不附姓名、依文字排序；被排除（不列入統計）的人不計入。個人的作答與結果不經由教練的 `overview`、`submissions/ratee` 回傳（本人與管理者除外）。
- **彙總不能被用來回推個人**：彙總的對象是「已交問卷的人」，之後的排除或退班不改變它（否則教練可以排除某人再重新查詢，用前後差回推個人答案）；追蹤同意數與到期日只在人數 ≥ 3 時提供；全站基準（benchmark）對這份問卷一律回空；課後問卷不能設成班級的主要評量。
- **30／60 天追蹤**：目前只實作「**同意與到期日**」——題目 D7 取得明確同意（預設不勾），彙總顯示同意人數與 30／60 天到期日；學員可在結果頁撤回（`PATCH /course-survey/follow-up`，寫稽核）。**追蹤問卷本身與寄信排程尚未實作**（需要先確認 SMTP）；60 天後建議請學員重做 48 題（既有的課前／課後比較）。
- 設計稿與題目全文：`docs/post-course-survey-design.md`。
- **前後端題目結構的一致性**由 `src/test/course-post.test.jsx` 檢查；改題目要兩邊一起改。
- **30／60 天追蹤（Sprint 23，已實作；上面「30／60 天追蹤」一條寫「尚未實作」的部分以本條為準）**：`server/src/lib/courseFollowUp.js`，同意者在交問卷後滿 30／60 天收信（每人每階段一封、撤回即停），答案存 `courseFollowUps`；教練只看到完成人數與比例（到期 ≥ 3 人）。前後端題目一致性由 `src/test/course-follow-up.test.jsx` 檢查。

> 識己® 不開放 360°：測的是「天生比較自在的內在傾向」，屬自陳量表，讓
> 別人代填猜測的效度遠不如本人自陳，故 `SUPPORTS_360 = false`。

四套題庫的題目分數固定 1–5（`SCALE_MIN`/`SCALE_MAX`），皆支援 `reversed: true`
反向計分題（`effectiveScore = reversed ? (SCALE_MAX + SCALE_MIN - raw) : raw`）。

行銷頁的題庫摘要卡片資料在 `src/survey/marketing/assessmentSummary.js`，
新增題庫時記得同步更新（否則行銷頁不會顯示新題庫）。

---

### 5.4.1 各評測的說明頁（`/guide/:id`）
`marketing/GuidePage.jsx` 依題庫設定產生每份評測的說明頁（構面與子面向、題數、量表、等級或原型清單、是否支援 360°），用途與讀法來自 `data/assessment-guides.js`（編輯層，只寫題庫設定本身已經說過的事）。新增評測時一定要同時補 `GUIDES`（或像領導力羅盤一樣提供 `FRAMEWORK_PATH` 專屬頁），`src/test/guide-pages.test.jsx` 會檢查。`/guide/leadership-compass` 會導向 `/framework`。

### 5.5 領導力羅盤與接班準備度評測（2026-10-18 起，預設停用）

> 2026-10-19（Sprint 19）：新學員改以**邀請連結**入班——後台匯入 Email 後產生專屬連結與邀請碼（14 天、單次、綁定 Email），教練可複製／匯出／重新產生／撤銷／寄信；沒有邀請碼自行註冊不會自動入班。詳見 `docs/onboarding-invitations-spec.md`。

> 2026-10-18 起（第二批修補）：敏感操作寫入資料庫的 `auditLog` 集合（只增不改），管理後台「稽核紀錄」可查；「身分還原」分頁走 `POST /api/submissions/ratee/:id/reveal`（必填理由、寫稽核）。登入有每帳號鎖定（5 次／15 分鐘）與失敗 IP 額度，AI 小幫手有每人每日額度（`CHAT_DAILY_LIMIT`）。

> 2026-10-18 起（全站審查第一批修補）：領導力羅盤的**他評需要邀請**——受評者本人或班級教練邀請同班成員（`POST /api/rater-invites`，`routes/invites.js`），評分者在「360° 評測 → 等你評測的人」開始評測，身分類型由邀請決定；教練對已有帳號的人**只能發班級邀請**（`/api/groups/invites`），本人接受才入班。伺服器另外驗證評量已啟用、高敏感評量已同意現行政策。
完整的設計、決策紀錄與實作紀錄在 [`docs/leadership-new/`](leadership-new/)（尤其 `04-platform-spec-v0.1.md` 第 16–22 節）。維運要知道的重點：
- **設定檔**：`src/survey/data/assessments/leadership-compass.js`（題目由 `scripts/build-compass-config.mjs` 從 `docs/leadership-new/items-candidates-*.json` 產生到 `compass-items.generated.js`，**不要手改**）、`succession-intent.js`；敘事文字在 `compass-narrative.js`、`utils/successionText.js`。
- **計分**不走共用的 `utils/scoring.js`，而是各自的 `utils/compassScoring.js`、`utils/successionScoring.js`（題庫以 `SCORING` 提供，`SurveyApp` 會優先使用）；結果頁用專屬元件（`REPORT: 'compass' | 'succession'`）。其他四個題庫的行為完全不變。
- **預設停用**：後端 `KNOWN_ASSESSMENTS` 的 `enabled: false`，管理者在「評量」啟用後才會出現在班級建立選單與學員畫面；首頁摘要的 `hidden: true` 要在正式推出時一併移除。
- **360° 隱私規則**（伺服器端強制，`server/src/lib/compassPrivacy.js`，只對領導力羅盤）：受評者與教練只看到彙整；同類 ≥3 位才單獨顯示、不足併入他評合計、合計 ≥3 位才顯示；上級評分須受評者同意（`PUT /api/auth/compass-manager-share`）；教練總覽與班級詳情把他評去識別化並移除分數與時間；管理員還原身分須 `deanonymize=1` 且 `reason` ≥5 字，並寫稽核紀錄 `view_rater_identity`。
- **組織診斷**（班級分頁）的匿名分級：≥5 位完整、3–4 位只有平均、<3 位只有完成率；只用自評（他評落差的群體分布尚未提供）。
- **已知限制**：L9D 與 DISC 的比較基準（`/assessments/:id/benchmark`）仍會把他評提交算進去，領導力羅盤已修正；後台題庫文字編輯尚未涵蓋羅盤的敘事文字與他評版題目文字；管理員還原身分只有 API。
- **隱私政策**：新增「職涯意向資料」「上級評分顯示同意」並更新可見對象；版本 `2026-10-18`。
- **定位與計分設計**：原創的領導力評量（取代 L9D 是長期方向，**目前 L9D 不動、兩者並存**）與獨立的接班準備度評測；設計、決策與實作紀錄在 `docs/leadership-new/`（`04-platform-spec-v0.1.md` 第 16–22 節最重要）。計分是各自獨立的純函式（`utils/compassScoring.js`、`utils/successionScoring.js`），**不走共用的 `scoring.js`**，題庫以 `SCORING`／`selectForm`／`REPORT` 讓 `SurveyApp`、`ResultPanel`、`PrintableReport` 分派到專屬元件。沒有總分與排名；切分點（`THRESHOLDS`、`NARRATIVE_BANDS`、`STANCE_BANDS`）都是暫定值，試測後校準。
- **360° 隱私補充**：「他評合計」不得被相減還原；教練看不到評分者身分；**他評須先有邀請**（`routes/invites.js`：受評者或班級教練邀請同班成員，`raterInvites`），教練對已有帳號的人只能發班級邀請（`groupInvites`），本人接受才入班。**改動這些規則要同步改政策文字與測試。**
- **稽核**：用 `auditLog(req, action, extra)`（`lib/helpers.js`）：同時寫日誌與資料庫 `auditLog` 集合，管理後台可查；**新增敏感操作時記得呼叫**。
- **啟用前提**：後端 `KNOWN_ASSESSMENTS` 預設 `enabled: false`；啟用前要先部署新版隱私權政策（`POLICY_VERSION` `2026-12-05.1` 起；政策目前為「暫定版」`POLICY_META.provisional`，法務審閱後移除旗標）。備份還原演練：`bash deploy/restore-drill.sh`（不動正式資料庫）。
- **生成檔**：`compass-items.generated.js` 勿手改，改 `docs/leadership-new/items-candidates-*.json` 後重跑 `scripts/build-compass-config.mjs`。

## 6. 前端功能地圖（依角色）

### 學員
- 首頁「下一步」卡片（`components/NextStepCard.jsx`，判斷邏輯在
  `utils/nextStep.js`，純函式、有獨立測試）：依優先序告訴學員現在該做什麼
  （課前未作答 → 課後未作答 → 還有 360° 他評待完成 → 有目標到期該複測 → 看報告
  → 新帳號開始第一次評測），下方接班級狀態條（`GroupStatusBar.jsx`）與目標
  進度摘要（`GoalProgressChip.jsx`）
- 首頁「我的評量」：列出可作答的題庫（依 `assessments.enabled` 過濾；**班級指定的題庫排最前面**、有「班級指定」標籤與外框；已加入班級的學員不顯示新手引導，因為「下一步」卡片已經在講該做什麼），每張
  卡片有狀態標籤（未作答／課前已完成／課後已完成／可重測）
- 作答：Likert 量表逐題填答，支援中途離開續答。`QuestionCard.jsx` 的五個選項
  在手機上也是一列五格（48px 觸控目標，兩端標籤放在下方），第一次作答某題後
  自動捲到**下一個未作答**的題目（改答不跳；鍵盤 1–5 作答時焦點一併移過去；
  `prefers-reduced-motion` 時不做平滑捲動）。作答中隱藏 AI 小幫手浮動按鈕，
  避免擋住選項，提交後才出現
- 360° 多元評測（支援的題庫）：除自評外可邀請他人對自己評分
- 通知信（需設定 SMTP，見第 10.4 節）：發展目標到了預計檢視日寄「複測提醒」、
  教練留評語時寄「有新評語」通知；可在「個人設定 → 通知偏好」各自關閉
- 提交後即時看到報告（`ResultPanel`）：雷達圖、構面落點、客製建議、
  （L9D）敘事報告、**延伸閱讀**（見第 10.2 節，放在報告最下方，可加入學習
  清單或發展目標）
- 「我的分析」（`UserDashboard`）：歷次作答趨勢、目標追蹤（含設定時 → 最新的
  構面分數變化，見第 10.2 節）
- 「我的學習」（`learning/MyLearningPage.jsx`）：彙整進行中目標與學習清單，
  可標記文章已讀／移除
- 個人設定：改密碼、基本資料。入口在頁首右上角的帳號選單
  （`components/UserMenu.jsx`），跟使用說明、手冊下載、登出收在一起
- AI 評測小幫手：浮動聊天按鈕，依角色帶不同 system prompt 上下文

### 教練
- 教練後台總覽：自己管理的班級列表。進頁面**自動選取**一個班（`utils/groups.js` 的 `pickDefaultGroup`：進行中的優先、多個選最近更新的，否則最近建立的），右側有班別標題列（`GroupWorkspace.jsx` 的 `GroupHeader`：班名、階段、公司、題庫、人數、施測日期）；窄螢幕自己點班別時自動捲到詳情
- 班級總覽與評語：整班雷達圖平均、落點分布、對個別學員最新一筆作答留言
- **作答進度追蹤**（`coach/ProgressPanel.jsx`，放在班級「總覽」分頁最上方）：
  課前／課後各自完成人數，未完成者名單（課前還有人沒交時先不列「課後未完成」，課後還沒開始，列出來是干擾），一鍵「複製提醒訊息」（含截止日、報到
  連結，可直接貼去 LINE／Email）；設定好 SMTP 後另有「寄送提醒信」直接寄出
  （見第 10.4 節）
- **班級學習成效**（`coach/GroupGainReport.jsx`，邏輯在
  `utils/analytics.js` 的 `computeGroupGain()`）：課前 vs 課後只計算「配對
  樣本」（同一人課前課後都做過才算），一般題庫顯示平均總分增益與各構面增益，
  PROFILE_MODE 題庫改顯示風格分布變化，不暗示分數有好壞
- **評語範本**（`coach/CommentEditor.jsx`）：儲存/套用個人範本（存在
  localStorage，不跨裝置同步），可一鍵插入學員最強／待強化構面名稱
- **比較梯次**（`coach/CohortCompare.jsx`）：選同一題庫的兩個班級，疊圖比較
  平均雷達圖與落點分布
- 匯出班級成績 CSV（`utils/csvExport.js`，純前端 Blob 產生，不依賴 Excel 解析套件）
- 成員與設定：目前成員（可移除）＋**搜尋加人**（至少 2 字、最多 10 筆，不列全站名單，見第 8 節隱私說明）、設定課前課後階段、QR Code 報到（產生/撤銷/投影）
- 360° 進度追蹤：誰已評完誰還沒
- AI 教練助理：協助撰寫評語

### 管理者（含教練後台全部功能）
- 管理後台總覽：全站 KPI
- 評量開關：`enabled` 開關題庫是否對學員可見
- 整體統計：跨題庫/跨班級分析
- **跨班級／跨梯次比較**（`admin/CohortTrendSection.jsx`，邏輯在
  `utils/analytics.js` 的 `computeCohortTrend()`）：「各評量統計」分頁下方，所選
  題庫的全部班級（不限教練）依開課日排序，一次只看課前或課後（混在一起會把
  「進來時的程度」跟「上完課的成果」攪在同一個平均），一般題庫顯示各梯平均
  達成率與「最新一梯比第一梯差幾個百分點」，PROFILE_MODE 題庫改列各梯風格
  分布、不算差距。跟教練端「比較梯次」的差別：那個一次選兩班、只限自己名下
  的班級；這個是全站所有梯次的長期趨勢
- **用戶與權限**（`admin/UsersTab.jsx`）：列出所有帳號、角色篩選／搜尋／排序、各角色說明；角色用下拉選單改（user／coach／admin，先確認並提醒「對方會被登出」）；停用／重新啟用帳號；守門規則見第 8 節。同一份 DOM 用 CSS 切換成桌機列表與手機卡片
- **班別與發佈**（`admin/GroupsTab.jsx`）：所有班別的施測時間軸與發佈，顯示負責教練，可轉移班別給其他有效的教練／管理者
- 批次匯入：CSV/Excel（`.xlsx`，`read-excel-file` 套件解析）匯入名單，
  獨立 lazy chunk（`BatchUploadSection.jsx`，解析邏輯抽在
  `batchFileParsing.js`），避免拖慢一般管理後台載入；不支援舊版二進位 `.xls`
- 密碼重設連結：管理者可代發重設連結
- **系統狀態**（`admin/SystemStatusTab.jsx`，`GET /api/admin/system-status`）：
  前端／後端版本、外部依賴、寄信設定、告警排程最後執行時間、「伺服器看到的你的
  IP」（驗證 `TRUST_PROXY` 用，見第 8 節）。前後端版本不一致時管理後台頂端會
  出現警示——通常是只部署了一半，或瀏覽器的 PWA 快取還是舊版
- **題庫內容**（`admin/ContentEditorTab.jsx`，Sprint 10）：改構面／子能力名稱、題目、評語、等級說明的
  - **事實來源（D5）**：發佈前會列出這份草稿和內建原文「有哪些地方不同」；可「匯出目前生效文字（Excel）」（`admin/contentExport.js`，內建原文＋已發佈的修改，標出已修改的列）。線上改文字後要把改動同步回題庫 Excel 與程式碼。發佈、還原、丟棄草稿都寫稽核（版本、備註、改了幾個欄位；不記文字內容）。
  **文字**，草稿 → 預覽 → 發佈、歷史可還原；不能改題數、反向題、分數門檻（見第 4.4 節）
- 風格型題庫（DISC／識己®）的「各評量統計」不顯示總分、達成率，改為最常見風格、
  各構面傾向強度與風格人數分佈（沿用第 4.2 節「風格沒有高低」的原則）
- AI 平台助理

### 學員與教練端近期功能備忘（Sprint 19–47、51，2026-11～12）

> 改這些功能時要知道的規則與檔案位置，原本寫在 `CLAUDE.md`。計畫與決策見 `docs/IMPROVEMENT_PLAN_2026-11.md`、`-11-B`、`-11-C`、`IMPROVEMENT_PLAN_2026-12.md`。

- **邀請制入班（Sprint 19）**：後台匯入 Email → 每位未註冊者一筆 `memberInvites`（`server/src/lib/memberInvites.js`；10 碼碼、14 天、單次、綁定 Email）。連結 `?invite=碼`；註冊／登入帶 `inviteCode`，或登入後 `POST /api/invites/redeem`。規格：`docs/onboarding-invitations-spec.md`。**不再依 Email 自動入班**（沒驗證信箱會被搶先註冊）；舊 `pendingMembers` 在啟動時轉成邀請。公開註冊與 QR 報到保留。教練端 `coach/MemberInvitesPanel.jsx`；寄信走 `lib/inviteMail.js`＋`sendMail`（SMTP 未設定回 503，前端停用按鈕）。
- **發展目標與專屬班級（Sprint 20）**：目標（`routes/goals.js`）預設只有本人看得到；單一目標可 `sharedWithCoach`，教練在 `GET /coach/groups/:id` 的 `sharedGoals` 看到（不含追蹤筆記，見 `sharedGoalForCoach`）。追蹤紀錄 `checkins`、延後 `snooze`、檢視日可改。前端 `components/GoalItem.jsx` 為共用元件；站內提醒 `utils/goalReminders.js`；起手行動 `data/goal-starters.js`（新增構面要補，有測試）。專屬班級：班級欄位 `exclusive`，`GET /assessments` 對一般學員只回本班評量；客戶專案流程見 `docs/CUSTOMER_PROJECT_PLAYBOOK.md`。
- **客戶版報告與報告後行動（Sprint 24–26）補充**：客戶版／教練版與管理者摘要見 5.0000a，資料整理在 `utils/groupSummary.js`；手機閱讀版（`MobileReportViews.jsx`）要同步；計畫與決策見 `docs/IMPROVEMENT_PLAN_2026-11.md`。結果頁 `FirstActionCard`、第 3／10／24 天回報提醒、回訪紀錄見 10.3a。**教練不得看到「誰沒設定目標」的名單**，班級行動概況（`lib/goalActivity.js`）只有人數。
- **課堂模式與他評匿名門檻（Sprint 30–36）**：教練「課堂模式」（`coach/ClassroomMode.jsx`、`utils/classroom.js`）只有班級彙總，少於 3 位完成不給數字；**不得加入姓名或個人分數**。他評匿名門檻 `planVisibility`：每類（含主管）≥3 位才單獨呈現；剩下的合計 1–2 位時把人數最少的已呈現類別併入；他評合計 < 3 位整份不顯示（`othersSuppressed`）。教練端 `coverage360.js`／`coachWorkbench.js` 的「他評不足」同步（合計 < 3 或同儕／部屬 1–2 位）。
- **日期輸入**：一律用 `utils/format.js` 的 `toDateInputValue`（當地日期）；不要用 `toISOString().slice(0, 10)`（台灣會少一天）。
- **走查與入口連結**：`npm run audit:mobile`（390 寬）、`npm run audit:desktop`（1280 寬），輸出 `mobile-audit-out/`、`desktop-audit-out/`（不進版控）；**要逐屏看截圖**，數字全綠不代表好用。新增入口（信件連結、導覽）要補 `e2e/entry-links.spec.js`。計畫：`docs/IMPROVEMENT_PLAN_2026-11-C.md`。
- **學員端（Sprint 37–39）**：報告一分鐘版 `utils/oneMinute.js`；四週微練習存在 `user.practice`（`routes/practice.js`，只有本人，第 2–4 週提醒信 `sendPracticeNudges`）；自助下載／刪除 `routes/me.js` + `lib/accountDeletion.js`——申請時把本人資料搬到 `user.deletionHold`（**新增任何「屬於某位使用者」的集合時，要同步加進 `requestDeletion`／`cancelDeletion`／`exportUserData`**），等待期間 `requireAuth` 只放行 `DELETION_ALLOWED` 的路徑，到期由 `purgeDueDeletions`（每小時）永久刪除，他評去識別化保留。
- **學員旅程（Sprint 41）**：課後複測提示要課前滿 21 天或班級結束前 7 天（`nextStep.js` `retestDueAt`），之前是 `keep-going`；全站焦點構面只用 `utils/focus.js` 的 `focusDimension`（不要自己排序）；微練習與目標的行動用文字相同連結（`routes/practice.js` `links`，單一事實來源是目標行動的 done）；首頁只有一張 `ThisWeekCard`，新增學員待辦要加進 `utils/thisWeek.js` 而不是再加一條 chip；走查 `npm run audit:journey`。
- **教練會談與會後反思（Sprint 40）**：集合 `coachingSessions`、`sessionReflections`（`lib/coaching.js`、`routes/coaching.js`、`coach/CoachingSessionsSection.jsx`、`components/ReflectionsPanel.jsx`）。反思全文只有該場會談的教練與管理者看得到；班級報告只放 `coachingSummaryForGroup` 的彙總（回饋 < 3 份不給平均）。期限預設 3 天、第 2 天提醒（`sendReflectionReminders`）。已列入刪除帳號的搬移與下載資料。會談可編輯（`PATCH /coach/sessions/:sid`）：主題、焦點、期限隨時可改；日期與參與者在有人繳反思前可改，之後 409 `SESSION_LOCKED`。教練筆記（`coachNotes`／`nextFocus`，同一次 `PATCH`，隨時可改）只有該班教練與管理員看得到，學員端、下載資料、班級報告都不含；企業面談紀錄（`companyMeetingNotes`，僅管理員，掛在企業作答底下）見 `docs/COMPANY_AI_MATURITY.md`；兩者的設計說明在 `docs/COACHING_SESSIONS.md`。
- **成長紀錄時間軸（Sprint 42）**：`utils/growthTimeline.js` 把本人的目標／微練習／會談／反思整理成事件，穿插進 `JourneyTimeline`（分析頁）。新增「屬於使用者的活動」想進時間軸要改這支；只放本人資料，不放教練回覆全文與分數。
- **複測前回顧（Sprint 43）**：`components/SinceLastCard.jsx` 在 `SurveyApp` 課後複測作答前顯示，資料來自 `summarizeSince`（與時間軸同一套事件）。
- **DISC 同事風格對照（2026-12-01）**：`server/src/lib/styleCompare.js`、`routes/styleCompare.js`；集合 `styleCompareLinks`（每人一條有效連結，14 天、可收回）、`styleComparePairs`（兩人一組）。連結 `?compare=碼`：`App.jsx` 先把碼記在 localStorage（`compare/pendingCompare.js`），登入後依有無 DISC 導到作答或分析頁，結果頁的 `compare/StyleComparePanel.jsx` 自動接受。試用帳號可用。只分享 DISC 主要／次要風格與四面向比例（`discStyleOf`），不回 Email 與帳號 id；任一方可取消。公開查詢 `GET /api/public/style-compare/:code` 只回邀請人姓名。已列入帳號刪除的搬移、下載資料與隱私權政策。合作建議文字在 `data/disc-compare.js`。
- **發展活動庫、360° 開放題、教練帶人指南（Sprint 45–47）**：計畫 `docs/IMPROVEMENT_PLAN_2026-12.md`。
  - 發展活動庫（Sprint 45）：`data/development-activities.js`（子能力 id → 做中學／向人學／自己學）；結果頁 `components/DevelopmentActivities.jsx` 用 `focusDimension` 找焦點構面、列最低的兩個子能力。**新增子能力要補活動**（有測試）。
  - 360° 開放題（Sprint 46）：獨立集合 `raterComments`（`server/src/lib/raterComments.js`），**不放進作答紀錄**；只從 `GET /submissions/ratee/:id/comments` 取得，伺服器套 `planVisibility`（與前端 `utils/report360.js` 同一套規則，`src/test/rater-open-comments.test.jsx` 檢查兩邊一致，改一邊要改另一邊）。他評作答頁 `components/RaterOpenComments.jsx`；嚴格隱私題庫不收。已列入帳號刪除（受評者的搬移、評分者的去識別化）與下載資料。
  - 追蹤 360°（Sprint 51）：`server/src/lib/pulse360.js`（規則與寄信）、`routes/pulse360.js`；集合 `pulseChecks`、`pulseResponses`（已列入刪除與下載資料）。30 天一次、學員挑評分者（預設上一輪的人）、匿名門檻同 `planVisibility` 且**全部回覆或截止後才給結果**；教練看彙總。題目由前端依題庫送題號（`utils/pulse.js`），伺服器不帶前端題庫。前端 `analysis/PulseSection.jsx`、`components/PulseResultCard.jsx`、`coach/CoachPulseSummary.jsx`；入口 `?pulse=id`。`PULSE_INTERVAL_DAYS` 環境變數只給 E2E 用。
  - 教練帶人指南（Sprint 47）：`coach/CoachingGuide.jsx`（在 `MemberDrawer`），文字在 `data/coaching-guide.js`（每個構面帶人重點＋3 個提問，**新增構面要補**，有測試）；盲點只用 `build360Report` 的 `blind`（他評不足時自然為空），不得顯示個別評分者。

### 共用介面規範（Sprint 8）

> 2026-12 更新：品牌色與狀態色已換成榕耀管顧設計系統 v1.0，**色值以下方「榕耀管顧設計系統 v1.0」一節為準**（本節「色票與對比」的榕光色值已過時）；本節的元件規範（頁首、表面、不斷字…）仍有效。

改 UI 前先看這一節，這些是「全站一致」靠的東西，零散改動很容易打破：

- **頁首**（`AppShell.jsx`）：Logo／功能分頁（單列，超出時水平捲動，不換行）／
  帳號選單。個人設定、使用說明、手冊下載、登出都在 `UserMenu` 裡（`role="menu"`，
  ↑↓ 移動、Esc 關閉並還焦點、點外面關閉），別再加回頁首——分頁一多就會折成兩行。
- **頁面標題**：`AppShell.jsx` 的 `PAGE_TITLES`（登入後）與 `App.jsx` 的
  `MARKETING_TITLES`（行銷頁／未登入）把 `document.title` 設成
  `頁面名稱｜榕光評測`；新增路由時兩邊要一起補。切頁時捲回頂端（網址帶
  `#錨點` 時除外），並有 `animate-page-in` 淡入。
- **色票與對比（WCAG AA 4.5:1）**：「榕光 Banyan Glow」視覺系統（`docs/design/UI_UX_REFRESH_PROPOSAL.md`）。
  在 `tailwind.config.js` 的 token 層處理，**沿用原本的 token 名稱、只重新對映色值**，既有元件不用改 class：
  `ink` ＝ 榕綠色階（`ink-700` ＝ 主色 `#1f5d4a`，`bg-ink-700` 是主要按鈕／選取狀態；`ink-50/100` 是次要文字灰）、
  `brass` ＝ 暖陽金色階（`brass-200` ＝ 暖陽 `#f2b544` 當填色，`brass-500/600` 當文字，已過 AA）、
  `paper` ＝ 暖紙（`paper-50` 卡片白、`paper-100` 頁面底 `#fbf7ef`）、`slate` ＝ 偏綠暖灰。
  **不要**再用 `opacity-*`、`text-white/70` 之類把文字調淡，axe 會算進對比。新增顏色要驗算對比再加進 token。
  語意：綠＝已具備／主要行動；金＝成長機會／重點；陶土（`red-600`）只用在真正的錯誤。
- **落點徽章**（`components/LevelBadge.jsx`、`utils/levelBadge.js`）：螢幕上有等級列表的題庫用「成長階段」四種樣式
  （探索／發展／精熟／卓越，SVG 葉片圖示），風格型題庫（DISC）維持題庫顏色；題庫設定的 emoji 只在 A4 列印報告保留，
  螢幕上一律經 `badgeText()` 去掉。
- **品牌色塊**（結果頁主視覺、首頁「下一步」卡）用**行內顏色**而不是 `bg-ink-700`：深色模式的全域規則會把
  `bg-ink-700` 反轉成淺色，品牌色塊兩種模式都要維持深綠。
- **題庫設定裡的顏色**（構面、落點的 hex 色）不保證對比，一律經
  `src/survey/utils/color.js`：
  - 當徽章底色配白字 → `style={{ backgroundColor: badgeBg(hex) }}`（自動加深到
    白字過 AA）
  - 當文字顏色 → `style={dimTextStyle(hex)}` 加 `className="dim-text"`（算出
    淺色／深色模式各一個過 AA 的色，透過 `--dim-light`／`--dim-dark` CSS 變數
    切換；不用 CSS `filter`，因為 axe 不把 filter 算進對比）
- **深色模式**：所有覆寫集中在 `src/styles/dark.css`（`main.jsx` 在 `index.css` 之後匯入），調色盤是 `.dark` 底下的一組
  CSS 變數（`--d-*`），規則是 `.dark .xxx`（優先權高於 Tailwind 工具類，**不使用 `!important`**）。改深色配色只動變數；
  新增顏色先加 tailwind token，再看深色版要不要補一條。狀態色（綠／琥珀／藍／紅）的提亮放 `src/styles/dark-status.css`。
  為什麼獨立成檔：Tailwind 處理 `index.css` 時會改寫「選擇器裡提到、同檔又被 `@apply` 的 utility class」，放同檔會壞。
  **品牌色塊**（結果頁主視覺、首頁下一步卡、`.surface-hero`、左側導覽、手機 KPI 主卡）用行內顏色，不吃反轉規則。
  改完要跑 axe 的深色掃描（可參考 `e2e/` 內各 spec 的 AxeBuilder 用法，加上 `document.documentElement.classList.add('dark')`）。
- **表面與導覽**：卡片／面板只有兩種——`.surface`（預設）與 `.surface-hero`（品牌色塊）；舊 `.card`／`.panel*` 是別名。
  導覽分三層：工作區（學習／教練／管理，`components/WorkspaceSwitch.jsx`）→ 選單 → 頁面內分頁。左側導覽是 `components/SideNav.jsx`（桌機完整側欄、平板窄欄；作答時不顯示），手機是 `components/BottomNav.jsx`（最多 5 項，其餘在「更多」）。架構定義在 `src/survey/navModel.js`，三種寬度讀同一份，名稱一致。
  e2e 用 `helpers.js` 的 `openAdminTab`、`openCoachPage` 換頁；工作區切換鈕的名稱是「教練後台」「管理後台」。
- **不斷字**：按鈕、`.chip`、表格欄位都 `whitespace-nowrap`；手機上要隱藏的按鈕
  文字用 `sr-only sm:not-sr-only`（**不要**用 `hidden sm:inline`，那會讓按鈕在
  手機上沒有無障礙名稱）。會水平捲動的表格容器要 `tabIndex={0}`＋`role="region"`＋
  `aria-label`，鍵盤使用者才捲得動。
- **首頁**：評量卡片主要按鈕依狀態是「查看分析」／「開始作答」，重新作答、360°
  是次要列；`OnboardingBanner` 用 `show` prop 控制，學員端只在還沒有任何作答時
  顯示，教練端只在還沒有任何學員時顯示。
- **未登入不再打出 401**：`AuthContext` 開機改呼叫 `GET /api/auth/session`，未登入
  回 `200 { user: null }`（`/auth/me` 仍維持 401 語意），瀏覽器主控台不會再有紅字。
- **動畫**：`animate-menu-in`／`animate-page-in` 都有 `prefers-reduced-motion`
  防護；Playwright 以 `contextOptions: { reducedMotion: 'reduce' }` 執行（寫在
  頂層 `use.reducedMotion` 不會生效），否則自動捲動的平滑動畫會讓 E2E 慢 3 倍以上。
- **報告 PDF 檔名**：報告列印／存 PDF 的檔名由 `utils/reportFilename.js` 統一產生（`[班級]_[評量簡稱]_[類型]_[對象]_[YYYYMMDD]`），報告元件用 `useReportFilename(filename)` 把 `document.title` 設成檔名（瀏覽器另存 PDF 以它為預設檔名）。**新增任何可列印的報告都要接這個 hook，不要直接 `window.print()`**；新評量要有 `ABBR`（有測試檢查）。

### 榕耀管顧設計系統 v1.0（UX-1～UX-7，2026-11～12）

> 品牌已換成榕耀管顧設計系統 v1.0。舊榕光的說明與樣張在 `docs/design/`（僅供對照）。UX 規劃（UX-1 至 UX-6）在設計畫布，順序與驗收見 CHANGELOG。

- **品牌 token（UX-2，2026-12）**：token 在 `tailwind.config.js`（沿用 `ink`／`brass`／`paper`／`slate` 名稱、只改色值：`ink-700`＝榕森綠 #153F36、`paper-100`＝頁面底 #F7F5EF、`brass-200`＝榕金 #D4A24C 填色用）；圓角只有 4／8／12／pill 四級，按鈕是藥丸形；`btn-sun` 是深底上的新芽綠按鈕。深色模式在 `src/styles/dark.css`（CSS 變數、無 `!important`）。卡片用 `.surface`／`.surface-hero`，落點徽章用 `LevelBadge`（螢幕去 emoji，A4 列印報告不動）。桌機 lg 以上是左側導覽 `SideNav`。
- **互動元件對比（UX-1）**：值取自榕耀管顧設計系統 v1.0。`index.css` 的 `--border-strong`（操作元件邊框）、`--border`（容器邊界）、`--focus`（焦點）三個 token，深色版在 `styles/dark.css`。**焦點樣式只由 `:focus-visible` 一條全域規則接管，元件不要再自訂 `focus:ring-*`／`focus:outline-none`**；新的可操作元件邊框用 `border-[color:var(--border-strong)]`，不要用 `border-slate-*`。視覺隱藏（sr-only）的單選／勾選，焦點會畫在包住它的 `<label>`。`src/test/ux-contrast.test.js` 會擋不達標的值。
- **狀態色（UX-3）**：`tailwind.config.js` 的 emerald／amber／red 對映榕耀 success／warning／danger。**紅色只給錯誤**，分數下降與待辦數字不用紅（用中性色加符號／新芽綠）；src/survey 內不要寫死冷色 slate 色碼（`src/test/ux-status-colors.test.js` 會擋），要用 token 或暖色值（#26332F 正文、#56635E 輔助、#D3DAD4 線）。
- **深色與標題字體（UX-7）**：深色色值是 `styles/dark.css` 開頭的 `--d-*` 變數（午夜藍／榕森綠），改色只動那一段；`.bg-ink-700` 在深色反轉成 `--d-block`（米白），亮綠 `--d-mint` 只給 `.btn-primary`。襯線標題（`font-serif`／`font-display`）只在官網、登入與政策頁、報告敘事，操作介面不用（`src/test/ux-serif.test.js` 擋）。
- **標誌（UX-6）**：`public/` 的 `logo-mark*.svg`、`favicon.svg`、`icons/*.png` 來自榕耀設計系統的「決策榕樹」；UI 只引用 `favicon.svg`（小圖示）與 `logo-mark-reverse.svg`（深底），要換標誌就換這幾個檔，不要在元件裡內嵌 SVG。PNG 圖示用 Playwright 把 `logo-mark-small.svg` 置中到米白底後截圖產生。
- **語氣與符號（UX-5）**：稱呼——**您**＝結果頁與報告敘事、A4／客戶版報告、給客戶的邀請信、教練與管理後台；**你**＝操作介面、通知信、目標／練習／反思、問卷等學員端。新增文字照這條選。**畫面與報告不用 emoji**（落點徽章 `badge` 不帶 emoji，顯示前仍經 `badgeText()` 處理舊快照）；`src/test/ux-tone.test.js` 會擋。

### 手機與安裝（PWA，手機 App 化 M1–M5）

方向：不上架商店、不重寫，走 PWA（瀏覽器「加到主畫面」）並把手機介面打磨好。計畫、問題清單與各 Sprint 紀錄在
[`MOBILE_APP_PLAN.md`](MOBILE_APP_PLAN.md)。改 UI 時遵守：

- **手機樣式只加在 `sm`（640px）以下，桌機版面與列印結果不能變。** 全域手機規則在 `src/index.css` 的
  `@media (max-width: 639px)`：按鈕、分頁、選單項、下拉、文字輸入欄位 ≥44px；獨立成行的文字連結加 `.tap`
  （段落裡的行內連結不要加，會破版）；個別元素要豁免用 `min-h-0 min-w-0`。
- **手機與桌機要用不同元件時，用 `hooks/useIsMobile.js` 只渲染其中一個**（不要兩份都放進 DOM，
  `getByText` 會撞名）。jsdom 沒有 matchMedia 時一律當桌機，既有單元測試不受影響。例：教練後台的班級切換
  彈出清單、四格 KPI、成員卡片、管理後台分頁下拉。
- **頁首高度**由 `AppShell` 量出來寫成 CSS 變數 `--app-header-h`；要「貼在頁首下方」的元素（作答進度列、
  結果頁章節跳轉列、斷線提示條）用 `top-[var(--app-header-h,…)]`，不要寫死數字或 `top-0`（會被頁首蓋住）。
- **報告預覽**（五種）：螢幕上、寬度 < 820px 時，工具列換成兩列、報告本體用 `zoom: var(--report-zoom)` 縮到螢幕寬
  （`--report-zoom` 由 `AppShell` 依視窗寬度寫入）；全是 screen 限定的 CSS，列印不受影響。iPhone 主畫面版
  `window.print()` 不一定可用，`useReportFilename` 會改顯示說明。手機上個人報告與班級報告預設是**閱讀版**（`MobileReportViews.jsx`：單欄、正常字級；工具列「看 A4 原版」切回縮放預覽；列印一律印 A4 原版，`.report-read` 不印）；其他三種報告仍是縮放預覽。
- **雷達圖**：`RadarChart` 的 `friendly` 屬性（中文標籤、較大字、較小留白）只給螢幕版用；列印報告不要開。
  表格／圖表的構面名稱用 `utils/dimensionLabel.js` 的 `dimLabel()`（英文副標改中文）。
- **手機字級**：加大在 `index.css`（639px 以下基準 17px）；雷達圖手機版只標百分比＋圖例。
- **斷線提示**：`OfflineBanner`（頁首下方）依 `navigator.onLine`；作答草稿本來就存在瀏覽器，提示文字說「連線後再送出」。
- **安裝引導**：`src/survey/pwa/`（`installPrompt.js` 平台判斷與 30 天不再提示、`InstallPrompt.jsx`）。
- **測試與量測**：`e2e/mobile-layout.spec.js`（390×844，會擋 CI）檢查整頁不水平溢出、底部導覽、按鈕尺寸、
  小幫手不蓋內容、進度列、結果頁高度、報告工具列與列印頁數、教練與管理後台的手機流程、斷線提示。
  `npm run audit:mobile` 走查 29 個畫面並量測（過小觸控目標、需左右滑的區塊、小字），輸出到 `mobile-audit-out/`，
  只是量測工具、不擋部署。
- **管理後台**在手機上只保證「看得到、切得到、不壞版」：13 個分頁（分「營運／名單／題庫與資料／帳號與安全」四組）改下拉；批次上傳、題庫內容、身分還原顯示
  「建議用電腦操作」提示；教練與管理用頁首的工作區切換，不占底部導覽。

---

## 7. 後端 API 一覽

所有路徑前綴 `/api`（`createApp()` 統一掛載，見 `server/src/app.js`）。

| Router | 路徑範例 | 說明 |
|---|---|---|
| `assessments.js` | `GET /assessments`、`GET /assessments/content`、`GET /assessments/:id/benchmark` | 題庫清單、**已發佈的題庫文字覆寫**（第 4.4 節）、跨使用者 benchmark 平均（有快取） |
| `auth.js` | `POST /auth/register`、`/login`、`/logout`、`GET /auth/me`、`GET /auth/session`（未登入回 200 `{user:null}`）、`PATCH /auth/profile`、`POST /auth/password`、`/reset-password` | 帳號生命週期，`register`/`login` 可帶 `joinCode` 自動入班 |
| `submissions.js` | `POST /submissions`、`GET /submissions/me`、`GET /submissions/ratee/:rateeId`、`POST/DELETE /submissions/:id/comment` | 提交作答、查詢自己或（360°）被評者的紀錄、教練留言 |
| `groups.js` | `POST /groups/join`、`GET /groups/mine`、`GET /groups/mine/members` | 學員視角的班級操作（已登入掃碼加入等） |
| `goals.js` | `GET/POST/PATCH/DELETE /goals` | 個人發展目標 CRUD，`POST` 可帶 `baselineAverage`／`reviewDate`（見第 10.2 節） |
| `readingList.js` | `GET/POST /reading-list`、`PATCH/DELETE /reading-list/:id` | 「我的學習」清單 CRUD（見第 10.2 節） |
| `chat.js` | `POST /chat` | AI 小幫手，串流代理到 OpenRouter（見第 10 節） |
| `learning-resources` (`learningResources.js`) | `GET /learning-resources`、`POST /learning-resources/track-click` | 延伸閱讀，代理到第二大腦 API；後者記錄文章點擊供管理後台彙總（見第 10 節） |
| `public.js` | `GET /public/join/:code` | **免登入**，QR 報到落地頁查班級資訊，獨立 rate limit |
| `admin.js`（掛 `/api/admin`，`requireAdmin`） | `GET/PATCH /assessments`、`GET /overview`、`PATCH /users/:id/role`、`PATCH /users/:id/disabled`、`PATCH /groups/:id/coach`、`POST /users/:id/reset-token`、`POST /batch-import`、`GET /learning-resources/stats`、`GET/PUT/DELETE /assessment-content/:id[/draft]`、`POST /assessment-content/:id/publish`、`/rollback` | 題庫文字草稿／發佈／還原（第 4.4 節） |
| `coach.js`（掛 `/api/coach`，`requireCoach`） | `GET /overview`、`GET /user-search?q=`（成員搜尋，取代已移除的全站名冊 `/directory`）、`GET/POST /groups`、`GET/PUT/DELETE /groups/:id`、`POST /groups/:id/publish`、`POST/DELETE /groups/:id/join-code`、`POST /groups/:id/roster`、`POST /groups/:id/remind` | admin 角色也滿足 `requireCoach`，故管理者能用教練後台全部功能 |

`admin`/`coach` 各自的 router 用 `router.use()` 統一掛驗證中介層，因此**必須**
掛在專屬前綴（`/api/admin`、`/api/coach`）下，否則會攔截其他掛在 `/api` 的
路由——這是 `app.js` 裡路由順序/前綴選擇的原因，改動時務必留意。

`GET /api/health` 不需認證，用於部署驗證與健康檢查；帶 `?deep=1` 時額外檢查
第二大腦 API 與 OpenRouter 的可達性/設定狀態（`lib/health.js` 的
`deepHealthCheck()`），供外部監控服務輪詢，一般部署驗證仍用不帶參數的版本。
後端自己也會定期跑這個檢查並在狀態變化時寄信告警（第 10.4 節）。兩種模式都會
回傳 `version: { commit, builtAt }`——`deploy.sh` 部署時寫入，本機開發為 `null`。

---

## 8. 認證、權限與流量控制

- **認證**：JWT 存在 httpOnly cookie（非 localStorage，防 XSS 竊取），
  `secureCookies` 在正式環境（`NODE_ENV=production`）開啟，要求 HTTPS 才會
  送出 cookie——這是「正式站沒開 HTTPS 就會一直被登出」的根因，見疑難排解。
- **權限中介層**（`lib/authContext.js`）：`requireAuth` / `requireAdmin` /
  `requireCoach` 三層，`requireCoach` 對 `admin` 角色也放行。
- **教練只能碰自己班上的學員**：成績可見範圍（`coach.js` 的 `visibleUserIds`）與
  寫評語（`submissions.js`，Sprint 7 補上——以前只檢查身分是教練，任何教練拿到
  作答 id 就能對別班學員留言，而且會觸發通知信寄給對方學員）都以「受評者在不在
  自己的班上」為準；管理者不受限。
- **權限矩陣與守門規則（Sprint 11）**：

  | 能力 | 一般用戶 | 教練 | 管理者 |
  |---|---|---|---|
  | 作答、看自己的報告與目標 | ✓ | ✓ | ✓ |
  | 建立／管理**自己名下**的班別、看班上成績、寫評語、寄催交信 | — | ✓ | ✓（所有班別） |
  | 搜尋已註冊用戶以加入班級（`GET /coach/user-search`） | — | ✓ | ✓ |
  | 開關題庫、改題庫文字、改角色、停用帳號、轉移班別、系統狀態 | — | — | ✓ |

  守門規則都在**伺服器端**（`routes/admin.js`），前端只是把按鈕藏起來：不能改自己的角色或停用自己；
  最後一位有效（未停用）的管理者不能被降級或停用；已停用的帳號不能升為管理者；轉移班別的目標必須是
  有效的教練或管理者。角色變更與停用都會 `revokeUserTokens`，被改的人立即登出。全部寫稽核日誌
  （`change_role`／`disable_user`／`enable_user`／`transfer_group`）。
- **停用帳號**（`user.disabled`）：`currentUser()` 直接回 null，所以既有 session 立即失效；登入回
  `403 ACCOUNT_DISABLED`（密碼對才告知，不讓人探測哪些 Email 有註冊）；重設密碼連結失效；通知信
  （複測提醒、評語通知、催交信）略過；教練成員搜尋與新加入班級都排除。**作答、班級成員資格都保留**，
  重新啟用即恢復。
- **教練看不到全站用戶名單（Sprint 11 隱私修正）**：以前 `GET /coach/directory` 回傳全站所有非管理者的
  姓名與 Email 給任何教練。現在移除，班級成員的名字由 `GET /coach/groups/:id` 的 `members` 帶（只有這個班
  的人）；要加人只能 `GET /coach/user-search?q=`——至少 2 個字、最多 10 筆、只回姓名與 Email、不含管理者與
  已停用帳號。`memberIds` 在伺服器端只收「存在、非管理者」的帳號（原本就在班上的已停用者保留）。
  **仍然沒變**：教練可以把已註冊的人直接加進自己的班（不需學員同意），加進去後看得到該學員在這個班的作答；
  這是產品決定維持的，要改成「需學員同意」是另一項功能。
- **隱私權政策與註冊同意（Sprint 12）**：
  - 兩份公開文件 `/privacy`、`/terms`（`marketing/LegalPage.jsx`，任何人不需登入就能開）。**內容、版本與草稿狀態都在
    `src/survey/legal/policy.js`**：`POLICY_META.operatorName`／`contactEmail` 要填好、`status` 改成 `'published'`，
    頁面頂端的「草稿」標記與待填欄位才會消失；草稿期間頁面顯示草稿標記，不會有編造的公司資訊。**目前已公開（2026-10-17，經營者與聯絡信箱已填、`status: 'published'`）**。
  - 政策文字是**依程式實際行為整理的草稿，不是法律意見**，公開前要由經營者（或法務）確認。每一條都對照過程式
    （蒐集欄位、誰看得到、送給第三方什麼、cookie／localStorage、備份保留）；**改了程式行為就要回來改文字**——
    例如新增分析工具、換 AI 服務、加刪除／匯出功能、改備份保留份數。
  - **註冊必須同意**：`POST /auth/register` 要帶 `acceptPolicy: true`，否則 400 `CONSENT_REQUIRED`（伺服器端強制，
    不能只靠前端勾選框）；成功後 `user.consent = { version, acceptedAt }`。登入頁的勾選框連到兩份文件（另開分頁）。
  - **版本與重新同意**：`POLICY_VERSION` 在前後端各有一份（`server/src/lib/policy.js` 與 `src/survey/legal/policy.js`），
    **必須一致**——`src/test/legal-policy.test.jsx` 會讀伺服器那個檔案比對，不一致 CI 會失敗。政策有實質修改
    （蒐集的資料、用途、第三方、保存期限）時，兩邊一起調高版本，所有人下次登入就會再被詢問；只改錯字不用調。
  - **既有用戶閘門**：沒有同意紀錄（或版本落後）的用戶登入後，`App.jsx` 會先顯示 `legal/ConsentGate.jsx`，同意
    （`POST /auth/consent`，寫稽核日誌 `accept_policy`）才能進系統，不同意可登出。**若政策被改回草稿（`isPolicyDraft`）
    這個閘門不會出現**，避免要求所有現有學員同意一份寫著「待填」的文件；新註冊不受影響。**改成 published 後，
    第一次登入的每個既有用戶都會看到一次**。
  - **資料外洩修正（同 Sprint）**：`GET /groups/mine`（學員端）以前整包回傳班級物件，同班學員讀得到教練登記的
    「待加入名單」（尚未註冊者的姓名與 Email）、報到代碼與催交信時間；現在只回學員需要的欄位。
- **推廣期試用帳號與 Email 驗證（2026-11-24）**：推廣連結 `/start`（`App.jsx` 的 `TRIAL_START_PATH`）直接開註冊畫面。沒帶邀請碼／報到碼的註冊 → `user.trial = true`（`server/src/lib/trial.js`）：只看得到與作答 `TRIAL_ASSESSMENT_IDS`（AI 職能、DISC），他評、發展目標、微練習、邀請他評由伺服器回 403 `TRIAL_LOCKED`；前端用 `trial/TrialLock.jsx` 顯示「看得到但不能用」（`useIsTrial()`，元件外層包一層）。加入任何班級後由 `refreshTrial`（在 `currentUser` 裡）永久清掉旗標；管理員 `PATCH /admin/users/:id/trial`。**新增「學員功能」時要決定試用帳號能不能用，並在伺服器端擋。**
  Email 驗證（`lib/emailVerification.js`）：註冊時寄信、`?verify=token`（72 小時）、`POST /auth/verify-email`（不需登入）、`POST /auth/verify-email/send`（重寄，1 分鐘冷卻）。驗證完成時自動兌換寄到這個 Email 的 `memberInvites`（等同用了邀請連結）。不擋使用；提醒只給試用帳號（`trial/VerifyEmailBanner.jsx`）。
- **Google 登入與會員資料（Sprint 52）**：說明、規則與設定全在 `docs/GOOGLE_LOGIN.md`。
- **隱私升級：保存期限與帳號安全（Sprint 50）**：個資盤點、保存期限、兩步驟驗證與程式實作備忘在 `docs/PRIVACY_COMPLIANCE.md`（第 10 節）；改了蒐集欄位、保存期限、第三方或安全措施，要同步改該文件與 `policy.js` 並升 `POLICY_VERSION`。
- **密碼**：bcryptjs 雜湊，絕不明文儲存或記錄。
- **Rate limiting**（`express-rate-limit`）：
  - 註冊/登入：預設每 5 分鐘 10 次；帶有效 `joinCode` 時放寬到 100 次。
    `AUTH_RATE_LIMIT` 環境變數可改預設額度，**只給 E2E 用**（幾支測試共用同一個
    後端與來源 IP），正式環境不要設
    （整班同時掃碼註冊不會互相卡到），仍有上限且綁定「持有教練發出的代碼」。
  - AI 聊天：每分鐘 20 次／IP。
  - 公開查詢（`/public/join/:code`）：獨立 rate limit，避免被拿來掃碼枚舉。
- **`trust proxy` 與真實 IP**：正式站是 Traefik → Nginx → Express 兩層反向
  代理、都走 loopback。Express 預設不信任代理標頭，`req.ip` 會固定拿到
  Nginx 自己的位址，導致所有使用者的請求在 rate limiter 眼中「共用同一份
  額度」。必須用 `TRUST_PROXY` 環境變數明確設定信任層數（本站是 `2`），
  **且部署後務必從外部網路實際驗證** `req.ip` 讀到的是使用者真實 IP——
  設太高會讓偽造的 `X-Forwarded-For` 被當真、形同繞過限流；設太低則限流
  依然全站共用。這不能單憑猜測層數就上線，一定要實測。

---

## 9. 班級與 QR Code 報到機制

（這裡給設計意圖，並列出完整的端點與前端清單。）

- 每筆作答提交都記錄提交當下所屬的 `groupId`，班級報告優先以 `groupId`
  精準歸屬；只有 `groupId` 為 `null` 的舊資料才退回「用當下成員名單反查」的
  相容邏輯。**目的**：同一學員可重複參加多梯課程互不污染成績，移出班級的
  成員也不會被抹掉當時的作答紀錄。
- 重複提交檢查以「班級 + 階段（課前/課後）」為鍵：同班同階段擋 409（防止
  誤觸重複送出），同班「課前 → 課後」放行（本來就該再測一次），不同梯次
  放行，不屬於任何班級時不擋（供「重新作答」與個人歷程趨勢功能使用）。
- QR Code 報到：班級的 `joinCode` 是單一代碼，重新產生會讓舊代碼立即失效
  （不可逆），撤銷則是設為 `null`（可逆，之後可再重新產生）。免登入的
  `GET /api/public/join/:code` 只回班級/評量顯示資訊，不含成員或成績。
  已登入使用者掃到另一班的 QR 會直接加入（`POST /api/groups/join`），
  不需要重新註冊/登入。
- **端點與前端（完整清單）**：班別欄位 `joinCode`／`joinCodeCreatedAt`（單一代碼，重新產生會讓舊代碼立即失效；撤銷＝設為 `null`，可逆）。
  - `POST /api/coach/groups/:id/join-code`　產生／重新產生（限本班教練或 admin）。若班級尚未設定 `startDate` 會自動設為現在，避免學員掃碼後看到「尚未開放作答」。
  - `DELETE /api/coach/groups/:id/join-code`　撤銷。
  - `GET /api/public/join/:code`　**免登入**查詢班級／評量顯示資訊（不含成員或成績），代碼無效回 404，有獨立 rate limit。
  - `POST /api/groups/join`（需登入）　已登入使用者掃到另一個班級的 QR 時直接加入，不必重新註冊/登入。
  - `POST /api/auth/register`、`POST /api/auth/login` 可帶 `joinCode`，成功後自動加入對應班級，回應內含 `joinedGroup` 供前端導向該評量的作答頁。
  - 前端：`App.jsx` 讀取 `?join=CODE` 導向對應流程；`LoginPage.jsx` 顯示班級橫幅並把 `joinCode` 併入註冊/登入請求；教練端 `GroupTab.jsx` → `QrCodeCard.jsx` 提供產生／重新產生／撤銷、複製連結、全螢幕投影（`qrcode` 套件以 `await import()` 動態載入，避免灌進教練後台共用 chunk）。
- 帶有效 `joinCode` 的註冊/登入請求，rate limit 會放寬（預設每 5 分鐘 10 次 → 100 次），讓整班同時掃碼註冊不會被擋；額度仍有界，且綁定「持有教練發出的代碼」。
- 班級報告（`GET /api/coach/groups/:id`）優先以 `groupId` 歸屬；同班同階段重複提交擋 409、舊資料相容邏輯，見上面兩條。

---

## 10. 第三方整合

### 10.1 AI 小幫手（OpenRouter）

`server/src/routes/chat.js`：`POST /api/chat` 代理到 OpenRouter
`chat/completions`（`stream: true`），依 `req.user.role` 組不同的
system prompt（管理者/教練/學員各自的上下文），若帶著當次評測結果
（`context.result`）會把構面分數摘要進 prompt。**未設定 `OPENROUTER_API_KEY`
時回 503**（`CONFIG_ERROR`），不會讓整個功能噴 500——這是「外部依賴不能拖垮
主功能」的設計原則，第二大腦整合也遵循同一原則（見下）。

### 10.2 延伸閱讀（第二大腦知識庫整合）

這是評測平台「學習閉環」的關鍵一環：學員看完報告，不是就此結束，而是能
直接點進顧問公司自己的知識庫（`brain.rong-rise.com`，內部代號「第二大腦」）
讀跟自己弱項/風格相關的深度文章。

**資料流**：
```
ResultPanel（挑出主要學習構面，PROFILE_MODE 用主/次要風格，
             一般題庫用分數最低的最多 3 個構面）
   │
   ▼
GET /api/learning-resources?assessmentId=xxx&dimensionId=a&dimensionId=b
   │  （前端：src/survey/api/client.js → api.learningResources()）
   ▼
server/src/routes/learningResources.js
   │  1. 每個 dimensionId 查 learningResourceTopics.js 的 DIMENSION_TOPICS
   │     對照表，取得搜尋關鍵字（如「溝通」）
   │  2. 關鍵字丟給第二大腦 GET /api/articles?q=關鍵字
   │     （注意：這個 API 是全站關鍵字搜尋，跨全部 357+ 篇文章比對
   │      標題/tags/摘要，不是預先依分類縮小範圍——分類過濾是我們
   │      自己在 normalizeArticle() 用 ALLOWED_CATEGORIES 白名單做的）
   │  3. In-memory Map 快取，1 小時 TTL（cache key = 關鍵字），
   │     跟 assessments.js 的 benchmark 快取用同一套慣例
   │  4. AbortController + 5 秒逾時：第二大腦掛掉或很慢，絕不能拖垮
   │     評測報告主頁面的載入
   ▼
LearningResources.jsx：每個構面一個小節，最多幾篇文章
（標題／摘要 excerpt／外部連結圖示），全部失敗則整個元件回傳 null
（報告其他部分正常顯示，不會因為這個附加功能掛掉而整頁壞掉）
```

**放置位置與說明文字**：整個延伸閱讀區塊放在報告**最下面**——雷達圖、
強弱項、敘事報告等主要內容都看完後，最後給一個「接下來可以怎麼學」的
收尾，而不是夾在中間打斷報告本身（`ResultPanel.jsx` 裡明確有這段設計
理由的註解）。區塊上方有說明文字解釋這是什麼、怎麼用。

**`url` 欄位是關鍵**：`normalizeArticle()` 直接使用第二大腦 API 回傳的
`raw.url`，**不會**自己用 `slug` 組 URL。歷史上踩過兩次坑：第二大腦網站
對中文標題的文章會把 `slug` 雜湊成完全不相關的隨機代碼（如
`a-sr7kgx`），前端自己組 URL 一律連不到正確頁面。唯一可靠的作法是要求
API 直接回傳可點擊的 `url`，往後**絕對不要**重新引入「用 slug 自己拼
URL」的邏輯，那是脆弱且已被證明會壞的做法。

**分類白名單**（`ALLOWED_CATEGORIES`，在 `learningResources.js`）：目前
只允許「技術深讀」「管理心理學」「人才策略」「人資與組織發展」四類文章
出現在延伸閱讀，避免推薦到跟職能發展無關的內容（如公司新聞、活動預告）。
新增允許分類要改這裡。

**構面 → 關鍵字對照表**（`server/src/lib/learningResourceTopics.js`）：
`${assessmentId}:${dimensionId}` 為 key，新增題庫或構面時記得補上對應
關鍵字，否則該構面查不到文章（`getTopicKeyword()` 回傳 `undefined` 時
直接跳過該構面的查詢，不會報錯，但學員也看不到任何延伸閱讀）。

**跨網域說明**：這是**伺服器對伺服器**的呼叫（Express 後端直接 fetch
第二大腦 API），完全不經過瀏覽器，因此不受 CORS 限制，第二大腦那邊不需要
為了這個整合另外開白名單。

**環境變數**：`BRAIN_API_BASE_URL`（預設 `https://brain.rong-rise.com`），
測試環境可覆寫指向 mock server。

**點擊追蹤**：每篇文章的標題連結 `onClick` 會 fire-and-forget 呼叫
`POST /api/learning-resources/track-click`（不等待回應、不擋文章開啟），寫進
`learningResourceClicks` collection。管理後台「延伸閱讀使用情形」
（`admin/LearningResourceStatsPanel.jsx` → `GET /api/admin/learning-resources/stats`）
依 `assessmentId + dimensionId` 彙總這張表的點擊數，加上 `readingList` 的
筆數當「加入清單數」——刻意只回傳彙總數字，不回傳是誰點的/存的，個人的
學習清單本身（第 10.3 節）設計上只有本人看得到。

### 10.3a 報告後的行動與回訪（Sprint 25–26）

- **選一件事**：`components/FirstActionCard.jsx`（`ResultPanel` 非唯讀、非 PROFILE_MODE 時顯示）。最弱構面的 `startersFor()` 起手行動 → `POST /goals`（可選分享給教練，之後 `PATCH sharedWithCoach`）；已有進行中目標時一鍵 `POST /goals/:id/checkins`（rating 5／3／1）。
- **回報提醒**：`lib/notifications.js` 的 `sendGoalNudges`，第 3、10、24 天；只寄最新到期節點、區間內有追蹤紀錄或已達成或已過檢視日不寄；`goal.nudgesSent` 記錄；沿用 `notifyAssessment` 偏好；`server.js` 與複測提醒同一個排程。
- **班級行動概況**：`lib/goalActivity.js` 的 `goalSummaryForGroup`（只有人數、少於 3 位 `hidden`），`GET /coach/groups/:id` 回 `goalSummary`；`POST /coach/groups/:id/remind-goals` 對全體未設定目標者寄信（教練看不到名單、1 小時冷卻、需 SMTP、`auditLog send_goal_reminders`）。前端 `coach/GoalActivityPanel.jsx`。
- **回訪紀錄**：`requireAuth` 呼叫 `recordActivity`，`user.activeDays` 只記日期（YYYY-MM-DD，最多 120 天），**不會**出現在 `publicUser`；`GET /admin/retention` 回各班 7／30 天回訪比例（視窗走完且符合人數 ≥ 3 才顯示）。隱私權政策已列「回訪紀錄」（`POLICY_VERSION` `2026-11-14.1`）；改這項的蒐集方式要同步改政策。

### 10.3 學習閉環：目標 × 延伸閱讀 × 複測

把「看到推薦文章」接到「真的去學、排進目標、之後回來複測看有沒有變化」，串成
一條路徑（對應 docs/archive/sprints-1-5.md Sprint 3）：

- **加入學習清單**：`LearningResources.jsx` 每篇文章旁的「加入清單」呼叫
  `POST /api/reading-list`（`routes/readingList.js`）。同一篇文章重複加入是
  **冪等**的（用 `userId + url` 找既有記錄，不會產生重複項目），比對是否已加入
  只在前端做樂觀更新，不會先查一次再決定要不要送出。
- **加入目標**：`AddToGoalButton.jsx`（`LearningResources.jsx` 內嵌）可以把一
  篇文章變成既有目標的行動項目（`PATCH /goals/:id` 附加一條 `actions`），或
  直接建立一個新目標（`POST /goals`，`text` 預設「深化「{構面}」」，
  `actions[0].text` 是「閱讀：《標題》 網址」）。**刻意不跟 GoalPanel 共用
  goals 狀態**——兩者可能同時出現在同一頁，也可能只有其中一個出現（SurveyApp
  剛送出評測、還沒有 GoalPanel 的畫面），各自獨立抓自己的資料比硬湊一份共享
  state 更不容易互相牽制；已知的取捨是若兩者同時在畫面上，透過 `AddToGoalButton`
  加的行動要等重新整理才會反映在 `GoalPanel` 上。
- **baselineAverage（設定時的基準分）**：建立目標時，若指定了構面，會把
  `dimensions` prop 裡那個構面**當下**的 `average` 存進 `goal.baselineAverage`
  （`GoalPanel.jsx`／`AddToGoalButton.jsx` 建立時算好傳給後端，後端只負責存，
  不回頭查歷史作答）。之後 `GoalPanel` 的 `BaselineDelta` 子元件拿使用者
  **目前正在看的這次**報告的同一個構面 `average` 跟 `baselineAverage` 相比，
  顯示「設定目標時 X 分 → 最新 Y 分」。
- **reviewDate（建議複測日）**：建立目標時可調整（`<input type="date">`，
  預設今天 + 28 天）；沒帶的話後端（`routes/goals.js`）預設一樣是 4 週後。
  到期（且目標尚未達成）時，`utils/nextStep.js` 的 `computeNextStep()` 會在
  「下一步」卡片插入 `retest-reminder`，優先序排在「360° 待評分」之後、
  「看報告」之前（見第 6 節學員功能列表）。
- **「我的學習」頁**（`learning/MyLearningPage.jsx`，路由 `/learning`）：
  彙整進行中目標（含 reviewDate 提示）與整份學習清單（可標記已讀／移除），
  是目標與清單的**總覽 + 管理**入口；建立/編輯動作仍在各評量報告頁進行。

---

### 10.4 寄信：健康檢查告警與催交提醒信

`server/src/lib/mailer.js` 用 `nodemailer` 接任何提供 SMTP relay 的服務
（Gmail、SendGrid、Mailgun…），**不綁定廠商**，全部靠 `SMTP_*` 環境變數（見
第 11.3 節）。沒設定時 `sendMail()` 回 `{ ok:false, code:'CONFIG_ERROR' }`
而不是丟例外——寄信壞掉或沒設定，絕不能連帶讓評測本身壞掉，跟 `chat.js` 對
`OPENROUTER_API_KEY` 的處理方式一致。

**健康檢查告警**（`lib/health.js` 的 `checkAndAlert()`，由 `server.js` 排程呼叫）：
- 每 `HEALTH_CHECK_INTERVAL_MINUTES` 分鐘（預設 5，設 0 關閉）跑一次深度健康
  檢查，跟 `systemStatus` 裡的上次結果比對。第二大腦從「連得到」變「連不到」
  或 OpenRouter 金鑰被移除時寄「⚠️ 異常」信給 `ADMIN_EMAIL`，恢復時寄「✅ 已恢復」。
- **只在狀態變化時寄**：異常持續一小時不會寄 12 封一樣的信（那會很快被當成
  雜訊忽略）。第一次跑（全新安裝）只記錄基準、不寄。
- 上次狀態存在資料庫而不是記憶體：服務重啟後讀回來接著比，不會誤判成變化。
- 排程放在 `server.js` 而不是 `createApp()`：後者也給測試用，放進去會在每個
  測試檔留下計時器。
- ⚠️ 這個告警是**這支服務自己**在跑——如果整個後端掛掉，就沒有人會寄信。
  要涵蓋「整台服務掛掉」，仍建議另外用外部監控（UptimeRobot 等）定期打
  `GET /api/health`，見第 13 節。

**催交提醒信**（`POST /api/coach/groups/:id/remind`，前端是 `ProgressPanel` 的
「寄送提醒信」）：
- 對象判定跟「複製提醒訊息」一致：只看自評；還有人沒做課前就只催課前（含
  「待加入」名單——已登錄 Email、尚未註冊的人，信裡的連結帶報到代碼），
  全員課前完成後才改催課後。一人一封（個人化稱呼，也不會把全班信箱曝光在
  收件人欄）。
- 只能在施測期間寄（`getGroupPhase() === 'in_progress'`，否則 409）；同一班
  1 小時內只能寄一次（`lastReminderSentAt`，否則 429 並附剩餘秒數）；全部寄送
  失敗（通常是 SMTP 設定錯）時**不進冷卻**，修好設定可以馬上重試。
- 信裡的作答連結用 `APP_URL` 組出來（預設正式站網址）。

**學員通知信**（`lib/notifications.js`，Sprint 7）：
- **複測提醒**：`server.js` 每 `NOTIFY_INTERVAL_MINUTES` 分鐘（預設 60）找出
  「預計檢視日已過、未達成、還沒寄過」的目標寄信，寄出後記 `reviewReminderSentAt`，
  每個目標只寄一次。學員設定目標後已經重新做過同一套評量的就不寄（他已經複測了）。
  判斷條件跟首頁「下一步」卡片的複測提醒一致。
- **教練評語通知**：教練存評語（`POST /submissions/:id/comment`）後、回應送出之後
  才非同步寄信，教練不必等 SMTP。**信裡刻意不放評語內容**（評語可能含敏感的
  績效觀察，Email 可能被轉寄），只說「有新評語」附連結。同一份作答 1 小時內反覆
  修改只寄一次（`commentNotifiedAt`）；只通知「自評」作答的作答者。
- 兩者分別受 `preferences.notifyAssessment`、`notifyComment` 控制（個人設定的
  「評測提醒」「教練評語通知」，沒設定過＝開啟）。教練手動寄的課程催交信屬課程
  行政通知，**不受這兩個開關影響**，設定頁有寫明。
- 未設定 SMTP 時整個略過、不留紀錄；之後設定好了，已到期的複測提醒會照常補寄。

**自動提醒中樞與 LINE（Sprint 49，2026-12）**：
- `server/src/lib/reminders.js`：所有自動提醒的共同出口。**新增任何自動提醒都要用 `createSender(kind)`（`senderFactory`）寄，不要直接 `sendMail`**，才會吃到「每人每 7 天 1 則」與 LINE／Email 通道選擇；在 `server.js` 的 `steps` 陣列裡排位置（順序＝優先順序）。交易型通知（教練新評語、會後反思、教練手動催交）刻意不走這裡。
- 新提醒在 `lib/autoReminders.js`（班級作答期限、選目標、360° 評分者）與 `lib/courseFollowUp.js`（`sendFollowUpNudges`）。班級開關 `group.autoRemind`（新班級預設 true、舊班級 undefined＝關閉）；教練只拿 `groupReminderSummary` 的次數。**360° 提醒只能寄給評分者本人，不可寄給受評者**（會洩漏誰完成了）。
- `reminderLog` 與 `lineLinkCodes` 是屬於使用者的集合：已加進帳號刪除（purge）與下載資料；`user.line = { userId, linkedAt }` 同理。
- LINE（`lib/line.js`、`routes/line.js`）預設停用，env 兩個值齊全才啟用；webhook 用 `req.rawBody` 驗簽（`app.js` 的 `express.json verify` 只對 `/api/line/webhook` 保留）。政策已在 `2026-12-05.1` 加入 LINE；啟用步驟見 `docs/LINE_SETUP.md`。

## 11. 部署架構與維運

完整逐步指令見 [`DEPLOYMENT.md`](../DEPLOYMENT.md)，這裡整理「為什麼」與
「平常維運要注意什麼」。

### 11.1 正式站拓樸

```
Traefik（host 網路，80/443，Cloudflare DNS challenge 自動簽 TLS）
   └─> Nginx（127.0.0.1:8090，不對外、不處理 TLS）
         ├─ /        靜態前端  /var/www/ai-assessment
         └─ /api     反向代理  →  後端 127.0.0.1:3101
```
這個「多一層 Nginx」的設計是因為 VPS 上已經有 Traefik 佔用 80/443（給其他
服務用），Traefik 的 file provider 又是單一設定檔（需要「併入」而非新增
檔案，見 `DEPLOYMENT.md` 附錄 A-3）。埠號 `3101`/`8090` 是因為 `3001`/`8080`
在這台機器上已被其他服務佔用——**如果之後要換一台新機器部署，這兩個埠可以
用回預設的 `3001`/`8080`**，`3101`/`8090` 不是有特殊意義的固定值。

### 11.2 關鍵路徑

| 用途 | 路徑 |
|---|---|
| 前端原始碼（git clone，checkout 功能分支） | `/opt/ai-assessment/app` |
| 後端程式（由 `deploy.sh` rsync 同步） | `/opt/ai-assessment/server` |
| 前端靜態檔（build 產物） | `/var/www/ai-assessment` |
| 資料檔（SQLite） | `/var/lib/ai-assessment/db.json.sqlite3`，擁有者 `www-data` |
| systemd 服務 | `ai-assessment-api` |

部署設定檔（repo 內 `deploy/`）：
- `deploy/deploy.sh` — 一鍵重新部署腳本
- `deploy/ai-assessment-api.service` — systemd unit
- `deploy/nginx/ai-assessment-behind-traefik.conf` — 本站使用（Traefik 後方）
- `deploy/nginx/ai-assessment.conf` — 獨立 Nginx + certbot 方案（非本站）
- `deploy/traefik/ai-assessment.yml` — Traefik 路由（需併入既有 dynamic.yml）

### 11.3 環境變數（`server/.env`）

由 `server/.env.example` 複製。必填：`JWT_SECRET`、`PORT`、`DB_PATH`、
`ADMIN_EMAIL`、`ADMIN_PASSWORD`、`NODE_ENV=production`。選填但正式站
**必設**：`TRUST_PROXY=2`（見第 8 節）。AI 功能需要
`OPENROUTER_API_KEY`（未設定則該功能優雅降級為 503，不影響其他功能）。
第二大腦整合可選填 `BRAIN_API_BASE_URL`（預設已指向正式網址）。
寄信（第 10.4 節）需要 `SMTP_HOST`／`SMTP_USER`／`SMTP_PASS`（缺一即停用寄信
功能，其他不受影響），選填 `SMTP_PORT`（預設 587；465 走 implicit TLS）、
`SMTP_FROM`（寄件者顯示，預設同 `SMTP_USER`）；`APP_URL` 也用於提醒信裡的
作答連結。`HEALTH_CHECK_INTERVAL_MINUTES` 調整告警排程間隔（預設 5，0 關閉）；
`NOTIFY_INTERVAL_MINUTES` 調整複測提醒的檢查間隔（預設 60，0 關閉）。

> ⚠️ 安全守則：絕不在程式碼、提交訊息、文件或對話中索取或重現密碼、
> JWT 密鑰、SSH 金鑰等任何憑證。`.env` 已列入 `.gitignore`，只在 VPS 上
> 以實際值存在，僅存在於伺服器本機檔案系統。

### 11.4 更新版本（在 VPS 上執行）

```bash
cd /opt/ai-assessment/app
git fetch origin claude/ai-assessment-survey-4vhjun
git checkout claude/ai-assessment-survey-4vhjun
git pull origin claude/ai-assessment-survey-4vhjun
bash deploy/deploy.sh
```
`deploy.sh` 會：記下目前 commit → 重建前端（把版本寫進打包）→ 同步 `dist/` 到
`/var/www/ai-assessment` → 同步後端 → 前後端各寫一份 `build-info.json` →
`npm ci --omit=dev` → 重啟 `ai-assessment-api` 並 reload Nginx → **自動執行
`deploy/verify.sh`**。`.env` 與資料檔**會保留**（不會被覆蓋或清空）。

`deploy/verify.sh`（也可以隨時單獨跑）逐項印出 PASS／WARN／FAIL：服務是否在跑、
健康檢查、**前後端版本是否等於目前 commit**、對外網址 200、第二大腦／OpenRouter、
SMTP 與 `TRUST_PROXY` 有沒有設、備份 cron 是否存在、26 小時內有沒有備份。
FAIL（服務沒正常運作）會讓結束代碼為 1；WARN（該補的設定）不會。手動確認：
```bash
curl -s localhost:3101/api/health     # 應回 {"ok":true,"version":{"commit":"<目前 commit>",...}}
bash deploy/verify.sh
```
最後從**外部網路**開「管理後台 → 系統狀態」，確認「伺服器看到的你的 IP」是你
真實的對外 IP（這是驗證 `TRUST_PROXY` 唯一可靠的方式，VPS 本機測不出來）。

> 這個部署腳本**必須在 VPS 本機執行**（內含 `sudo systemctl`、`rsync` 等
> 本機操作）。雲端開發容器（例如這個 Claude Code 工作環境）無法直接 SSH
> 部署到 VPS，只能準備好 commit 並推送，實際部署動作要在 VPS 上跑。

手動部署流程的 GitHub Actions 工作流程是 `.github/workflows/deploy-vps.yml`（說明見 `docs/AUTO_DEPLOY.md`，需自行設定 Secrets）。

### 11.5 備份與還原

SQLite 是 WAL 模式，服務執行中直接 `cp` 主檔案可能漏掉尚未 checkpoint 的
內容，要用 `sqlite3` 線上備份指令才能拿到服務不停機情況下的一致快照。
`deploy/backup.sh` 把這個流程包成腳本：`.backup` + `PRAGMA integrity_check`
驗證備份檔完整、再依 `KEEP`（預設 14）份保留天數自動清掉更舊的備份：
```bash
bash deploy/backup.sh   # 可用 DB_FILE / BACKUP_DIR / KEEP 環境變數覆寫預設路徑與保留數
```
建議排程 cron 每日執行。還原步驟（需要短暫停機）見 `DEPLOYMENT.md`
「備份與還原」章節。

---

## 12. 測試與 CI

```bash
# 前端（專案根目錄）
npm test          # Vitest，CI 必須全綠
npm run lint       # ESLint，提交前應為 0 problems
npm run build      # 產出 dist/
npm run test:e2e   # Playwright，見下方「E2E」

# 後端（server/）
cd server && npm test   # node --test
```

**後端測試慣例**：用 `t.mock.method(globalThis, 'fetch', ...)` mock 對外
HTTP 呼叫（第二大腦整合、`chat.js`/OpenRouter 整合的測試都是這樣做的，見
`server/test/api.test.js`），不打真實網路。`chat.js` 的測試涵蓋未登入 401、
`OPENROUTER_API_KEY` 未設定時 503（並斷言 `fetch` 完全沒被呼叫）、訊息格式
錯誤 400、串流回應原樣轉發、OpenRouter 各種錯誤狀態碼對應到的錯誤代碼、
以及速率限制邊界。

**E2E（`e2e/`，Playwright + `@axe-core/playwright`）**：`playwright.config.js`
會自動起後端（記憶體 DB）與前端 dev server，跑 4 條黃金路徑並在關鍵頁面做
無障礙掃描（斷言 `violations.filter(v => v.impact === 'critical')` 為空）：
- `learner-golden-path.spec.js`：學員註冊 → 完成一次評測 → 看報告
- `coach-qr-join.spec.js`：教練建班 → 產生 QR 報到連結 → 學員用連結直接加入
- `admin-assessment-toggle.spec.js`：管理者停用某套題庫後學員看不到，重新
  啟用後恢復
- `coach-overview-with-data.spec.js`：用 API 種好一個有作答資料的班級，教練打開
  總覽，斷言作答進度、KPI、成員比較表都在、未設定 SMTP 時寄信按鈕優雅降級。
  Sprint 5 拆元件時漏搬「作答進度」面板，前三條都沒走到有資料的班級總覽才沒
  抓到——這條就是為此而加，已驗證拿掉面板時會失敗

這套測試會啟動真實 Chromium，能抓到 jsdom（Vitest 環境）測不出來的問題
（實際渲染、真實使用者互動時序）。跑的時候三支測試共用同一個後端／
記憶體 DB／rate limiter，因此 `playwright.config.js` 設 `workers: 1`
（依序執行，不用平行搶同一份狀態），並以 `contextOptions.reducedMotion`
關閉平滑捲動動畫；切換帳號用 `e2e/helpers.js` 的 `logout(page)`（登出在帳號
選單裡），並設 `AUTH_RATE_LIMIT=1000`（否則幾支
測試加起來會把正式額度 10 次用光）；每支測試若動到共用資料（例如停用
題庫），結尾都要自己復原，避免污染後面的測試。CI 環境沒有預裝的
Chromium 路徑時可用 `PLAYWRIGHT_CHROMIUM_PATH` 環境變數指定執行檔位置。

**前端測試的非同步等待**：`src/test/setup.js` 把 Testing Library 的
`asyncUtilTimeout` 設為 3 秒——管理後台等頁面是 `lazy()` 載入，冷啟動的 CI 機器上
第一次 import 常超過預設 1 秒，`findBy*` 會偶發失敗。

**快取是模組層級（module-level）的**，同一個 process 內的測試會共用同一份
快取 Map——寫多個測試涉及同一個快取 key（如同一個搜尋關鍵字）時，要留意
第二個測試可能拿到第一個測試留下的快取結果而非自己 mock 的回應。已知
曾因此踩過一次坑（見 `server/test/api.test.js` 學習資源測試裡刻意選用
不重複 dimension ID 的寫法）。

**CI**（`.github/workflows/deploy.yml`）：push 到功能分支時跑
`npm ci → lint → test`（前端）+ `npm ci → test`（後端）→ **E2E**（安裝
Chromium 後跑 `npm run test:e2e`，失敗時上傳 trace 當 artifact）→ `npm run build`
→ 部署到 **GitHub Pages**（`base: /TEST/`）。E2E 任何一條失敗就不會部署預覽站。
（Sprint 5 當時宣稱「E2E 可在 CI 執行」但其實沒接上，Sprint 7 才補齊。）

> ⚠️ **這個 GitHub Pages 部署只是預覽站，跟正式的 VPS 站
> （`assess.rong-rise.com`）完全獨立**——GitHub Pages 是純靜態託管，沒有
> 後端，评测提交、登入等需要 API 的功能在預覽站上不會正常運作（那裡連
> `dist/index.html` 複製成 `404.html` 純粹是為了讓 SPA 前端路由在重新整理
> 子路徑時不要 404，跟正式站的 Nginx `try_files` 設定是兩回事）。CI 綠燈
> 只代表 lint/test/build 通過，**不等於正式站已更新**——正式站更新永遠要
> 手動在 VPS 上跑第 11.4 節的部署步驟。

---

## 13. 已知限制與技術債

- **SQLite 單檔儲存，適合課程規模、低併發**。若使用規模明顯成長（更高
  併發、多機部署需求），需要評估改接 PostgreSQL 等真正的資料庫伺服器——
  目前 `db.js` 的抽象（`db.data.*` + `db.persist()`）刻意留了置換空間，
  但實際遷移仍是一項未做的工作。
- **第二大腦整合是單點外部依賴**：已用 5 秒逾時 + try/catch + 空狀態
  處理將風險降到「壞了看不到延伸閱讀，但不影響評測本身」，且後端會定期檢查、
  狀態變化時寄告警信（第 10.4 節）。**剩下的缺口**：這個告警是服務自己在跑，
  整個後端掛掉時不會有人通知——需要另外設一個外部監控（UptimeRobot 等）
  定期打 `GET /api/health`，這是 VPS 端的設定，程式碼這邊沒辦法代勞。告警
  管道目前也只有 Email（Slack/Discord webhook 列在待決 backlog）。
- **寄出的信可能進垃圾信匣**：沒有為寄件網域設定 SPF/DKIM 時，Gmail 等大型
  信箱有一定機率把告警信、催交信判成垃圾信。正式使用前建議用有設定 SPF/DKIM
  的自有網域寄信，並實際寄一封測試信確認收得到。
- **`TRUST_PROXY` 仍要人工從外部驗證一次**：`verify.sh` 會提醒有沒有設定，
  「管理後台 → 系統狀態」會顯示伺服器看到的 IP 並在看起來是內網位址時警示，
  但「設的層數對不對」只有從外部網路打開那一頁才看得出來，無法完全自動化。
  反向代理架構改變時要重看一次。

---

## 14. 常見維運情境 SOP

### 新增一套評量題庫

1. 在 `src/survey/data/assessments/` 新增一個檔案，依第 4.1 節的形狀寫好
   `DIMENSIONS`/`LEVELS`（或 `PROFILES` + `PROFILE_MODE: true`，並想清楚
   要不要寫自己的 `getProfileKey`，見 4.2）。
2. 在 `src/survey/data/assessments/index.js` 註冊這個新題庫（讓
   `getAssessment(id)` 找得到）。
3. 在 `server/src/db.js` 的 `KNOWN_ASSESSMENTS` 陣列加一筆
   `{id, name, description, enabled}`——**不需要寫遷移腳本**，開機時的
   backfill 邏輯會自動幫既有資料庫（含正式站）補上這筆（見第 3 節）。
4. 在 `src/survey/marketing/assessmentSummary.js` 補上行銷頁摘要資料。
5. （建議）在 `server/src/lib/learningResourceTopics.js` 幫每個構面補上
   第二大腦搜尋關鍵字，否則延伸閱讀區塊該題庫會查不到任何文章。
6. 跑 `npm test`（前後端）、`npm run lint`、`npm run build` 全綠再提交。

### 修改既有題庫的構面、題目或評語

> 先講結論：**文字**可以由管理者在後台改（見第 4.4 節）；**會影響計分的東西**（題數、反向題、分數門檻、
> 等級區間、風格內容）仍然只能改程式碼。教練只能對自己的班級挑「重點構面」與寫構面備註
> （`focusDimensionIds`／`dimensionNotes`），不能改題庫本身。管理者後台「題庫內容」只接受白名單文字欄位。

**先弄清楚存什麼**：學員送出時，**前端**用 `buildResult()` 算好 `result`（總分、各構面
分數與等級、落點），後端只驗形狀、不重算，連同 `answers` 一起存。所以：

| 你改的東西 | 對**已作答**資料的影響 | 風險 |
|---|---|---|
| 題目文字（不改意思的潤飾） | 舊紀錄的分數不變；題目文字只影響之後的作答畫面。**建議直接用後台「題庫內容」改，不必改程式碼** | 低 |
| `COMMENTARY` 評語、`LEVELS` 的說明文字、構面／子能力名稱 | 舊紀錄的分數與等級（`result.level.id`）不變；顯示用字會用**目前**文字更新（見第 4.4 節 `refreshResultsInPlace`），所以舊報告也會看到新字。**建議用後台「題庫內容」改**（有草稿、預覽、發佈歷史與還原） | 低 |
| 題目數量、新增／刪除題目、改 `reversed`、改題目所屬 `subId`／構面 | 舊紀錄不會重算，新舊總分**不可直接比較**；歷次趨勢、課前課後增益、跨梯次比較都會混入不同口徑 | **高** |
| `LEVELS` 的分數門檻、構面 `rating` 門檻 | 舊紀錄存的等級是當時的，新作答用新門檻；同分數可能落在不同級別 | **高** |
| 構面 `id`、`subId`、題目 `id` | 目標（`goals`）、延伸閱讀統計、備註都用 id 關聯；改了就對不上 | **高**：避免改 id，要改請新增 |

**建議作法**：
1. 純文字潤飾直接改；會影響計分口徑的改動，**視為新版本題庫**——複製出一個新題庫（新 `ID`），
   舊題庫在後台停用，已有班級繼續用舊的，新班級用新的。這樣歷史資料不會混口徑。
2. 一定要原地改計分口徑時，先備份（`bash deploy/backup.sh`），並在更新日誌寫明「幾月起口徑變更，
   此日期前後的分數不可直接比較」。
3. 改動範圍通常包含：題庫檔、`server/src/lib/learningResourceTopics.js`（構面關鍵字）、
   `src/survey/marketing/assessmentSummary.js`（行銷頁摘要，構面／題數有變時）、
   `docs/leadership-9d-spec.md`（L9D 規格書）與使用手冊相關描述。
4. 跑 `npm test`（前後端）、`npm run lint`、`npm run build`、`npm run test:e2e`；
   用 L9D 改動時特別留意 `narrative.test.js` 與 `scoring` 相關測試是否仍符合新規格。
5. 部署後依 `DEPLOYMENT.md` 的「上線檢查清單」驗收，並自己完整作答一次看報告。

**如果希望教練／管理者能在後台直接改構面或題目**：這是新功能，不是設定。需要把題庫從程式碼搬進
資料庫（含版本管理）、做編輯介面與權限，並決定舊作答怎麼對應新版本，請另立 Sprint 評估。

### 更新使用手冊與截圖

使用手冊（`docs/user-manual.md`）的畫面截圖不是手動截的，介面改版後照這個流程重做：

1. 先關掉本機正在跑的 dev server（截圖腳本會沿用已在跑的伺服器、動到真實資料）。
2. `npm run manual:screenshots`：用 `scripts/manual-screenshots.spec.js` 與
   `playwright.screenshots.config.js`，在記憶體資料庫裡種虛構的班級與學員，把學員／教練／管理者
   的關鍵畫面存到 `docs/images/*.jpg`。環境的 Chromium 路徑對不上時設 `PLAYWRIGHT_CHROMIUM_PATH`。
3. **逐張看過**：截圖腳本只保證流程跑得通，不保證畫面對——例如文字被切到、截到轉場一半。
4. `npm run generate-manual`：把 Markdown 與圖片產生成 `public/user-manual.pdf`（網站「手冊下載」用的檔案），
   再 `cp public/user-manual.pdf docs/user-manual.pdf` 同步 `docs/` 那份。缺圖時腳本會直接報錯。
5. 新增要放進手冊的畫面：在截圖腳本加一張、在手冊對應章節加 `![說明](images/檔名.jpg)`。
   「系統狀態」那張用模擬的正常回應（沙盒沒有對外網路，真實狀態會顯示異常）。

### 開關某套題庫是否對學員可見

管理後台「評量開關」，或直接呼叫 `PATCH /api/admin/assessments/:id`
改 `enabled`。不需要重啟服務。

### 排查「登入後一直被登出」

先確認 HTTPS 是否真的生效、`NODE_ENV=production` 是否有設——secure cookie
要求 HTTPS 才會被瀏覽器送出，見第 8 節。

### 排查「整班掃 QR 註冊時出現『請求過於頻繁』」

檢查 `.env` 的 `TRUST_PROXY` 是否已正確設定（見第 8 節）。未設定時所有
使用者的請求都會被 rate limiter 當成同一個 IP，導致整班一起觸發限流。

### 排查「502 Bad Gateway」與「整站 502、Nginx 沒在執行」

- 後端日誌：`sudo journalctl -u ai-assessment-api -f`；Nginx 錯誤：`sudo tail -f /var/log/nginx/error.log`。
- `502 Bad Gateway`：後端未啟動或埠不符 → 檢查服務與 `.env` 的 `PORT`。
- **整站 502、`verify.sh` 說 Nginx 沒在執行**（2026-12-05 事故）：`sudo journalctl -u nginx -n 30`。若是 `bind() to 0.0.0.0:80 failed (98: Address already in use)`，代表有某個 Nginx 站台設定在聽 80／443，和 Traefik 搶埠（本機同時有其他專案，例如 stock-watch 的舊 `listen 80`）。處理：用 `grep -rnE "^\s*listen" /etc/nginx/sites-available/` 找出來（注意 `grep -r` 不跟 symlink，要查 `sites-available` 或用 `-R`），移除該站台在 `sites-enabled` 的捷徑（原檔保留）、`nginx -t` 通過才啟動。**本機所有站台只能聽 127.0.0.1 的高埠，80／443 只給 Traefik**；也不要啟動別專案宣告發布 80／443 的容器（如 calendar-caddy）。教訓：Nginx「reload 成功」不代表設定生效，改完要看 `systemctl is-active nginx`，並建議加外部監控。
- 備份：`bash deploy/backup.sh`（線上備份 + 完整性驗證 + 自動清舊檔，可排 cron）；**不要**直接 `cp` 資料庫檔案——WAL 模式下服務執行中直接複製主檔案可能漏掉尚未 checkpoint 的內容，細節見第 11.5 節與 `DEPLOYMENT.md`「備份與還原」。

### 排查延伸閱讀「顯示純文字、點了沒反應」

回去檢查第二大腦 API 回傳的文章物件是不是漏了 `url` 欄位——
`normalizeArticle()`（`server/src/routes/learningResources.js`）要求
`raw.url` 才會保留這篇文章，缺了會被直接濾掉（正常運作，但學員會覺得
「這個構面怎麼都沒有推薦文章」）。**不要**改成自己組 URL，見第 10.2 節。

### VPS 部署

見第 11.4 節，或 `CLAUDE.md`/`DEPLOYMENT.md` 的對應段落——三份文件內容
一致，可以看手邊剛好開著的那份。

### 資料庫備份/還原

見第 11.5 節。

### 設定寄信服務（SMTP）

1. 在 VPS 的 `server/.env` 填 `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、
   `SMTP_PASS`（選填 `SMTP_FROM`），格式與 Gmail 範例見 `server/.env.example`。
   Gmail 要用「應用程式密碼」，不是登入密碼。
2. `sudo systemctl restart ai-assessment-api`。啟動 log（`journalctl -u
   ai-assessment-api`）若還看得到「未設定 SMTP」的警告，代表三個必填項還沒
   填齊。
3. 驗證：教練後台找一個施測期間內、有人還沒作答的班級，按「寄送提醒信」，
   確認收件人真的收到（也檢查垃圾信匣）。
4. VPS 防火牆或雲端供應商若擋了對外 SMTP 埠（25/465/587），寄信會一直失敗
   ——`journalctl` 會看到 `[mailer] sendMail failed` 與錯誤訊息。

### 收到「⚠️ 異常」告警信

- 第二大腦：先 `curl -I https://brain.rong-rise.com` 看是不是對方服務掛了；
  期間學員報告頁的延伸閱讀會顯示空狀態，評測本身不受影響。恢復後會自動收到
  「✅ 已恢復」信，不需要手動解除。
- OpenRouter：檢查 `server/.env` 的 `OPENROUTER_API_KEY` 是否被移除或改壞，
  修好後重啟服務。
