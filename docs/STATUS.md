# 目前狀態

> 每次部署或回報都要更新這份。規格、待辦、決策只在 repo 維護：待辦看 [BACKLOG.md](BACKLOG.md)、決策看 [DECISIONS.md](DECISIONS.md)、工單看 `docs/workorders/`。
> 最後更新：2026-12-31

## 正式站

| 項目 | 內容 |
|---|---|
| 網址 | https://assess.rong-rise.com |
| 版本 | `9fc9da2`，2026-12-31 部署（CJ哥 回報部署完成、沒有問題）。前一版是 `f5facbd`（同日 14:13 UTC） |
| 隱私權政策版本 | 2026-12-31.1（已上線，所有人重新同意一次） |
| 下架題庫 | L9D、70 題（2026-12-08），使用它們的班級自動封存 |

## 功能開關

| 開關 | 狀態 | 開啟前要做 |
|---|---|---|
| `COACH_PREP_ENABLED` 教練備課助手 | 關閉（程式預設） | 建議第一個開 |
| `MANAGER_ROLE_ENABLED` 主管角色 | **開啟**（CJ哥 2026-12-31 回報） | 要教練逐位指派才生效；先用測試班驗收，正式班指派前先告訴學員主管看得到什麼 |
| `ENGAGEMENT_ENABLED` 敬業度調查 | **開啟**（2026-12-31 主機確認） | Nginx 作答端點不留紀錄已套用；Traefik 啟動參數、環境變數與常見設定檔都沒有開連線紀錄 |
| `WPV_ENABLED` 職場不法侵害風險健檢 | 關閉（程式預設；WO-05，程式已部署） | 律師確認政策草稿並升版、套用 Nginx 不留紀錄設定、核可題庫（`WPV_SURVEY.md`） |
| `PSYSAFE_ENABLED` 團隊心理安全感盤點 | 關閉（程式預設；WO-06，程式已部署） | 律師確認政策草稿並升版、套用 Nginx 不留紀錄設定、核可題庫（`PSYSAFE_SURVEY.md`） |
| `CLIENT_PM_ENABLED` 客戶窗口 | **開啟**（CJ哥 2026-12-31 回報，測試班信件都有收到） | 滿 3 天後用測試班確認窗口看得到名單、催辦信寄得出去；正式班開放前和客戶書面約定用途 |
| `CLIENT_PM_MANAGE_ENABLED` 窗口管理名單、指派主管、彙總報告 | **開啟**（CJ哥 2026-12-31 回報） | 要教練逐班授權、逐班發布才生效；測試班驗收（UAT CPM-7～11）通過前不授權正式班 |

2026-12-31 部署 `f5facbd` 前在主機查過 `.env`：當時只有 `ENGAGEMENT_ENABLED=true`；之後開啟了 `CLIENT_PM_ENABLED`、`CLIENT_PM_MANAGE_ENABLED` 與 `MANAGER_ROLE_ENABLED`。

## 待部署

目前沒有。先前列的項目都已隨 `7216cf9`、`f5facbd` 與 `9fc9da2` 上線。

## 已知問題

| 問題 | 影響 | 追蹤 |
|---|---|---|
| git 歷史與 `gh-pages` 舊提交仍有 L9D 原文（repo 公開） | 會翻歷史的人看得到 | `RETIRE_L9D.md`「風險與提醒」，要不要改寫歷史由 CJ哥 決定 |
| `/company-check` 走登入限流 | 講座現場同一個 Wi-Fi 約 5 人就會被擋。已修好，已上線 | BACKLOG R08 |
| 360° 他評頁沒有寫教練看得到評分者姓名與分數 | 評分者可能以為對教練也匿名。已修好，已上線 | BACKLOG M02 |
| npm audit 1 個 moderate（後端 `semver`） | 已升到 7.8.6，已上線 | BACKLOG R09 |
| 偶發 e2e（`focus-visible`、主管分享 1280px） | 主管分享的根因是邀請連結限流，已修好、已上線；焦點測試再觀察 | BACKLOG C07 |

## 需要 CJ哥 做的事

- [ ] 從外網確認「系統狀態」看到的是自己的真實 IP（進行中）
- [ ] 用外部信箱把 `/ai-check` 從頭走到尾（進行中）
- [ ] 確認教練看得到與看不到的範圍（進行中）
- [ ] 依 `docs/uat/UAT_2026-12-26.md` 走查，並確認三個開關的實際值
- [ ] 主機顯示「System restart required」，找離峰時間重開
- [ ] WO-05：請律師看職場健檢的政策草稿（`POLICY_CHANGES_2026-12.md`）；決定何時輸入情境判讀答案
- [ ] WO-06：請律師看團隊心理安全感盤點的政策草稿（`POLICY_CHANGES_2026-12.md`）
- [ ] WO-07：請律師看個人 AI 應用力自評的政策草稿（`POLICY_CHANGES_2026-12.md`）；題庫預設停用，未合併、未部署
- [x] 回覆 [DECISIONS.md](DECISIONS.md) 的 24 項待確認（2026-12-25 全部定案）
