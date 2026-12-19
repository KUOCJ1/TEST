# Google 登入與第一次登入的會員資料（Sprint 52）

## 使用者看到的流程

1. 登入頁最上面是「使用 Google 帳號繼續」；沒有 Google 帳號的人點「改用 Email 登入或註冊」。
   報到 QR（`?join=`）、邀請連結（`?invite=`）、試用連結（`/start`）都一樣，用 Google 也會加入班級／標成試用。
2. **第一次用 Google**：帳號還沒建立，登入頁直接換成「用 Google 帳號建立帳號」：Email（Google 帶入、不能改）、姓名、
   公司／組織、職稱（必填）、其他選填，加上同意隱私權政策與服務條款（必勾）；按「同意並建立帳號」才建立帳號並留同意紀錄。
   用 Email 註冊的人與舊帳號，第一次登入出現「完成會員資料」一頁：姓名（Google 帶入）、公司／組織、職稱（必填），
   部門、手機、產業、公司人數（選填）；政策還沒同意或版本落後時，同一頁一起勾選同意。填完回到原本要去的頁面。
3. 之後點 Google 按鈕就直接進去。會員資料可以在「個人設定 → 會員資料」修改。

規則：
- 同一個 Email 已用密碼註冊：**信箱已驗證**的帳號，用 Google 登入時自動連到同一個帳號；**信箱沒驗證過**的不自動連結
  （避免有人先用別人的 Email 註冊密碼帳號、再被本人的 Google 登入接管，或反過來），回 `LINK_REQUIRES_VERIFIED_EMAIL`，
  請對方先用密碼登入，到「個人設定 → 連結 Google 帳號」連結（Google 帳號 Email 必須相同，連結後信箱視為已驗證）。
- 新的 Google 使用者帶著**不可用的邀請碼**（已使用、過期、已撤銷、不存在）：直接擋下、不建帳號（與 Email 註冊一致）；已有帳號的人照常登入，原因放在回應的 `inviteError`。
- 忘記密碼（`/auth/forgot-password`）寄信在背景處理，回應內容與時間都與帳號是否存在無關；寄信失敗只記日誌。
- 邀請信寄的 Email 和 Google 帳號不同 → 不建立帳號，提示「請用邀請上的帳號登入，或改用 Email 註冊」（不自動合併）。
- 教練與管理員開了兩步驟驗證 → Google 登入後一樣要輸入驗證碼。學員不需要。
- 只用 Google 的帳號沒有密碼：想增加密碼登入，在「個人設定 → 變更密碼」按「設定密碼」，系統寄信（1 小時內有效的連結）讓本人自己設定；
  在 /forgot-password 輸入這個 Email 時，畫面與一般帳號相同，但寄出的是「你是用 Google 登入的，請按『使用 Google 帳號繼續』」，不是重設連結。刪除帳號改用輸入自己的 Email 確認。
- 管理員不需要填會員資料。會員資料只有本人與管理員看得到（教練的成員清單看不到）。
- 伺服器強制：資料沒填完時，除了填資料、同意政策、看自己的帳號、下載與刪除資料，其他 API 一律回 428 `PROFILE_REQUIRED`。
  緊急時可在 `.env` 設 `PROFILE_GATE=off` 暫時關閉（正式環境不要關）。

## 正式站的設定（2026-12-18 已在 Google 端完成）

- 專案 `rongguang-assess`（Rongguang Assess），OAuth 同意畫面「外部」、已發布正式版，名稱「榕光評測」。
- 網頁應用程式用戶端，ID `316487507883-4l6ffri5sc759g4rr3kf80rrnju581q4.apps.googleusercontent.com`（公開值）。
- 已授權的 JavaScript 來源只有 `https://assess.rong-rise.com`；重新導向 URI 空白；範圍只用預設 openid／email／profile；不使用用戶端密鑰。
- 本機 `localhost` 未授權，所以本機與 E2E 不測 Google 按鈕（E2E 不設 `GOOGLE_CLIENT_ID`，用模擬金鑰的伺服器測試涵蓋驗證邏輯）。要本機測試請先在主控台加授權來源。
- 出現 `origin_mismatch`：代表從未授權的網址開啟，或 Google 端設定還沒生效（最慢數小時），不要改程式。

