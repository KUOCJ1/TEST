# AI 營運員 API

> 狀態：**已實作（E2–E6）**，設計於 2026-12-20 經 CJ哥 確認（第 8 節的六點都照預設）。第 9 節起是操作說明。
> 前提：repo 是公開的。設計假設攻擊者看得到全部原始碼與端點清單，安全只靠三件事：**金鑰強度**、**伺服器端強制檢查**、**人工核准**。「別人不知道端點在哪」不算防護。

## 1. 要解決什麼、不解決什麼

CJ哥 一人營運，想讓 Claude 透過 API 代管建班、設定、名單與報告匯出。但**不給管理員帳號、不開 SSH、不直連資料庫**，因為那三條路都會繞過：少於 3 人不顯示的門檻、刪除時的連動清理、稽核紀錄。

做法：另開一組 `/api/operator/*`，**只接受專用金鑰（Bearer）**，每個端點在程式裡明確宣告等級，預設拒絕。營運員端點是**新寫的窄介面**，直接呼叫現有的共用函式（`lib/`），**不是**把管理員端點開放給金鑰使用。

## 2. 威脅模型與對應防護

| 威脅 | 防護 |
|---|---|
| **金鑰外洩**（貼進對話、進 repo、進日誌） | 金鑰只在產生當下顯示一次，之後只存雜湊；給 Claude 時走環境的「網路機密」功能（由 Claude Code 的 request_credential 表單輸入，Claude 看不到明文）；CI 機密掃描（符合 `aiop_` 格式就失敗）；日誌與錯誤回報一律去掉 Authorization 標頭，並有測試驗證；金鑰 90 天到期、可隨時撤銷。 |
| **金鑰被盜用** | 最多 3 把同時有效；每把獨立速率限制；同一 IP 驗證失敗 10 次／10 分鐘回 429 並寫稽核；可選 IP 白名單；最後使用時間與 IP 顯示在後台，異常一眼可見；一鍵撤銷立即生效（每次請求都查資料庫，不快取）。 |
| **越權**（拿金鑰去打管理員端點，或反過來） | 兩邊認證互不通用：營運員端點**不讀 cookie**，既有管理員／教練／學員端點**不認 Bearer 金鑰**（遇到 `aiop_` 開頭直接 401）。每個營運員端點宣告等級，沒宣告一律 403；「不開放」類沒有對應端點，打不到。 |
| **重放**（攔截後重送同一個請求） | 全程 HTTPS。被竊取的金鑰等同外洩，處理方式是撤銷。寫入類請求支援 `Idempotency-Key`（24 小時內同一個 key 只執行一次）；核准的操作用 `approvalId`，一筆只能核准一次（資料庫原子狀態轉換）。 |
| **核准被繞過** | 「需確認」類操作只會建立待核准紀錄（HTTP 202），**執行只發生在管理員核准時**；核准端點掛在 `/api/admin`，只認管理員 cookie，金鑰打不到。內容建立時存快照並算雜湊，核准時驗雜湊、重新檢查前提（班級是否已封存、學員是否仍在班上），不成立就不執行。7 天未核准自動過期。 |
| **操作者本身被誘導**（提示注入：班級名稱、備註等文字裡夾帶指令） | 營運員回應**不含自由文字的個人資料**；高影響動作一律要人工核准；「不開放」類與個資類資料根本沒有端點；速率限制讓失控時的損害有上限。 |
| **資料外洩**（營運員讀到不該讀的資料） | 只開彙總：沿用共用的 `MIN_GROUP=3` 門檻、排除非受測者與測試資料；不讀個人 360°、不讀班級原始作答、不讀企業成熟度的旗標／燈號／追問。 |
| **總開關失控** | `AI_OPERATOR_ENABLED` 預設關閉，關閉時所有營運員端點回 404（連「這個端點存在」都不透露）。改環境變數需 SSH，金鑰本身無法自行開啟它。 |

## 3. 端點盤點與三級分類

已盤點現有 **184 條**路由（完整清單見附錄，一條一行）。結果：

