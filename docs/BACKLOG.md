# 待辦清單

> 待辦只在這份維護（2026-12-25 起）。做完標「已完成」並附 commit，不要刪。
> 編號沿用來源：「舊#」是原 claude.ai 專案的待辦編號；R、C、M、W 是 2026-12-25 盤點。

## 未完成

| 編號 | 項目 | 類型 | 優先 | 狀態 | 來源 | commit 或文件 |
|---|---|---|---|---|---|---|
| 舊#2 | 企業 AI 成熟度：先邀 3–5 位中小企業主管試測，再校準等級切點與追問規則 | 題庫校準 | P1 | 待做 | 舊專案 | `COMPANY_AI_MATURITY.md` |
| 舊#7 | 領導力羅盤、接班準備度：試測與校準（切分點暫定） | 題庫校準 | P1 | 待做 | 舊專案 | `leadership-new/` |
| 舊#60 | 功能開關：敬業度已開啟（2026-12-31 主機確認）；備課、主管還沒開，建議順序是備課 → 主管 | 上線 | P1 | 待 CJ哥 | 舊專案 | `STATUS.md`、`ENGAGEMENT_SURVEY.md` |
| R08 | 講座現場 `/company-check` 走登入限流，同一 Wi-Fi 約 5 人會卡。M01 之後 `/company-check` 成為預約前要做的一步，影響變大 | 營運風險 | P1 | 已完成（已上線）。登入額度和一般登入分開，每個 IP 15 分鐘 60 次 | 盤點 | `COMPANY_AI_MATURITY.md` |
| R01b | git 歷史與 `gh-pages` 舊提交仍有 L9D／70 題原文，要不要改寫歷史 | 合規／IP | P1 | 待 CJ哥 | WO-03 | `RETIRE_L9D.md` |
| M01 | AI 成熟度收成一條路：`/ai-check` 唯一公開入口 → 預約前做 `/company-check`；官網 25 題下架改導 | 產品決策 | P1 | 執行中。平台內已串好（已上線，文案已核准）；官網另外處理 | 盤點，決策 2026-12-25 | `CAMPAIGN_AI_MATURITY.md` |
| W08 | 正式站部署改用 `deploy-vps.yml`（GitHub 核准），不再手動 SSH | 維運 | P1 | 待 CJ哥（流程檔已寫好，尚未設定金鑰與核准人） | 盤點 | `AUTO_DEPLOY.md` |
| W09 | 建 staging 環境做 UAT（需 CJ哥 在主機設定） | 維運 | P1 | 待 CJ哥 | 盤點 | |
| 舊#61 | 客戶專案經理（窗口）：M1 看進度與催辦、M2 名單與指派主管、M3 彙總報告都已完成，兩個開關已開啟（2026-12-31） | 新功能 | P2 | 政策 2026-12-31.1 與程式已上線（`9fc9da2`）；測試班滿 3 天後驗收，再開放正式班 | 需求單 v2 2026-12-30；M2、M3 於 2026-12-31 指示繼續 | `CLIENT_PM_ROLE.md`、`POLICY_CHANGES_2026-12.md` |
| 舊#8 | repo 整理：正式程式在功能分支、預設分支是旅遊 App、repo 名叫 TEST | 維運 | P2 | 待做 | 舊專案 | |
| 舊#9 | CLAUDE.md 瘦身，目標 10KB（目前約 13KB） | 文件 | P2 | 待做 | 舊專案 | |
| 舊#37 | 觸控目標小於 44px、select 字級小於 16px | 體驗 | P2 | 已完成（已上線）。2026-12-25 在 390px 重新量過 43 個畫面：按鈕、勾選列至少 44px，欄位字級至少 16px | 舊專案 | `src/index.css`、`e2e/touch-targets.spec.js`、`npm run audit:mobile` |
| 舊#53 | 教練／主管「發展他人」AI 對練：先用提示詞試跑，不開發 | 探索 | P2 | 待做 | 舊專案 | |
| 舊#54 | 會談逐字稿 → AI 回饋：先用提示詞試跑，不開發 | 探索 | P2 | 待做 | 舊專案 | |
| R07 | 隱私權政策個資聯絡信箱是個人 Gmail，改成公司信箱（改之前先問 CJ哥） | 合規 | P2 | 待 CJ哥 | 盤點 | `src/survey/legal/policy.js` |
| R09 | npm audit 1 個 moderate（後端 `semver`，7.8.5 以下，ReDoS） | 資安 | P2 | 已完成（已上線）。`semver` 升到 7.8.6 | 盤點 | `server/package-lock.json` |
| C05 | 政策版本升版太頻繁，改為集中、每月最多一次 | 流程 | P2 | 待做 | 盤點 | `PRIVACY_COMPLIANCE.md` |
| C06 | docs 40 多份重疊，整併並移到 archive | 文件 | P2 | 待做 | 盤點 | |
| C07 | 偶發 e2e：`focus-visible.spec.js`、主管分享 1280px | 測試 | P2 | 已修好（已上線）。根因：主管邀請連結的限流把成功的查詢也算進去（同一 IP 每分鐘 30 次），同公司多位主管一起點信也會被擋；改成只算失敗。另修學員連續勾兩份分享時畫面可能顯示錯；焦點測試改成會重試的檢查（重跑 60 次未再失敗，原因未確認） | 盤點 | `server/src/routes/team.js`、`src/survey/team/MyManagersCard.jsx` |
| R12 | 班級 QR、個人邀請、DISC 對照連結的查詢限流把成功的也算（同一 IP 每分鐘 30 次）：超過 30 人的班一起掃 QR，後面的人看不到班級 | 體驗 | P1 | 已修好（已上線）。只算查不到的次數 | 做 C07 時發現 | `server/src/routes/public.js`、`server/test/join-lookup-limit.test.js` |
| D-22 | 敬業度「有改善」門檻 0.2 分：累積幾場真實資料後校準 | 題庫校準 | P2 | 待做（要先有真實場次） | 決策 2026-12-25 | `ENGAGEMENT_SURVEY.md` |
| M03 | 服務條款與隱私權政策一起改、只升一次版本：拿掉「經贏®」、「診斷聊」改「診斷」、補上活動漏斗的資料流向 | 合規 | P1 | 已併入 `2026-12-29.1`，已上線 | CJ哥 2026-12-25「條款跟隱私權一起改」 | `POLICY_DRAFT_2026-12-25.md` |
| M02 | 360° 評分邀請頁要清楚寫「本班教練看得到評分者姓名與分數（羅盤除外）」 | 隱私 | P2 | 已完成（已上線）。開始評分前與選對象頁都寫明；羅盤維持自己的說明 | 盤點 | `src/survey/components/RaterPrivacyNote.jsx` |
| WO-05 | 匿名組織調查通用化＋職場不法侵害風險健檢（員工版、主管版） | 新評量 | P1 | 程式完成，在 `claude/wo-05-wpv`，未合併、未部署。待：律師看政策草稿、輸入情境答案 | 工單 | `work-orders/WO-05-07.md`、`WPV_SURVEY.md` |
| WO-05b | 職場健檢與主管自評的切點校準（累積 150 份以上） | 題庫校準 | P2 | 待做（要先有真實資料） | WO-05 | `WPV_SURVEY.md` |
| WO-06 | 團隊心理安全感盤點（成員匿名版、主管記名版） | 新評量 | P2 | 程式完成，在 `claude/wo-06-psysafe`（接在 WO-05 之後），未合併、未部署。待：律師看政策草稿 | 工單 | `work-orders/WO-05-07.md`、`PSYSAFE_SURVEY.md` |
| WO-07 | 個人 AI 應用力自評＋公司與員工對照報告 | 新評量 | P1 | 程式完成，在 `claude/wo-07-ai-literacy`，未合併、未部署。待：律師看政策草稿 | 工單 | `work-orders/WO-05-07.md`、`AI_INDIVIDUAL.md` |
| WO-07b | 個人 AI 應用力自評的等級切點校準 | 題庫校準 | P2 | 待做（要先有真實資料） | WO-07 | `AI_INDIVIDUAL.md` |
| WO-08 | 發展計畫：主管對單一目標寫評語、學員回覆 | 功能 | P2 | 程式完成，在 `claude/plan-goal-comments`（接在整合分支之後），未合併、未部署。D-29 已核可 | CJ哥 2026-12-27 | `MANAGER_ROLE.md` 第 7 節 |
| R11 | 班級評量不支援 360° 時，首頁與導覽列仍提醒「還有 N 位同事等你評分」 | 體驗 | P2 | 已完成（已上線）。羅盤改看還沒填的邀請 | 做 WO-07 時發現 | `src/survey/utils/pendingRatings.js` |

