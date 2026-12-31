# CLAUDE.md

AI 協作速查表：只放「每次改程式都要知道的事」，細節在 `docs/`（見文末對照表）。
完整架構與維運：`docs/PLATFORM_MANUAL.md`；接手開發：`docs/DEVELOPER_REFERENCE.md`；正式環境規格、路徑、埠與備份：`docs/INFRASTRUCTURE.md`。

## 專案概述

榕光評測（榕耀管理顧問，https://assess.rong-rise.com）：企業培訓用的線上評測平台，含填答與報告、教練後台、班級分析、360° 多評分者。題庫是設定檔，共用同一套計分引擎。L9D 與 70 題已下架。

## 技術棧

React 19 + Vite 8 + Tailwind 3｜Node **≥22**（Node 20 載入 `better-sqlite3` 會 segfault）+ Express 4｜SQLite（`${DB_PATH}.sqlite3`）｜JWT httpOnly cookie + bcryptjs｜Vitest、`node --test`、Playwright

## 常用指令

```bash
# 前端（根目錄）
npm run dev | test | build | lint      # 提交前 test、build、lint（0 problems）都要過
npm run test:e2e                        # 先關掉本機 dev server
npm run audit:mobile | audit:desktop | audit:journey   # 走查，要逐屏看截圖
npm run manual:screenshots | generate-manual           # 使用手冊截圖／PDF
# 後端（server/）
npm ci | npm run dev | npm start | npm test
```

## 目錄結構

```
src/survey/   admin/ auth/ coach/ components/ dashboard/ profile/ legal/ marketing/
              data/assessments/（題庫設定） utils/（scoring、report360、narrative…）
src/styles/   dark.css、dark-status.css      src/test/  前端測試
server/src/   server.js app.js db.js  routes/  lib/      server/test/  後端測試
deploy/  部署腳本與設定   e2e/  Playwright   scripts/  產生題庫設定等   docs/  文件
```

## Git 慣例

- 開發分支 `claude/ai-assessment-survey-4vhjun`；`git push -u origin <branch>`，推送後若無 PR 建 draft PR。
- 提交前 `npm test`、`npm run build`、`npm run lint`、`cd server && npm test`。

## 部署速查（細節：PLATFORM_MANUAL 第 11 節、`DEPLOYMENT.md`）

**更新版本到 VPS**（只能在 VPS 本機執行；雲端容器不能 SSH）：
```bash
cd /opt/ai-assessment/app && git pull origin claude/ai-assessment-survey-4vhjun && bash deploy/deploy.sh
bash deploy/verify.sh;  curl -s localhost:3101/api/health
```
- 路徑：程式 `/opt/ai-assessment/app`｜後端 `/opt/ai-assessment/server`｜靜態檔 `/var/www/ai-assessment`｜資料 `/var/lib/ai-assessment/db.json.sqlite3`
- 服務 `ai-assessment-api`；後端埠 3101、Nginx 8090（80／443 只給 Traefik）；`TRUST_PROXY=2` 部署後要從外網實測 `req.ip`
- 日誌 `sudo journalctl -u ai-assessment-api -f`；備份 `bash deploy/backup.sh`（不要直接 `cp` 資料庫）；502 排查見 PLATFORM_MANUAL 第 14 節
- **不要直接在主機改程式或提交**（主機與 GitHub 分岔後 `git pull` 會停住、部署不會執行；2026-12-21 GA4 案例）；一律改 GitHub 再部署
- 絕不在程式、提交、文件或對話索取或重現密碼、JWT 密鑰、SSH 金鑰；`.env` 只在 VPS，不進版控

## 不可破壞的規則