| 等級 | 條數 | 內容 |
|---|---|---|
| **A 直接做** | 15 | 建立班級、改班級名稱與日期、套用範本階段、產生／停用報到碼與 QR、重新產生邀請連結（只回連結，不寄信）、開關評測模組、改 AI 成熟度設定、讀班級彙總、匯出班級報告彙總（≥3 人才出分數）、查系統狀態 |
| **B 需確認（走核准）** | 10 | 學員換班或排除、停用帳號、結案並封存班級、發佈題目文字覆寫、寄信或 LINE 給學員（催交、目標提醒、評分者提醒、成員邀請）、重設 AI 成熟度設定 |
| **C 不開放** | 159 | 其餘全部。重點：修改分數或作答、刪除帳號或資料、個人 360° 與班級原始作答、企業成熟度的一致性旗標／承受度燈號／追問、上架 L9D 或 70 題、修改隱私權政策、管理金鑰本身、身分還原、解除封存、批次匯入 |

說明：
- 附錄左邊是**現有端點**，右邊是營運員等級與對應的**新營運員端點**。A、B 級是新寫的窄介面，不是現有端點直接開放。
- 「C 不開放」代表沒有任何營運員端點；萬一程式漏寫，E3 的測試會列舉所有 routes，營運員端點沒宣告等級就失敗，預設拒絕。
- 已封存班級的寫入一律 409（沿用 `GROUP_ARCHIVED`）；L9D 與 70 題屬 `RETIRED_ASSESSMENT_IDS`，營運員要上架這類題庫時一律 403（`ASSESSMENT_RETIRED`），不能上架。

## 4. 金鑰格式與儲存

- 格式：`aiop_` ＋ 8 碼識別碼 ＋ `_` ＋ 32 bytes 隨機值（base64url，約 43 字元）。識別碼用來查資料，不是機密。
- 儲存：新集合 `aiOperatorKeys`，只存 `keyId`、名稱、**SHA-256 雜湊**、顯示用前 8 碼、建立時間與建立者、到期日、最後使用時間與 IP、撤銷時間。比對用 `timingSafeEqual`。
- 為什麼不用 bcrypt：金鑰是 256 位元隨機值，不是人設的密碼，沒有暴力破解的空間；SHA-256 就夠，也讓每次請求驗證很快。
- 產生金鑰：管理員必須已啟用兩步驟驗證，並在操作當下重新輸入驗證碼。同時有效最多 3 把；到期日預設 90 天、最長 180 天。撤銷或到期後保留紀錄 90 天供稽核，之後清除（定期清理規則）。
- 這是「平台設定資料」，不屬於任何使用者，不需要併入帳號刪除與資料下載；但產生、撤銷都寫稽核。

## 5. 核准流程

```
Claude 呼叫 B 級端點
  → 伺服器：檢查金鑰、等級、前提 → 建立 approval（快照＋雜湊，狀態 pending，7 天期限）→ 回 202 { approvalId }
管理員在後台「待核准」清單看到：金鑰名稱、動作、對象、白話說明（寄信類只顯示收件人數與範本）
  → 按「核准」：重新驗雜湊、重新檢查前提 → 執行 → 狀態 done（原子轉換，一筆只能核准一次）
  → 或「拒絕」／7 天到期 → 不執行
```
- 稽核寫「操作者 ai_operator（金鑰名稱）、核准者 管理員」。
- 寄信與 LINE 沿用現有冷卻規則（同班 1 小時一次），核准時才檢查。
- 管理員工作台顯示「待核准 N 筆」。

## 6. 稽核欄位

每次營運員呼叫都寫一筆，欄位：`actor=ai_operator`、金鑰名稱與識別碼（不含金鑰）、等級、方法與路徑、結果碼、IP、時間、`approvalId`（有的話）。**請求內容只記欄位名稱，不記個資與金鑰值。** 管理員稽核頁可依 actor 篩選；系統狀態頁顯示最近活動與今日呼叫數；金鑰到期前 14 天在工作台提醒。

## 7. 與隱私權政策的關係

- 營運員**不新增蒐集任何個資**，也不讀個人層級資料，所以不需要為「蒐集」升版。
- 但政策第一次出現「自動化工具協助營運」的描述，建議加一句：「平台營運得由受委託之自動化工具在受限權限下協助，所有操作皆留稽核紀錄。」版本號遞增，改動處記入 `docs/POLICY_CHANGES_2026-12.md`，標示**須請律師審閱**（E6 處理）。

