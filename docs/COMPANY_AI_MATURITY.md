# 企業 AI 成熟度評測

給中小企業高階主管（一位代表整間公司）的獨立題組，約 9 分鐘；產出給受測者的報告，與給榕耀顧問的「面談預備單」。
和公開的 18 題「中小企業 AI 成熟度快速評估」（`/ai-check`，免註冊）是兩件事：這份要登入，試用帳號可以作答。
2026-12-25 起定位為**預約諮詢前的深度版**，對外只宣傳 `/ai-check`（`CAMPAIGN_AI_MATURITY.md`「一條路」）。

## 資料來源與重新產生

- 題庫唯一來源：`docs/企業AI成熟度評測題庫_v1.xlsx`（題目、選項、說明、文案逐字取用）。
- 改題庫：改 Excel → `python3 scripts/build-company-maturity-seed.py` → 產生 `server/src/lib/companyMaturitySeed.js`（勿手改）。需要 `openpyxl`。
- Excel 的等級切點、燈號門檻等數字只是**預設值**；上線後以管理後台「企業成熟度 → 設定」存進資料庫的為準。

## 結構

| 項目 | 內容 |
|---|---|
| 完整版 | 24 題＝6 構面（A–F）×4 題，每構面 1 題反向題（A3、B3、C3、D3、E3、F4）；總分 24–120 |
| 起步版 | 12 題、4 組（痛點與目標、態度與人、工作基礎、安全與資源）、無反向題；總分 12–60；加問 SX（不計分） |
| 分流 | G1「完全沒有」→ 起步版；其餘 → 完整版。兩版可隨時切換，分數各自保存 |
| 不計分 | P1 人數、P2 產業、N1–N6（N1–N3 多選有上限、N4a／N4b 單選、N5 自由文字、N6 獨立勾選） |
| 等級 | 完整版：觀望期 24–47／試用探索期 48–71／流程整合期 72–95／組織進化期 96–120。起步版：先打底 12–29／可以起步 30–44／條件具備 45–60，對應階段標籤「AI 觀望期」並加註細分 |
| 承受度 | 資源（A2、C2、E4、N4b；起步版 S11、S12、N4b）、組織（A1、A4、C1、C4、D1；S4–S6）、風險（F1–F4 反向換算；S10）；紅 <2.5、黃 2.5–3.4、綠 ≥3.5；N4b「不想回答」不納入平均；N3 擔憂並列、不換算 |
| 一致性 | E1↔E3、C3↔D4、F1↔F4：反向換算後差距 ≥3 只標記、不扣分，只在預備單 |
| 追問 | 12 條規則表，依優先序取前 6 條；固定條件，不呼叫 AI |

## 資料與權限

- 集合：`companyMaturityConfig`（單一設定文件）、`companyMaturityResponses`（`status` draft／submitted、`version`、`g1`／`p1`／`p2`、`answers` 原始分數、`n`、`sx`、`profileSnapshot`、`scoreAtSubmit`、時間）。同一人同一版本只有一份草稿；送出後草稿轉為已送出，下次作答是新的一筆。
- 受測者：`GET /api/company-maturity/{config,me,results/:id}`、`PUT /draft`、`POST /submit`、`POST /notice`。報告只含受測者版欄位；預約按鈕只在 N6 同意時帶 `CAMPAIGN_BOOKING_URL`。
- 管理員：`/api/admin/company-maturity/{responses,contacts,responses/:id,config}`。教練與受測者一律 403。檢視預備單與修改設定都寫稽核紀錄。
- 保存：已送出 2 年、草稿 90 天沒更新即刪（`lib/retention.js`）；列入帳號刪除（搬移與取消）與下載資料（只含受測者自己填的內容，不含預備單）。
- **面談紀錄（C3-3）**：集合 `companyMeetingNotes`（`responseId`、`meetingDate`、`notes` ≤4,000 字、`nextFocus` ≤500 字、`authorId`），只走 `/api/admin/company-maturity/responses/:id/meetings`（GET／POST）與 `/meetings/:mid`（PATCH／DELETE），整個 router 要求 `requireAdmin`；受測者與教練一律 403。紀錄**不在下載資料內**、不給 AI 小幫手、預備單列印時不印出。連動：管理員刪作答、帳號刪除（`requestDeletion` 搬進 `deletionHold`、`cancelDeletion` 搬回、`purgeUser` 保險再清一次）、到期清理（`sweepStaleRecords` 清掉沒有作答的紀錄）都會一起處理。稽核（`companyMaturity.meetingCreate／Update／Delete`）只記作答 id、紀錄 id 與改了哪些欄位，不記內容。預備單最上方顯示上次留下的「下次焦點」。欄位規則與教練會談筆記共用（`lib/meetingNotes.js`、前端 `MeetingNotesFields`）。

## 專用入口 `/company-check`（陌生用戶直接做這份評測）

行銷用：中小企業主管從連結進來，**不用先註冊、不用設密碼、不用先填公司職稱**，約 9 分鐘做完，拿到報告後再決定要不要預約 30 分鐘免費諮詢。

