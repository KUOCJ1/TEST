# 待辦清單

> 待辦只在這份維護（2026-12-25 起）。做完標「已完成」並附 commit，不要刪。
> 編號沿用來源：「舊#」是原 claude.ai 專案的待辦編號；R、C、M、W 是 2026-12-25 盤點。

## 未完成

| 編號 | 項目 | 類型 | 優先 | 狀態 | 來源 | commit 或文件 |
|---|---|---|---|---|---|---|
| 舊#2 | 企業 AI 成熟度：先邀 3–5 位中小企業主管試測，再校準等級切點與追問規則 | 題庫校準 | P1 | 待做 | 舊專案 | `COMPANY_AI_MATURITY.md` |
| 舊#7 | 領導力羅盤、接班準備度：試測與校準（切分點暫定） | 題庫校準 | P1 | 待做 | 舊專案 | `leadership-new/` |
| 舊#60 | 三個開關開啟順序：備課 → 主管 → 敬業度（敬業度需先套 Nginx 不留紀錄） | 上線 | P1 | 待 CJ哥 | 舊專案 | `STATUS.md`、`ENGAGEMENT_SURVEY.md` |
| R08 | 講座現場 `/company-check` 走登入限流，同一 Wi-Fi 約 5 人會卡。M01 之後 `/company-check` 成為預約前要做的一步，影響變大 | 營運風險 | P1 | 待做 | 盤點 | `COMPANY_AI_MATURITY.md` |
| R01b | git 歷史與 `gh-pages` 舊提交仍有 L9D／70 題原文，要不要改寫歷史 | 合規／IP | P1 | 待 CJ哥 | WO-03 | `RETIRE_L9D.md` |
| M01 | AI 成熟度收成一條路：`/ai-check` 唯一公開入口 → 預約前做 `/company-check`；官網 25 題下架改導 | 產品決策 | P1 | 執行中。平台內已串好（待部署，文案已核准）；官網另外處理 | 盤點，決策 2026-12-25 | `CAMPAIGN_AI_MATURITY.md` |
| W08 | 正式站部署改用 `deploy-vps.yml`（GitHub 核准），不再手動 SSH | 維運 | P1 | 待 CJ哥（流程檔已寫好，尚未設定金鑰與核准人） | 盤點 | `AUTO_DEPLOY.md` |
| W09 | 建 staging 環境做 UAT（需 CJ哥 在主機設定） | 維運 | P1 | 待 CJ哥 | 盤點 | |
| 舊#8 | repo 整理：正式程式在功能分支、預設分支是旅遊 App、repo 名叫 TEST | 維運 | P2 | 待做 | 舊專案 | |
| 舊#9 | CLAUDE.md 瘦身，目標 10KB（目前約 13KB） | 文件 | P2 | 待做 | 舊專案 | |
| 舊#37 | 觸控目標小於 44px、select 字級小於 16px | 體驗 | P2 | 部分完成（全站沒有重新量過） | 舊專案 | `cc3a42f`、`c3beeab`、`0d45ded` |
| 舊#53 | 教練／主管「發展他人」AI 對練：先用提示詞試跑，不開發 | 探索 | P2 | 待做 | 舊專案 | |
| 舊#54 | 會談逐字稿 → AI 回饋：先用提示詞試跑，不開發 | 探索 | P2 | 待做 | 舊專案 | |
| R07 | 隱私權政策個資聯絡信箱是個人 Gmail，改成公司信箱（改之前先問 CJ哥） | 合規 | P2 | 待 CJ哥 | 盤點 | `src/survey/legal/policy.js` |
| R09 | npm audit 1 個 moderate（後端 `semver`，7.8.5 以下，ReDoS） | 資安 | P2 | 待做 | 盤點 | |
| C05 | 政策版本升版太頻繁，改為集中、每月最多一次 | 流程 | P2 | 待做 | 盤點 | `PRIVACY_COMPLIANCE.md` |
| C06 | docs 40 多份重疊，整併並移到 archive | 文件 | P2 | 待做 | 盤點 | |
| C07 | 偶發 e2e：`focus-visible.spec.js`、主管分享 1280px | 測試 | P2 | 待做 | 盤點 | |
| D-22 | 敬業度「有改善」門檻 0.2 分：累積幾場真實資料後校準 | 題庫校準 | P2 | 待做（要先有真實場次） | 決策 2026-12-25 | `ENGAGEMENT_SURVEY.md` |
| M03 | 隱私權政策第三條「免費線上診斷聊」改成「免費線上診斷」（網頁與信件已改），等下次政策改版一起改，不為此單獨升版 | 文案 | P2 | 待做 | 決策 2026-12-25 | `src/survey/legal/policy.js` |
| M02 | 360° 評分邀請頁要清楚寫「本班教練看得到評分者姓名與分數（羅盤除外）」 | 隱私 | P2 | 待做。已查（2026-12-25）：**目前沒有寫**，一般題庫的他評頁只寫「依匿名規則呈現給被評者」；只有羅盤有匿名說明 | 盤點 | `src/survey/SurveyApp.jsx` |

## 已完成

| 編號 | 項目 | 優先 | 狀態 | 來源 | commit 或文件 |
|---|---|---|---|---|---|
| 舊#4 | 正式站 Service Worker 註冊失敗 | P1 | 已完成。CJ哥 2026-12-20 確認註冊成功；每次部署的驗證腳本都會檢查 | 舊專案 | `7f7c5bc` |
| 舊#5 | CSP 從 Report-Only 改強制 | P2 | 已完成（repo 設定檔）。部署不會自動更新 Nginx，主機是否生效用 `curl -sI https://assess.rong-rise.com/ \| grep -i content-security` 看標頭有沒有 `Report-Only` | 舊專案 | `babc708` |
| 舊#44 | e2e `class-timeline-header` 單獨跑失敗（DEF-012） | P2 | 已完成。原因是版面晚到把時間軸推走，不是斷言太緊 | 舊專案 | `393509e` |
| R05 | `/ai-check` 每 IP 送出限流 | P1 | 已完成，預設 60 次／15 分鐘，可用 `CAMPAIGN_SUBMIT_LIMIT` 調整 | 盤點 | `d50de07` |
| R01 | 下架題庫（L9D、70 題）題目打包在前端；規格書在 repo | P0 | 已完成（待部署）。前端與 repo 都已移除，建置會檢查 | 盤點 | `workorders/WO-03.md`、`RETIRE_L9D.md` |
| D-13 | 寫追蹤紀錄的地方說明「換主管後，新主管看得到這些紀錄」 | P2 | 已完成（待部署） | 決策 2026-12-25 | `MANAGER_ROLE.md` |
| D-21 | 敬業度可對全體再寄一次不含連結的提醒 | P2 | 已完成（待部署） | 決策 2026-12-25 | `ENGAGEMENT_SURVEY.md` |
| R10 | 寄信失敗紀錄沒有 `id`，第二筆起整個資料庫存檔失敗 | P0 | 已完成（待部署）。`8d3d21c`（2026-12-20）引入 | 做 D-21 時發現 | `server/test/mail-failure-persist.test.js` |
