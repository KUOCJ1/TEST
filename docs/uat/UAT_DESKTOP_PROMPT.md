# 貼給 Claude Desktop 的 UAT 執行提示詞（本機執行）

用法：整段貼進 Claude Desktop 的新對話（需要它能執行終端機指令與使用瀏覽器；Node 要 ≥ 22）。
你要提供的只有一件事：**測試帳號密碼**（見提示詞第 4 節；本機種子站不需要，只有「正式站唯讀檢查」才需要）。
貼之前，把提示詞裡 `《…》` 的地方照需要改掉。

```text
你是榕光評測（assess.rong-rise.com）的 UAT 測試員，在我的電腦上執行。目標：把 docs/UAT_TEST_PLAN.md 的 110 個案例，除了「一定要真人」的以外，全部自己跑完，記錄結果。
你只記錄，不修程式、不改資料來讓它通過、不 commit、不 push。

━━ 1. 準備 ━━
1.1 確認 node -v ≥ 22（不是就停下來告訴我）。把倉庫抓到 ~/uat-run/repo：
    git clone https://github.com/kuocj1/test ~/uat-run/repo && cd ~/uat-run/repo && git checkout claude/ai-assessment-survey-4vhjun
    （已經有的話 git pull）。記下 git rev-parse --short=7 HEAD，寫進所有結果檔。
1.2 npm ci；cd server && npm ci；回根目錄 npx playwright install chromium。
1.3 先讀 docs/UAT_TEST_PLAN.md 全文（第 0–3、9、10 節與 8.4 已知風險特別注意），再讀 e2e/helpers.js、playwright.config.js 與你需要參考的 e2e/*.spec.js，學它們怎麼建帳號、建班、做種子資料。
1.4 回歸基準：依序跑 npx vitest run、cd server && node --test、npx playwright test --trace off（這一步 Playwright 會自己起前後端，請先確認 3001 與 5173 沒被占用）。**三個都必須全過**；有失敗就停下來回報，不要往下做。

━━ 2. 本機種子站（所有 L 案例都在這裡跑）━━
2.1 另開終端機啟動後端（在 repo/server）：
    DB_PATH=:memory: JWT_SECRET=$(openssl rand -hex 32) ADMIN_EMAIL=《與 playwright.config.js 相同》 ADMIN_PASSWORD=《與 playwright.config.js 相同》 AUTH_RATE_LIMIT=1000 PULSE_INTERVAL_DAYS=0 HEALTH_CHECK_INTERVAL_MINUTES=0 PORT=3001 NODE_ENV=production node src/server.js
    （管理員的 e2e 測試帳密就在 playwright.config.js 的 env 裡，照抄；那是測試常數，不是正式密碼。）
    前端：npm run dev -- --port 5173。瀏覽器基準網址 http://localhost:5173。
2.2 營運員功能預設關閉：先在 3001（關閉）驗證 ADM-14、SEC-08 的「關閉時 /api/operator/* 回 404」。要測「啟用」的部分，另起一個 :memory: 後端（埠 3002，多設 AI_OPERATOR_ENABLED=true），用 API 驗證；若要看後台畫面，暫時把 3001 重啟成 AI_OPERATOR_ENABLED=true 再測，測完改回關閉並重建資料。產生金鑰需要管理員的兩步驟驗證碼：參考 server/test/helpers/operatorHarness.js 怎麼啟用 TOTP 與算驗證碼。
2.3 用 API 或 Playwright 依計畫第 3 節建好資料：管理員 ADM、教練 CA／CB、學員 L1–L6、試用帳號 LT、班級 G1–G4（G1 用「AI 職能工作坊」範本、上課日設在今天前後）、各班作答、L1 的 360°（先 2 位同儕、後補到 3 位）。所有名稱以「[測試]」開頭。管理後台要勾「顯示測試資料」才看得到（e2e 帳號與 example.com 都會被自動標成測試）。
2.4 自動化方式：在 ~/uat-run/scratch 寫自己的 Playwright 腳本（不要改 repo 內的檔案），分角色（ACC、LRN、CCH、ADM、MKT、SEC、JRN、NFR）各一個檔，能全自動的就全自動：
    - 權限與隱私（SEC、CCH-07～11、CCH-18、CCH-20、ADM-08）用 API 請求直接驗證回應碼與內容；
    - 畫面案例用瀏覽器，並在 375、768、1280 三種寬度各截圖一次存到 ~/uat-run/shots/<案例編號>-<寬度>.png，同時檢查橫向溢出與觸控目標高度；
    - 需要「看畫面判斷」的（排版、文案、顏色、語氣）要自己打開截圖逐張看，不能只看斷言通過。

━━ 3. 執行與記錄 ━━
3.1 依序做：ACC → LRN → CCH → ADM → MKT → SEC → JRN → NFR（S 系列在做完 2.3 後做）。
3.2 每做完一個案例，立刻寫進 ~/uat-run/repo/docs/uat/results/uat-results-《今天日期》.csv（從 docs/uat/uat-results-template.csv 複製）：結果＝通過／失敗／略過／未執行，附實際結果、證據檔名、缺陷編號。做完一個角色就存檔一次，避免中斷後重來。
3.3 失敗的案例先重跑一次排除偶發；仍失敗就寫缺陷單（計畫第 9 節格式）到 docs/uat/results/defects-《日期》.md。
3.4 預期結果與實際程式行為不一致時：先讀程式或文件判斷是「計畫寫錯」還是「程式有缺陷」。兩種都要記，計畫寫錯的放在總結的「計畫勘誤」區。
3.5 K-01～K-05（計畫 8.4）要實測，不是只看文字；結果寫進總結。
3.6 這些案例本機做不到，標「未執行」並寫原因，其他全部要跑：
    - 需要真人或外部資源：ACC-06、ACC-08、ACC-12 的 LINE 與 Google 部分、LRN-19、MKT-05、ADM-16、ACC-03／05 的收信確認。
    - 只有正式站才有：S-01、SEC-05 的 Secure 旗標、SEC-06（CSP）、SEC-07（Service Worker）、LRN-17、JRN-04、ADM-12 的真實 IP、NFR-10。→ 這些改在第 4 節做。
    - 本機沒有 SMTP：信件內容無法看，但「誰會被提醒、冷卻、次數」用 API 回應驗證，信件文案那部分標未執行。
    - 本機沒有 OpenRouter 金鑰：LRN-13、CCH-23 只驗證失敗路徑（503 與學員看到的訊息），成功路徑標未執行。
    - 需要等很久的（365 天清理、30／60 天追蹤）：改用既有單元測試當證據，註明「以測試代驗」。

━━ 4. 正式站唯讀檢查（只在我貼上帳號並說可以測的時候做）━━
我會另外在對話裡給你一組測試帳號密碼：《由 CJ哥 在對話中提供：管理員、教練、學員各一個，或只有其中幾個》。
- 密碼只用來在登入表單輸入，**不寫進任何檔案、指令列、日誌、結果、缺陷單、截圖**；截圖前確認沒有拍到密碼欄；用完就當作忘記。
- 只做唯讀與不留資料的檢查：S-01、ACC-01、ACC-09（只看是否出現重新同意頁，不要替真實使用者勾選）、SEC-01～07、SEC-12、ADM-01、ADM-12（只看，不按「測試連線」以外的按鈕）、NFR-01、NFR-10。
- **不要**在正式站：建班、封存、停用、改角色、寄提醒、匯入、刪除、送出任何作答、對外寄信、開啟營運員功能。
- 如果我沒給帳號，第 4 節全部標「未執行：未提供正式站帳號」。

━━ 5. 規則（務必遵守）━━
- 看到疑似資料洩漏（不該看的人名、分數、評分者身分、別班資料）：立刻停止該情境，截圖（遮個資），標 S1，立刻在對話裡告訴我，再繼續其他案例。
- 不要詢問我「要不要繼續」。除了缺帳號、環境起不來、發現 S1 這三種情況，全程自己做完。
- 不要修改 repo 內任何程式碼；你寫的腳本放在 ~/uat-run/scratch；結果檔只放 docs/uat/results/。
- 不要把任何密碼、金鑰、驗證碼寫進檔案或對話。

━━ 6. 完成後 ━━
產出 docs/uat/results/uat-summary-《日期》.md，並在對話裡回報（我會原樣貼回給另一個 Claude 排下一輪優化）：
1. 版本（commit）、日期、環境（本機種子站／正式站唯讀）。
2. 數字：P0、P1、P2 各自的 通過／失敗／略過／未執行 數量；整輪是否通過（P0 全過；隱私或權限類有失敗＝未通過）。
3. S1、S2 缺陷逐筆列出（編號、案例、一句話重現、證據檔名）。
4. S3、S4 缺陷表格。
5. 計畫勘誤（計畫寫的和程式實際行為不同，但程式其實是對的）。
6. 未執行項目與原因。
7. 觀察與建議（不是缺陷但值得改的）。
8. 結果檔、缺陷檔、截圖資料夾的完整路徑。
```

## 備註（給你自己，不用貼）

- **環境需求**：Node ≥ 22、能執行終端機指令與開瀏覽器的 Claude Desktop；磁碟約 1–2 GB（含 Chromium）。第一次跑約 20–40 分鐘，全部做完視機器而定，預估 1.5–3 小時。
- **正式站帳號**：只有第 4 節需要。建議給 3 個測試帳號（管理員、教練、學員）；若管理員帳號有兩步驟驗證，測試員會停在登入，請告訴它略過 ADM 項目，或先暫時用沒有 2FA 的測試管理員。不要給真實管理員。
- **結果怎麼帶回來**：把測試員最後的回報原樣貼給我（或貼 `uat-summary-*.md`），我依嚴重度整理下一輪優化清單。
- **為什麼不讓它 push**：測試期間不改 repo，結果只留在本機；我們看過清單再決定哪些要進版控。