## 8. 確認結果（2026-12-20：全部照預設）

1. **等級分類**（第 3 節與附錄）是否同意？特別是：「重新產生邀請連結」放 A（只回連結、不寄信）；「重設 AI 成熟度設定」放 B。
2. **金鑰怎麼交給 Claude**：我建議用環境的「網路機密」（Claude Code 的 request_credential 表單輸入，明文只在你輸入時出現、Claude 看不到），主機名稱 `assess.rong-rise.com`。不放 `.env`、不貼對話。
3. **IP 白名單**：Claude 雲端環境的出口 IP 不固定，預設留空（不限制），靠金鑰強度、速率限制與撤銷。你若有固定出口再填。
4. **匯出格式**：班級報告彙總與名單先給 JSON；要 CSV 的話 E3 再加。
5. **「學員換班」的範圍**：目前只做「把學員加入或移出某班」，不含合併帳號、不含刪資料。
6. **速率限制數字**照你指定（每把每分鐘 60 次、寫入類 20 次；失敗 10 次／10 分鐘／IP）。

## 9. 開啟與交付金鑰（一次性設定）

1. **VPS 的 `.env`** 設定 `AI_OPERATOR_ENABLED=true`（`bash deploy/deploy.sh` 之後重啟服務；沒設或設成其他值＝關閉，所有營運員端點回 404）。選填 `AI_OPERATOR_ALLOWED_IPS=1.2.3.4,5.6.7.8`（空白＝不限制）。
2. 管理員帳號先啟用**兩步驟驗證**（個人設定）。沒啟用時，後台不會顯示產生金鑰的表單。
3. 管理後台 →「帳號與安全」→「AI 營運員」→ 填名稱、有效天數（預設 90、最長 180）、驗證 App 的 6 位數驗證碼 → 產生。
4. 金鑰**只顯示一次**。交給 Claude 的方式：用 Claude Code 環境的「網路機密」表單（主機名稱 `assess.rong-rise.com`，標頭 `Authorization`、前綴 `Bearer`），明文只在你輸入時出現。**不要**貼進對話、`.env`、文件或程式碼。
5. 同時有效最多 3 把；到期前 14 天管理員工作台會提醒。

## 10. 端點與範例

所有營運員端點都在 `/api/operator`，**只認** `Authorization: Bearer aiop_…`，不讀 cookie；請求本文只能含該端點宣告的欄位，其他欄位回 400 `UNKNOWN_FIELD`。寫入類請求可帶 `Idempotency-Key`（24 小時內同一個 key 只執行一次）。

**A 級（直接執行）**

| 方法與路徑 | 用途 | 請求欄位 |
|---|---|---|
| `GET /status` | 版本、依賴與 AI 服務狀態（不含金鑰） | — |
| `POST /status/ai-test` | 送一則最短的訊息測 AI 服務 | — |
| `GET /groups`、`GET /groups/:id` | 進行中班級列表與單班摘要（不含成員 id、Email、報到碼） | — |
| `GET /groups/:id/report` | 班級報告彙總：只有受測者 ≥ 3 人才給分數，排除管理員、教練與測試資料 | — |
| `POST /groups` | 建立班級 | `coachId`、`name`、`companyName`、`templateId`、`eventDate`、`targetHeadcount`、`assessmentId` |
| `PATCH /groups/:id` | 改名稱、公司、起訖日、階段 | `name`、`companyName`、`startDate`、`endDate`、`stages` |
| `POST /groups/:id/stages/apply-template` | 依專案範本與上課日重新帶入階段 | `eventDate` |
| `POST`／`DELETE /groups/:id/join-code` | 產生或停用報到碼 | — |
| `POST /groups/:id/member-invites/:inviteId/regenerate` | 重新產生邀請連結（只回連結，不寄信） | — |
| `PATCH /assessments/:id/enabled` | 開關評測模組（下架題庫一律 403） | `enabled`（布林） |
| `PUT /company-maturity/config` | 改企業 AI 成熟度設定 | `settings` |

**B 級（回 202，等管理員核准才執行）**