## 已完成

| 編號 | 項目 | 優先 | 狀態 | 來源 | commit 或文件 |
|---|---|---|---|---|---|
| 舊#4 | 正式站 Service Worker 註冊失敗 | P1 | 已完成。CJ哥 2026-12-20 確認註冊成功；每次部署的驗證腳本都會檢查 | 舊專案 | `7f7c5bc` |
| 舊#5 | CSP 從 Report-Only 改強制 | P2 | 已完成（repo 設定檔）。部署不會自動更新 Nginx，主機是否生效用 `curl -sI https://assess.rong-rise.com/ \| grep -i content-security` 看標頭有沒有 `Report-Only` | 舊專案 | `babc708` |
| 舊#44 | e2e `class-timeline-header` 單獨跑失敗（DEF-012） | P2 | 已完成。原因是版面晚到把時間軸推走，不是斷言太緊 | 舊專案 | `393509e` |
| R05 | `/ai-check` 每 IP 送出限流 | P1 | 已完成，預設 60 次／15 分鐘，可用 `CAMPAIGN_SUBMIT_LIMIT` 調整 | 盤點 | `d50de07` |
| R01 | 下架題庫（L9D、70 題）題目打包在前端；規格書在 repo | P0 | 已完成（已上線）。前端與 repo 都已移除，建置會檢查 | 盤點 | `workorders/WO-03.md`、`RETIRE_L9D.md` |
| D-13 | 寫追蹤紀錄的地方說明「換主管後，新主管看得到這些紀錄」 | P2 | 已完成（已上線） | 決策 2026-12-25 | `MANAGER_ROLE.md` |
| D-21 | 敬業度可對全體再寄一次不含連結的提醒 | P2 | 已完成（已上線） | 決策 2026-12-25 | `ENGAGEMENT_SURVEY.md` |
| R10 | 寄信失敗紀錄沒有 `id`，第二筆起整個資料庫存檔失敗 | P0 | 已完成（已上線）。`8d3d21c`（2026-12-20）引入 | 做 D-21 時發現 | `server/test/mail-failure-persist.test.js` |
| WO-04 | 題庫依類別分組（AI 相關、管理職能、性格與性向、組織與團隊） | P2 | 已完成（12/29 之後部署） | CJ哥 2026-12-25 | `workorders/WO-04.md` |
| WO-04b | 兩份已下架題庫從所有介面隱藏（資料保留，旗標可還原） | P1 | 已完成（已上線） | CJ哥 2026-12-25 | `workorders/WO-04.md`；服務條款的文字未改，等 CJ哥 決定 |