- **360°／班級／課堂模式**：少於 3 人不顯示分數（`MIN_GROUP_SHOWN`）；他評匿名門檻用 `planVisibility`，畫面用 `r.shownTypes`，不用 `r.counts[t] > 0`。`src/survey/utils/report360.js`、`utils/classroom.js`、`coverage360.js`；伺服器同規則（`rater-open-comments.test.jsx` 檢查兩邊一致）
- **企業 AI 成熟度**：旗標、燈號、追問、預備單只走 `/api/admin/company-maturity/*`（`requireAdmin`）；受測者與教練端點不得回傳。`server/src/routes/companyMaturity.js`、`lib/companyMaturity.js`
- **新增「屬於使用者」的集合**：同步 `requestDeletion`／`cancelDeletion`／`exportUserData`（`server/src/lib/accountDeletion.js`）與定期清理 `sweepStaleRecords`（`lib/retention.js`）
- **蒐集新資料要升隱私權政策版本**：`POLICY_VERSION` 前後端各一份（`server/src/lib/policy.js`、`src/survey/legal/policy.js`）必須一致，並同步 `docs/PRIVACY_COMPLIANCE.md`
- **已下架題庫（L9D、70 題）** 不得回到公開頁面、說明頁、手冊；題目、評語、規格書已移出 repo，不得加回（只留 `data/assessments/retired.js`；`scripts/check-retired-content.mjs` 在建置與 CI 檢查），測試用假題庫 `src/test/fixtures/sample-banks.js`；下架一律用 `RETIRED_ASSESSMENT_IDS`（`server/src/lib/retired.js`），不要另寫一套
- **題庫下架＝班級自動封存**（`server/src/lib/groupArchive.js`，`syncRetiredAssessments` 觸發）：封存班唯讀，後端一律回 409 `GROUP_ARCHIVED`、停止寄信，資料保留 1 年後整筆刪除（`lib/retention.js`）；題庫下架的班沒有解除封存，教練「結案並封存」的班管理員可以解除。**新增任何以 `groupId` 為對象的端點、報告資料、匯出或寄信，都要擋封存班**（coach.js 的 `/groups/:id/*` 已由 `router.param` 統一擋；其他路由與排程要自己判斷 `isArchived`／`isGroupArchived`）。細節見 `docs/RETIRE_L9D.md`
- **可列印報告** 一律用 `useReportFilename`（`utils/reportFilename.js`），不直接 `window.print()`；新評量要有 `ABBR`
- **介面**：焦點樣式只用全域 `:focus-visible`（`src/index.css`），元件不自訂 `focus:ring-*`／`focus:outline-none`；畫面與報告不用 emoji（`ux-tone.test.js`）；紅色只給錯誤（`ux-status-colors.test.js`）
- **專用入口 `/company-check`**（陌生用戶直接做企業 AI 成熟度評測）：這個入口建立的帳號有 `user.entry`，是試用帳號、**只開放企業評測**（`lib/trial.js` 的 `trialAssessmentIds`）；公司與職稱延到送出前補（`profileDeferred`）。Email 登入連結只給「一般學員、信箱已驗證、沒開兩步驟驗證」的既有帳號，不要放寬；細節見 `docs/COMPANY_AI_MATURITY.md`
- **稱呼**：「您」＝結果頁與報告敘事、A4／客戶版報告、客戶邀請信、教練與管理後台；「你」＝操作介面、通知信、目標／練習／反思、問卷等學員端
- **日期輸入** 用 `utils/format.js` 的 `toDateInputValue`，不用 `toISOString().slice(0, 10)`（台灣會少一天）
- **題庫文字可後台覆寫**：不要在模組載入時快取題庫文字（`src/survey/data/assessments/overrides.js`）；改題庫結構先升 `ITEM_VERSION`，再 `node scripts/print-fingerprints.mjs` 更新指紋；**後台線上改過文字之後，要用「題庫內容 → 匯出目前生效文字（Excel）」對照（標「已修改」的列），並把改動同步回題庫 Excel 與程式碼**，不要讓三邊分岔（事實來源是題庫 Excel 與程式碼，線上覆寫只是暫時的文字層；`admin/contentExport.js`）
- **稽核**：新增敏感操作要呼叫 `auditLog(req, action, extra)`（`server/src/lib/helpers.js`）
- **AI 營運員**（`/api/operator/*`，`docs/AI_OPERATOR_API.md`）：只認 `aiop_` Bearer 金鑰、不讀 cookie；既有端點遇到 `aiop_` 一律 401。新增營運員端點必須用 `def()` 宣告等級（A 直接做、B 走核准、C 不開放），沒宣告預設 403（`ai-operator-access.test.js` 會列舉檢查）；回應只給彙總、過 `MIN_GROUP`。**金鑰與任何秘密絕不進 repo、日誌、文件或測試快照**（CI 有 `npm run scan:secrets`）
- **generated 檔勿手改**：`src/survey/data/assessments/compass-items.generated.js`（`scripts/build-compass-config.mjs`）、`server/src/lib/companyMaturitySeed.js`（`scripts/build-company-maturity-seed.py`）；題庫文字以 `docs/企業AI成熟度評測題庫_v1.xlsx` 為準，要改先回報
- **題庫版本**：任何總分平均、相減、百分位先過 `utils/comparable.js`／`server/src/lib/comparable.js`（滿分或 `ITEM_VERSION` 不同不混算）
- **新增資料庫集合** 要加進 `server/src/db.js` 的 `COLLECTIONS`，否則重啟就消失（`collections-persist.test.js` 會檢查）
- **學習發展方式**：結果頁的延伸閱讀、微練習、目標、教材一律讀 `useLearning()`（`src/survey/learning/learningContext.js`），不要自己判斷班級
- **主管角色**（`/api/team/*`，`docs/MANAGER_ROLE.md`）：主管不是 `users.role`；看不看得到學員一律用 `lib/managers.js` 的 `activeRelation`，不成立回 404；回應用白名單欄位。主管視同客戶（少於 3 人不顯示、看不到評分者）；評測摘要要學員逐份同意；發展計畫草稿只有本人看得到，提醒與通知不放計畫內容（`lib/plans.js`、`lib/planReminders.js`）；羅盤他評平均只從 `lib/othersSnapshot.js` 讀（同意當下固定、不可相減反推），不要即時計算
- **客戶窗口**（`/api/client-pm/*`，`docs/CLIENT_PM_ROLE.md`）：不是 `users.role`；看不看得到班級一律用 `lib/clientPms.js` 的 `visibleGroup`（不成立回 404），回應只能是 `publicPerson` 的欄位，不回帳號 id、完成時間、分數；開放前要先寄告知信並滿 3 天；開放給窗口的班，催主要評量的手動信要過 `remindedRecently`（7 天，窗口與教練合併）；「誰還沒完成」只用 `lib/completion.js`。**名單管理與彙總報告**（`CLIENT_PM_MANAGE_ENABLED`，第 8、9 節）：要教練逐班授權；新增一律寄邀請、不透露有沒有帳號；報告只讀發布當下的固定版本（`lib/clientReport.js`），不要即時計算，也不要放寬相減與小人數防護
- **全站常模**一律用 `lib/benchmark.js` 的 `publishedLatest`（每 5 位新作答者才更新），不要即時反映單一作答
- **敬業度調查**（`/api/engagement/*`，`docs/ENGAGEMENT_SURVEY.md`）：匿名，門檻 5 人（`MIN_ENGAGEMENT`）；名單、連結、答案之間不得出現共同欄位或時間；一場只分單位或只分層級（`groupBy`），兩種並存會被相減反推；教練的名單要管理員核准；結果只從 `buildReport` 出去；開放題原文只給管理員與負責的教練（主管不行）、不送 AI；改題目升 `BANK_VERSION`
- **匿名組織調查有多種**（`surveyType`，`docs/ORG_SURVEY.md`）：沿用 `/api/engagement/*`，種類只在 `lib/surveyTypes.js`；沒有 `surveyType` 就是敬業度。**職場健檢 `wpv`**（`docs/WPV_SURVEY.md`）：經歷題（X1–X7）只存全公司累計、回覆 10 人以上才顯示、只給 5% 一級的區間；求助資訊固定顯示，不看作答內容觸發
- **團隊心理安全感盤點 `psysafe`**（`docs/PSYSAFE_SURVEY.md`）：固定分團隊，不足 5 人的團隊不併隊、只計入全公司；團隊負責人的身分與可見範圍只在 `lib/psysafeLeaders.js`（自己團隊、截止後、看得到時的構面平均；其他人一律 404，不回人數、逐題、文字題）；客戶版只用團隊代號、不放主管落差
- **情境判讀答案不進 repo**（`wpv-leader`）：答案與理由只存資料庫、由管理員輸入，`scenarioConfirmed` 預設 false；不要在程式、測試、文件、提交或對話寫出或推測答案（`npm run check:scenario`）
- **客戶端 5 人門檻**：`wpv-leader` 給客戶的彙總（客戶版報告、課堂投影、營運員）用 `clientMinOf`（`utils/clientThreshold.js` 與 `server/src/lib/clientThreshold.js` 同步），不要直接用 `MIN_GROUP`
- **個人 AI 應用力自評**（`ai-individual`，`docs/AI_INDIVIDUAL.md`）：F4 的個人作答任何端點都不回傳，只給 5 人以上的整體比例、不分部門；客戶端彙總用 `clientMinOf`（5 人，`utils/clientThreshold.js` 與 `server/src/lib/clientThreshold.js` 同步）；規則集中在 `server/src/lib/aiIndividual.js`。公司與員工對照只走 `/api/admin/company-maturity/*`，不帶企業版的旗標、燈號、追問、預備單
- **自動提醒** 一律用 `createSender(kind)`（`server/src/lib/reminders.js`），不直接 `sendMail`；360° 提醒只寄評分者本人
- **新增學員功能**要決定試用帳號能不能用，並在伺服器端擋（403 `TRIAL_LOCKED`）
- **`publicUser` 是白名單**，不放 `totp`／`line`／會員資料；給本人的回應用 `selfUser`
- **教練與管理員可見範圍（2026-12-21 決策）**：非羅盤題庫，教練（本班）與管理員看得到評分者姓名與個別分數；**領導力羅盤例外**，教練一律匿名、只有管理員可填理由還原。學員本人與客戶版少於 3 人不顯示（`MIN_GROUP`）：學員讀自己的 360°，伺服器端就不回人數不足的個別他評（`lib/rateePrivacy.js`），每位匿名評分者只拿不可還原的代號；個人報告在班級完成不足 3 人時不印百分位與班級平均（`benchmarkIfEnough`）；教練版班級報告封面與頁尾標「教練內部版，請勿轉交客戶」。
- **教練端不得看到**：「誰沒設定目標」名單、別班或別份評量的結果。教練讀作答一律用 `server/src/lib/coachScope.js`（本班名義送出的、或無班級歸屬但同本班主要評量的；2026-12-24 決策），不要只用成員名單放行。**附加問卷（一班多份問卷）** 用 `surveyGroupId` 歸屬、不寫 `groupId`；任何「`groupId` 為空就用評量 id 反查」的地方都要排除有 `surveyGroupId` 的作答（`lib/extraAssessments.js`、`docs/PROJECT_LAYER.md`）
- **導覽**：工作區（學習／教練／管理）→ 選單 → 頁面內分頁，三種寬度都讀 `src/survey/navModel.js`；每個工作區最多 8 項、手機底部最多 5 項（`nav-model.test.jsx` 會檢查），新功能先放進既有頁面的分頁，不要直接加選單項目
- **手機**：樣式只加在 `sm` 以下；手機桌機不同元件用 `useIsMobile()`；頁首下方元素用 `--app-header-h`；A4 與手機閱讀版（`MobileReportViews.jsx`）要同步改