- 入口頁：勾同意隱私權政策與服務條款 → **Google 一鍵**，或只填 **Email 收一封登入連結**（30 分鐘有效、只能用一次）。連結寄到的信箱本人點了才建帳號（信箱視為已驗證）。
- 這個入口建立的帳號有 `user.entry = 'company-check'`，同時是試用帳號：**只開放企業 AI 成熟度評測**，通用評量（含 AI 職能、DISC）一個都不開（`lib/trial.js` 的 `trialAssessmentIds`，伺服器強制）；前端 `companyMaturity/EntryShell.jsx` 只顯示這一份，沒有側邊導覽與 AI 小幫手。之後加入任何班級就不再是試用帳號，自動換回完整介面。
- 公司與職稱延到**送出前**才補（`lib/profile.js` 的 `profileDeferred`；最後一頁的「最後一步」表單；伺服器在 `POST /company-maturity/submit` 回 428 `PROFILE_REQUIRED` 檢查），面談預備單才有公司名稱與職稱。
- Email 登入連結（`lib/entryLink.js`、`routes/auth.js` 的 `/auth/entry-link`、`/auth/entry-link/verify`）：權杖只存雜湊；同一個 Email 60 秒內不重寄（不管有沒有帳號都一樣）、重寄後舊連結失效；請求回應一律相同，不讓人探測誰有帳號。已有帳號的 Email 只有「一般學員、信箱已驗證、沒開兩步驟驗證」才能用連結登入；教練、管理員、有兩步驟驗證、已停用、或用密碼註冊但信箱沒驗證的，只會收到「請從登入頁登入」（避免有人先用別人的 Email 註冊，再等本人點連結）。額度和一般登入分開（每個 IP 15 分鐘 60 次，`ENTRY_LOGIN_LIMIT`），講座現場同一個 Wi-Fi 不會幾個人就卡住。
- 申請刪除帳號中的人可以用登入連結進來取消（沒有密碼的帳號只有這條路）；進來後除了取消、下載、登出，其他一律 423。
- 入口介面頁首的「我的資料」（`/my-data`）提供下載與刪除帳號（隱私權政策第六條）。
- Google 登入帶 `entry: 'company-check'`；新帳號同樣要先同意政策。
- 寄信需要 SMTP（`SMTP_HOST`／`SMTP_USER`／`SMTP_PASS`）；沒設定時入口頁會說明「目前無法寄送」並引導用 Google。
- 分享預覽：`scripts/prerender-ai-check.mjs` 也產生 `dist/company-check/index.html`（標題與描述專用）；要讓 LINE 預覽生效，Nginx 要有 `location = /company-check`（見 `deploy/nginx/ai-assessment-behind-traefik.conf`，`deploy.sh` 不會覆蓋 `/etc/nginx`，要手動更新並重載）。沒更新時預覽用網站預設文字，功能不受影響。
- 資料保存：`entryLinks` 只含 Email、同意時間與權杖雜湊，過期或用過一天後由 `sweepStaleRecords` 清掉。

## 驗收對照（自動測試）

`server/test/company-maturity-logic.test.js`、`server/test/company-maturity.test.js`、`src/test/company-maturity.test.jsx`、`e2e/company-maturity.spec.js`：

| 情境 | 預期 |
|---|---|
| 完整版全選 5／全選 1／全選 3 | 96／48／72（流程整合期下限） |
| 非反向題全 5、反向題全 1 | 120、組織進化期 |
| 起步版全選 1／全選 5 | 12 先打底／60 條件具備 |
| E1＝5、E3＝5 | 換算後差距 4，預備單有旗標、受測者報告沒有 |
| G1「完全沒有」 | 起步版、題目沒有反向題 |
| N4b「不想回答」 | 資源承受度不納入 N4b |
| 未勾 N6 | 看得到報告、沒有預約按鈕、不在顧問聯繫名單 |
| 一般受測者／教練請求預備單 API | 403 |
| 手機 375px | 無橫向捲軸、「評測目的與架構」可點開 |

## 需要人工確認的文字

Excel 沒有寫、由開發補的文字（上線前請顧問看過）：報告的「建議的第一步」句型（依受測者自己勾的 N1 第一項與 N2 第一項組成）、起步版 SX 的治理提醒句、首次進入的資料使用說明。

## 開發守則（原 CLAUDE.md，2026-12-18）

- 獨立題組 `company_ai_maturity`（登入後使用，**試用帳號可作答**）。**不走通用的 `assessments`／`submissions`**：自成集合 `companyMaturityConfig`（一筆設定）與 `companyMaturityResponses`（每次作答一筆，草稿或已送出，逐題原始分數完整保存）。路由 `routes/companyMaturity.js`，純邏輯（計分、承受度、一致性、追問規則、報告、預備單）在 `lib/companyMaturity.js`（無 I/O，前端測試會 import），題庫 seed 由 `scripts/build-company-maturity-seed.py` 從 `docs/企業AI成熟度評測題庫_v1.xlsx` 產生（`lib/companyMaturitySeed.js`，勿手改；題庫文字以 Excel 為準，要改先回報）。
- **權限在伺服器**：受測者端點只回「受測者版報告」（`respondentReport`：無旗標、無燈號、無追問）；預備單、一致性旗標、承受度燈號、N5 全文只有 `/api/admin/company-maturity/*`（`requireAdmin`，教練也不行）。給前端的題庫設定（`publicConfig`）不含反向、承受度標籤、配對。**新增任何回傳作答的端點，要確認不洩漏這些欄位**（有測試）。
- 計分、區間與門檻全讀 `settings`（資料庫，`validateSettings` 通過才存）；程式內不寫死數字。追問規則是資料（`rules` 的 `all`／`any` 條件，`holds()` 固定判斷），不呼叫 AI。N6（同意預約）獨立勾選，預約按鈕與顧問聯繫名單只認 N6。
- 隱私：已列入帳號刪除（搬移）、下載資料、定期清理（已送出 2 年、草稿 90 天）；政策版本 `2026-12-18.4`。答案不經過 AI 小幫手或任何第三方。