## 設定 Google 登入（約 15 分鐘，用公司的 Google 帳號）

1. 開 [Google Cloud 主控台](https://console.cloud.google.com/) → 建立專案（例如「榕光評測」）。
2. 「API 和服務」→「OAuth 同意畫面」：
   - 使用者類型選**外部**；應用程式名稱「榕光評測」、使用者支援 Email、開發人員聯絡 Email。
   - 授權網域：`rong-rise.com`。範圍（Scopes）不用另外加（只用基本的 Email、姓名）。
   - 發布狀態按「發布應用程式」改成**正式版**（只用基本範圍不需要 Google 審核；想在同意畫面顯示標誌才要做免費的品牌驗證）。
3. 「憑證」→「建立憑證」→「OAuth 用戶端 ID」→ 應用程式類型「網頁應用程式」：
   - 已授權的 JavaScript 來源：`https://assess.rong-rise.com`（本機開發另加 `http://localhost:5173`）。
   - 不需要重新導向 URI，也不需要用到用戶端密鑰（Client Secret）。
4. 複製「用戶端 ID」（`…apps.googleusercontent.com`），填進 VPS 的 `server/.env`：`GOOGLE_CLIENT_ID=…`，重啟服務。
5. 驗證：`curl -s localhost:3101/api/auth/providers` 會回傳這個 ID；登入頁出現 Google 按鈕。

費用：Google 登入免費、沒有人數上限，不需要綁信用卡。

## 技術備註

- 驗證 ID token 不另外裝套件：`server/src/lib/googleAuth.js` 用 Google 公開金鑰（JWKS，依 Cache-Control 快取）與 `node:crypto` 驗 RS256、`iss`、`aud`、`exp`、`email_verified`。
  VPS 要能連到 `www.googleapis.com`（取金鑰）。
- 前端 `auth/GoogleSignInButton.jsx` 只在登入頁、有設定 Client ID 時才載入 `accounts.google.com/gsi/client`；CSP 已允許。
- 會員資料：`server/src/lib/profile.js`（欄位、必填、`PROFILE_ALLOWED`）、`auth.js` 的 `selfUser`（給本人；`publicUser` 不含會員資料）、
  `routes/auth.js` 的 `/auth/onboarding`、`/auth/google`、`/auth/providers`；前端 `auth/ProfileGate.jsx`、`profile/MemberProfileCard.jsx`。

## 開發備忘（原 CLAUDE.md，Sprint 52）

- `GOOGLE_CLIENT_ID` 設定才顯示 Google 按鈕（`/api/auth/providers`）；`/api/auth/google` 驗 ID token（`lib/googleAuth.js`，不另裝套件），**新使用者先回 `signupRequired`、帶 `acceptPolicy` 再送一次才建帳號**；同 Email 的帳號**只有信箱已驗證才自動連結**，否則回 `LINK_REQUIRES_VERIFIED_EMAIL`，改由登入後 `/auth/google/link` 連結；邀請 Email 不符不建帳號、有 2FA 照樣要驗證碼。
- 會員資料（`lib/profile.js`）：公司、職稱必填，其餘選填；`needsProfile`（管理員除外）時 `requireAuth` 只放行 `PROFILE_ALLOWED`（`createApp({ enforceProfile })`，`server.js` 開啟、測試預設關閉；`PROFILE_GATE=off` 緊急關閉）。前端 `ProfileGate`（含政策同意）在 `App.jsx` 的 ConsentGate 之前。**給本人的回應用 `selfUser`（含 profile），給別人看的用 `publicUser`（不含）**。E2E 透過 API 註冊要帶 `company`／`title`（`acceptConsentIfAsked` 會順手填會員資料頁）。