## 要找細節去哪份文件

| 要找什麼 | 去哪裡 |
|---|---|
| **目前狀態、待辦、決策（唯一事實來源，部署或回報後要更新）** | `docs/STATUS.md`、`docs/BACKLOG.md`、`docs/DECISIONS.md`；工單在 `docs/workorders/` |
| 架構、功能地圖、API、評量引擎、部署與 SOP | `docs/PLATFORM_MANUAL.md`（第 4–14 節） |
| 角色權限、L9D／70 題結構、360° 機制、開發規範 | `docs/DEVELOPER_REFERENCE.md` |
| 視覺系統 v1.0、共用介面、手機與 PWA | PLATFORM_MANUAL 第 6 節；`docs/MOBILE_APP_PLAN.md` |
| 近期學員／教練功能（邀請、目標、微練習、會談、時間軸、追蹤 360°…） | PLATFORM_MANUAL 第 6 節「學員與教練端近期功能備忘」 |
| 試用帳號、Email 驗證、隱私同意 | PLATFORM_MANUAL 第 8 節 |
| 班級與 QR 報到 | PLATFORM_MANUAL 第 9 節 |
| 自動提醒與 LINE | PLATFORM_MANUAL 10.4；`docs/LINE_SETUP.md` |
| 領導力羅盤、接班準備度 | PLATFORM_MANUAL 5.5；`docs/leadership-new/` |
| 企業 AI 成熟度 | `docs/COMPANY_AI_MATURITY.md` |
| 個人 AI 應用力自評、公司與員工對照 | `docs/AI_INDIVIDUAL.md` |
| 主管角色、個人發展計畫 | `docs/MANAGER_ROLE.md` |
| 客戶窗口（看完成進度、催辦） | `docs/CLIENT_PM_ROLE.md` |
| 敬業度調查（匿名、門檻 5 人） | `docs/ENGAGEMENT_SURVEY.md` |
| 匿名組織調查通用機制、職場不法侵害健檢 | `docs/ORG_SURVEY.md`、`docs/WPV_SURVEY.md` |
| 團隊心理安全感盤點、團隊負責人權限 | `docs/PSYSAFE_SURVEY.md` |
| 行銷活動 `/ai-check` | `docs/CAMPAIGN_AI_MATURITY.md` |
| Google 登入、會員資料 | `docs/GOOGLE_LOGIN.md` |
| 隱私、保存期限、兩步驟驗證 | `docs/PRIVACY_COMPLIANCE.md` |
| 題庫下架 | `docs/RETIRE_L9D.md` |
| 部署、自動部署、監控 | `DEPLOYMENT.md`、`docs/AUTO_DEPLOY.md`、`docs/MONITORING.md` |
| 驗收測試（教練、學員、管理者劇本，UAT） | `docs/UAT_TEST_PLAN.md`；結果放 `docs/uat/results/` |
| 客戶專案、批次匯入 | `docs/CUSTOMER_PROJECT_PLAYBOOK.md`、`docs/BATCH_IMPORT_SOP.md` |
| Sprint 歷史、決策紀錄 | `docs/SPRINT_PLAN.md`、`docs/IMPROVEMENT_PLAN_*.md`、`docs/archive/` |
| 使用者看得到的改變 | `CHANGELOG.md`；畫面操作 `docs/user-manual.md` |