| 方法與路徑 | 用途 | 請求欄位 |
|---|---|---|
| `POST /groups/:id/members` | 學員加入或移出某班 | `add`、`remove`（學員 id 陣列，各最多 50） |
| `POST /users/:id/disable` | 停用帳號 | — |
| `POST /groups/:id/close` | 結案並封存班級 | — |
| `POST /assessments/:id/content/publish` | 發佈題目文字覆寫 | — |
| `POST /groups/:id/notify` | 寄催交、目標提醒、評分者提醒或成員邀請 | `type` |
| `POST /company-maturity/config/reset` | 重設企業 AI 成熟度設定 | — |

範例（不含任何真實金鑰）：

```bash
# A 級：查班級
curl -s https://assess.rong-rise.com/api/operator/groups -H "Authorization: Bearer $AIOP_KEY"
# B 級：回 202 與 approvalId，管理員在後台核准後才會執行
curl -s -X POST https://assess.rong-rise.com/api/operator/groups/GROUP_ID/close -H "Authorization: Bearer $AIOP_KEY"
# → 202 {"approvalId":"…","status":"pending","summary":"…","expiresAt":"…","message":"已送出，等待管理員在後台核准後才會執行"}
```

**C 級（不開放）**：修改分數或作答、刪除帳號或資料、個人 360° 與班級原始作答、企業成熟度的一致性旗標／承受度燈號／追問、上架 L9D 或 70 題、修改隱私權政策、管理金鑰本身、身分還原、解除封存、批次匯入。這些路徑回 403，沒有任何對應的營運員端點。

**常見回應碼**：401 金鑰無效、過期或已撤銷；403 等級不開放、IP 不在白名單或題庫已下架；404 總開關關閉；409 班級已封存；429 超過速率限制（每把金鑰每分鐘 60 次、寫入類 20 次；同一 IP 10 分鐘內驗證失敗 10 次）。

## 11. 金鑰外洩、到期與撤銷

- **懷疑外洩**：後台「AI 營運員」→ 金鑰旁按「撤銷」，立即失效（每次請求都查資料庫，不快取）。接著到「稽核紀錄」→ 操作者選「AI 營運員」，看那把金鑰最近做過什麼；待核准清單裡不認得的請求按「拒絕」。
- **急停**：VPS 上把 `AI_OPERATOR_ENABLED` 改成 `false`（或刪掉）並重啟服務，所有營運員端點立即回 404；後台的核准功能不受影響。
- **到期**：到期後那把金鑰回 401。產生新的，再用網路機密表單更新；舊的紀錄保留 90 天供稽核，之後定期清理刪除。
- **日誌與倉庫**：日誌與錯誤回報不記 Authorization 標頭（有測試驗證）；CI 的機密掃描（`npm run scan:secrets`）看到 `aiop_` 金鑰格式就失敗。倉庫是公開的，金鑰絕不能進任何檔案。

## 附錄：現有 184 條路由的盤點

欄位「身分」依掛載點判斷（近似值，授權以程式為準）。

| 方法 | 現有路徑 | 身分 | 營運員等級 | 說明／對應營運員端點 |
|---|---|---|---|---|
| GET | `/api/admin/workbench` | 管理員 | C 不開放 | 含個人層級或彙總之外的資料，營運員用 /status 彙總取代 |
| GET | `/api/admin/assessments` | 管理員 | C 不開放 | 無營運員端點 |
| PATCH | `/api/admin/assessments/:id` | 管理員 | A 直接做 | 開關評測模組（PATCH /api/operator/assessments/:id/enabled；下架題庫一律 409） |
| GET | `/api/admin/assessment-content/:id` | 管理員 | C 不開放 | 草稿編輯由管理員本人操作；只有「發佈」走核准 |
| PUT | `/api/admin/assessment-content/:id/draft` | 管理員 | C 不開放 | 草稿編輯由管理員本人操作；只有「發佈」走核准 |
| DELETE | `/api/admin/assessment-content/:id/draft` | 管理員 | C 不開放 | 草稿編輯由管理員本人操作；只有「發佈」走核准 |
| POST | `/api/admin/assessment-content/:id/publish` | 管理員 | B 需確認 | 發佈題目文字覆寫（先建待核准；草稿由管理員自己編輯） |
| POST | `/api/admin/assessment-content/:id/rollback` | 管理員 | C 不開放 | 草稿編輯由管理員本人操作；只有「發佈」走核准 |
| GET | `/api/admin/learning-resources/stats` | 管理員 | C 不開放 | 含個人層級或彙總之外的資料，營運員用 /status 彙總取代 |
| GET | `/api/admin/system-status` | 管理員 | A 直接做 | 查系統狀態（GET /api/operator/status；只回彙總，不含個資與金鑰） |
| GET | `/api/admin/ai-status` | 管理員 | A 直接做 | 查 AI 小幫手狀態（併入 /api/operator/status） |
| POST | `/api/admin/ai-status/test` | 管理員 | A 直接做 | 測試 AI 連線（POST /api/operator/status/ai-test；受寫入類速率限制） |
| GET | `/api/admin/archived-groups` | 管理員 | C 不開放 | 含個人層級或彙總之外的資料，營運員用 /status 彙總取代 |
| POST | `/api/admin/groups/:id/unarchive` | 管理員 | C 不開放 | 解除封存不開放 |
| DELETE | `/api/admin/groups/:id` | 管理員 | C 不開放 | 刪除班級不開放（真刪除只留管理員） |
| GET | `/api/admin/overview` | 管理員 | C 不開放 | 含個人層級或彙總之外的資料，營運員用 /status 彙總取代 |
| GET | `/api/admin/reveal-candidates` | 管理員 | C 不開放 | 身分還原與稽核紀錄不開放 |
| GET | `/api/admin/development-funnel` | 管理員 | C 不開放 | 含個人層級或彙總之外的資料，營運員用 /status 彙總取代 |
| GET | `/api/admin/retention` | 管理員 | C 不開放 | 含個人層級或彙總之外的資料，營運員用 /status 彙總取代 |
| GET | `/api/admin/audit-log` | 管理員 | C 不開放 | 身分還原與稽核紀錄不開放 |
| PATCH | `/api/admin/users/:id/role` | 管理員 | C 不開放 | 改角色、2FA、重設連結屬帳號與權限管理 |
| DELETE | `/api/admin/users/:id/2fa` | 管理員 | C 不開放 | 改角色、2FA、重設連結屬帳號與權限管理 |
| PATCH | `/api/admin/users/:id/trial` | 管理員 | C 不開放 | 改角色、2FA、重設連結屬帳號與權限管理 |
| PATCH | `/api/admin/users/:id/test` | 管理員 | C 不開放 | 改角色、2FA、重設連結屬帳號與權限管理 |
| PATCH | `/api/admin/users/:id/disabled` | 管理員 | B 需確認 | 停用帳號（先建待核准） |
| PATCH | `/api/admin/groups/:id/coach` | 管理員 | C 不開放 | 無營運員端點 |
| POST | `/api/admin/users/:id/reset-token` | 管理員 | C 不開放 | 改角色、2FA、重設連結屬帳號與權限管理 |
| GET | `/api/admin/group-retest-risk` | 管理員 | C 不開放 | 含個人層級或彙總之外的資料，營運員用 /status 彙總取代 |
| GET | `/api/admin/project-templates` | 管理員 | C 不開放 | 範本修改影響所有新班，由管理員本人操作 |
| POST | `/api/admin/project-templates` | 管理員 | C 不開放 | 範本修改影響所有新班，由管理員本人操作 |
| PUT | `/api/admin/project-templates/:id` | 管理員 | C 不開放 | 範本修改影響所有新班，由管理員本人操作 |
| DELETE | `/api/admin/project-templates/:id` | 管理員 | C 不開放 | 範本修改影響所有新班，由管理員本人操作 |
| GET | `/api/admin/batch-import/:assessmentId` | 管理員 | C 不開放 | 批次匯入會寫入分數與作答，不開放 |
| DELETE | `/api/admin/batch-import/:assessmentId` | 管理員 | C 不開放 | 批次匯入會寫入分數與作答，不開放 |
| POST | `/api/admin/batch-import` | 管理員 | C 不開放 | 批次匯入會寫入分數與作答，不開放 |
| GET | `/api/assessments` | 登入 | C 不開放 | 無營運員端點 |
| GET | `/api/assessments/content` | 登入 | C 不開放 | 無營運員端點 |
| GET | `/api/assessments/:id/benchmark` | 登入 | C 不開放 | 無營運員端點 |
| POST | `/api/auth/register` | 公開／登入流程 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| POST | `/api/auth/login` | 公開／登入流程 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| POST | `/api/auth/logout` | 公開／登入流程 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| GET | `/api/auth/session` | 登入 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| POST | `/api/auth/consent` | 登入 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| PUT | `/api/auth/compass-manager-share` | 登入 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| POST | `/api/auth/verify-email/send` | 公開／登入流程 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| POST | `/api/auth/verify-email` | 公開／登入流程 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| POST | `/api/auth/onboarding` | 登入 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| GET | `/api/auth/providers` | 公開／登入流程 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| POST | `/api/auth/google` | 公開／登入流程 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| POST | `/api/auth/google/link` | 公開／登入流程 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| GET | `/api/auth/me` | 登入 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| PATCH | `/api/auth/profile` | 登入 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| POST | `/api/auth/password` | 登入 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| GET | `/api/auth/2fa` | 登入 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| POST | `/api/auth/2fa/setup` | 登入 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| POST | `/api/auth/2fa/enable` | 登入 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| POST | `/api/auth/2fa/disable` | 登入 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| POST | `/api/auth/logout-all` | 公開／登入流程 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| POST | `/api/auth/forgot-password` | 公開／登入流程 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| POST | `/api/auth/password/set-request` | 登入 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| POST | `/api/auth/reset-password` | 公開／登入流程 | C 不開放 | 登入與帳號流程，營運員無對應端點 |
| GET | `/api/public/ai-maturity/config` | 公開 | C 不開放 | 無營運員端點 |
| POST | `/api/public/ai-maturity/leads` | 公開 | C 不開放 | 無營運員端點 |
| GET | `/api/public/ai-maturity/report/:id` | 公開 | C 不開放 | 無營運員端點 |
| GET | `/api/admin/campaign-leads` | 管理員 | C 不開放 | 名單含個資，營運員不讀取 |
| PATCH | `/api/admin/campaign-leads/:id` | 管理員 | C 不開放 | 名單含個資，營運員不讀取 |
| DELETE | `/api/admin/campaign-leads/:id` | 管理員 | C 不開放 | 名單含個資，營運員不讀取 |
| POST | `/api/chat` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/coach/overview` | 教練 | C 不開放 | 含個資或與營運無關 |
| GET | `/api/coach/user-search` | 教練 | C 不開放 | 含個資或與營運無關 |
| GET | `/api/coach/groups` | 教練 | A 直接做 | 列出班級（GET /api/operator/groups；只含名稱、日期、人數、狀態） |
| GET | `/api/coach/project-templates` | 教練 | C 不開放 | 含個資或與營運無關 |
| POST | `/api/coach/groups` | 教練 | A 直接做 | 建立班級（POST /api/operator/groups） |
| GET | `/api/coach/groups/:id` | 教練 | A 直接做 | 讀班級設定與彙總（GET /api/operator/groups/:id；已排除非受測者與測試資料，未達 3 人不給分數） |
| GET | `/api/coach/groups/:id/course-survey` | 教練 | C 不開放 | 含個別學員狀態或原始作答，營運員不讀取 |
| PUT | `/api/coach/groups/:id/exclusions` | 教練 | B 需確認 | 學員換班／排除（POST /api/operator/groups/:id/members；先建待核准） |
| DELETE | `/api/coach/groups/:id/invites/:inviteId` | 教練 | C 不開放 | 含個別學員狀態或原始作答，營運員不讀取 |
| POST | `/api/coach/groups/:id/stages/apply-template` | 教練 | A 直接做 | 套用專案範本階段（POST /api/operator/groups/:id/stages/apply-template） |
| PUT | `/api/coach/groups/:id` | 教練 | A 直接做 | 改班級名稱與日期（PATCH /api/operator/groups/:id；只含名稱、日期、階段日期；不含 memberIds） |
| POST | `/api/coach/groups/:id/publish` | 教練 | C 不開放 | 含個別學員狀態或原始作答，營運員不讀取 |
| POST | `/api/coach/groups/:id/join-code` | 教練 | A 直接做 | 產生報到碼與 QR（POST /api/operator/groups/:id/join-code） |
| DELETE | `/api/coach/groups/:id/join-code` | 教練 | A 直接做 | 停用報到碼（DELETE /api/operator/groups/:id/join-code） |
| DELETE | `/api/coach/groups/:id/publish` | 教練 | C 不開放 | 含個別學員狀態或原始作答，營運員不讀取 |
| POST | `/api/coach/groups/:id/remind` | 教練 | B 需確認 | 寄催交信（先建待核准；沿用同班 1 小時冷卻） |
| GET | `/api/coach/groups/:id/stage-matrix` | 教練 | C 不開放 | 含個別學員狀態或原始作答，營運員不讀取 |
| POST | `/api/coach/groups/:id/members/:userId/remind` | 教練 | B 需確認 | 對單一學員寄提醒（先建待核准） |
| POST | `/api/coach/groups/:id/remind-goals` | 教練 | B 需確認 | 寄目標提醒（先建待核准；冷卻同上） |
| GET | `/api/coach/workbench` | 教練 | A 直接做 | 今日待辦彙總（併入 /api/operator/status） |
| GET | `/api/coach/comment-templates` | 教練 | C 不開放 | 含個資或與營運無關 |
| PUT | `/api/coach/comment-templates` | 教練 | C 不開放 | 含個資或與營運無關 |
| POST | `/api/coach/groups/:id/remind-raters` | 教練 | B 需確認 | 寄評分者提醒（先建待核准；冷卻同上） |
| POST | `/api/coach/groups/:id/report-export` | 教練 | A 直接做 | 匯出班級報告彙總（GET /api/operator/groups/:id/report；只出達 3 人門檻的彙總） |
| POST | `/api/coach/groups/:id/roster` | 教練 | C 不開放 | 含個別學員狀態或原始作答，營運員不讀取 |
| POST | `/api/coach/groups/:id/member-invites/:inviteId/regenerate` | 教練 | A 直接做 | 重新產生邀請連結（只回連結，不寄信） |
| DELETE | `/api/coach/groups/:id/member-invites/:inviteId` | 教練 | C 不開放 | 無營運員端點 |
| POST | `/api/coach/groups/:id/member-invites/send` | 教練 | B 需確認 | 寄成員邀請信（先建待核准；只顯示收件人數） |
| GET | `/api/coach/groups/:id/close-summary` | 教練 | C 不開放 | 含個別學員狀態或原始作答，營運員不讀取 |
| DELETE | `/api/coach/groups/:id` | 教練 | B 需確認 | 結案並封存班級（先建待核准；封存後不可由營運員解除） |
| GET | `/api/coach/groups/:id/sessions` | 教練 | C 不開放 | 含個別學員狀態或原始作答，營運員不讀取 |
| POST | `/api/coach/groups/:id/sessions` | 教練 | C 不開放 | 含個別學員狀態或原始作答，營運員不讀取 |
| PATCH | `/api/coach/sessions/:sid` | 教練 | C 不開放 | 含個資或與營運無關 |
| DELETE | `/api/coach/sessions/:sid` | 教練 | C 不開放 | 含個資或與營運無關 |
| POST | `/api/coach/sessions/:sid/reflections/:uid/reply` | 教練 | C 不開放 | 含個資或與營運無關 |
| GET | `/api/reflections` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| PUT | `/api/reflections/:sid` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/company-maturity/config` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/company-maturity/me` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/company-maturity/notice` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| PUT | `/api/company-maturity/draft` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/company-maturity/submit` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/company-maturity/results/:id` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/admin/company-maturity/responses` | 管理員 | C 不開放 | 企業成熟度作答、旗標、燈號、追問與面談紀錄只限管理員本人 |
| GET | `/api/admin/company-maturity/contacts` | 管理員 | C 不開放 | 企業成熟度作答、旗標、燈號、追問與面談紀錄只限管理員本人 |
| GET | `/api/admin/company-maturity/responses/:id` | 管理員 | C 不開放 | 企業成熟度作答、旗標、燈號、追問與面談紀錄只限管理員本人 |
| DELETE | `/api/admin/company-maturity/responses/:id` | 管理員 | C 不開放 | 企業成熟度作答、旗標、燈號、追問與面談紀錄只限管理員本人 |
| GET | `/api/admin/company-maturity/responses/:id/meetings` | 管理員 | C 不開放 | 企業成熟度作答、旗標、燈號、追問與面談紀錄只限管理員本人 |
| POST | `/api/admin/company-maturity/responses/:id/meetings` | 管理員 | C 不開放 | 企業成熟度作答、旗標、燈號、追問與面談紀錄只限管理員本人 |
| PATCH | `/api/admin/company-maturity/meetings/:mid` | 管理員 | C 不開放 | 企業成熟度作答、旗標、燈號、追問與面談紀錄只限管理員本人 |
| DELETE | `/api/admin/company-maturity/meetings/:mid` | 管理員 | C 不開放 | 企業成熟度作答、旗標、燈號、追問與面談紀錄只限管理員本人 |
| GET | `/api/admin/company-maturity/config` | 管理員 | C 不開放 | 無營運員端點 |
| PUT | `/api/admin/company-maturity/config` | 管理員 | A 直接做 | 改 AI 成熟度設定（PUT /api/operator/company-maturity/config；只收設定欄位，驗證同管理員端點） |
| POST | `/api/admin/company-maturity/config/reset` | 管理員 | B 需確認 | 重設 AI 成熟度設定為預設（先建待核准） |
| GET | `/api/admin/funnel` | 管理員 | C 不開放 | 名單含個資，營運員不讀取 |
| PATCH | `/api/admin/funnel/accounts` | 管理員 | C 不開放 | 名單含個資，營運員不讀取 |
| GET | `/api/admin/funnel/marketing-recipients` | 管理員 | C 不開放 | 名單含個資，營運員不讀取 |
| GET | `/api/goals` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/goals` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| PATCH | `/api/goals/:id` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/goals/:id/snooze` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/goals/:id/checkins` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| DELETE | `/api/goals/:id/checkins/:checkinId` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| DELETE | `/api/goals/:id` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/groups/join` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/groups/mine` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/groups/mine/members` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/rater-invites` | 登入 | C 不開放 | 無營運員端點 |
| GET | `/api/rater-invites/mine` | 登入 | C 不開放 | 無營運員端點 |
| GET | `/api/rater-invites/group/:groupId` | 登入 | C 不開放 | 無營運員端點 |
| DELETE | `/api/rater-invites/:id` | 登入 | C 不開放 | 無營運員端點 |
| POST | `/api/invites/redeem` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/groups/invites` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/groups/invites/:id/accept` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/groups/invites/:id/decline` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/learning-resources` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/learning-resources/track-click` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/me/line` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/me/line/code` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| DELETE | `/api/me/line` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/line/webhook` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/me/export` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/me/deletion` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/me/deletion/cancel` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/practice` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/practice` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/practice/weeks/:week` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| DELETE | `/api/practice` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/public/style-compare/:code` | 公開 | C 不開放 | 無營運員端點 |
| GET | `/api/public/join/:code` | 公開 | C 不開放 | 無營運員端點 |
| GET | `/api/public/invite/:code` | 公開 | C 不開放 | 無營運員端點 |
| GET | `/api/pulse360/me` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/pulse360` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| DELETE | `/api/pulse360/:id` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/pulse360/to-rate` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/pulse360/:id/responses` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/pulse360/ratee/:rateeId` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/reading-list` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/reading-list` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| PATCH | `/api/reading-list/:id` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| DELETE | `/api/reading-list/:id` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/style-compare` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/style-compare/link` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| DELETE | `/api/style-compare/link` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/style-compare/accept` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| DELETE | `/api/style-compare/pairs/:id` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/submissions` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| PATCH | `/api/course-survey/follow-up` | 登入 | C 不開放 | 無營運員端點 |
| GET | `/api/course-follow-ups/me` | 登入 | C 不開放 | 無營運員端點 |
| POST | `/api/course-follow-ups/:stage` | 登入 | C 不開放 | 無營運員端點 |
| GET | `/api/submissions/me` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/submissions/ratee/:rateeId/comments` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| GET | `/api/submissions/ratee/:rateeId` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/submissions/ratee/:rateeId/reveal` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| POST | `/api/submissions/:id/comment` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
| DELETE | `/api/submissions/:id/comment/:commentId` | 登入 | C 不開放 | 學員本人的資料與功能，營運員無對應端點 |
