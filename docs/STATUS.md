# 目前狀態

> 每次部署或回報都要更新這份。規格、待辦、決策只在 repo 維護：待辦看 [BACKLOG.md](BACKLOG.md)、決策看 [DECISIONS.md](DECISIONS.md)、工單看 `docs/workorders/`。
> 最後更新：2026-12-25

## 正式站

| 項目 | 內容 |
|---|---|
| 網址 | https://assess.rong-rise.com |
| 版本 | `d50de07`，2026-12-25 01:58 UTC 部署（驗證腳本 17 PASS、0 WARN、0 FAIL） |
| 隱私權政策版本 | 2026-12-24.1（律師已確認三段草稿） |
| 下架題庫 | L9D、70 題（2026-12-08），使用它們的班級自動封存 |

## 功能開關

| 開關 | 狀態 | 開啟前要做 |
|---|---|---|
| `COACH_PREP_ENABLED` 教練備課助手 | 關閉（程式預設） | 建議第一個開 |
| `MANAGER_ROLE_ENABLED` 主管角色 | 關閉（程式預設） | 第二個開 |
| `ENGAGEMENT_ENABLED` 敬業度調查 | 關閉（程式預設） | 先套用 Nginx 不留紀錄設定（`ENGAGEMENT_SURVEY.md`） |

主機 `.env` 的實際值還沒有人回報過，用 `docs/uat/UAT_2026-12-26.md` 的 A3 確認。

## 待部署

| commit | 內容 |
|---|---|
| `a1ef0c0`（WO-02） | 只改文件，不影響網站 |
| WO-03（分支最新版） | 下架題庫（L9D、70 題）的題目移出前端與 repo，加建置檢查。**P0，建議儘快部署**：部署前正式站的程式檔仍含原文 |

## 已知問題

| 問題 | 影響 | 追蹤 |
|---|---|---|
| git 歷史與 `gh-pages` 舊提交仍有 L9D 原文（repo 公開） | 會翻歷史的人看得到 | `RETIRE_L9D.md`「風險與提醒」，要不要改寫歷史由 CJ哥 決定 |
| `/company-check` 走登入限流 | 講座現場同一個 Wi-Fi 約 5 人就會被擋 | BACKLOG R08 |
| 360° 他評頁沒有寫教練看得到評分者姓名與分數 | 評分者可能以為對教練也匿名 | BACKLOG M02 |
| npm audit 1 個 moderate（後端 `semver`） | 目前未見可直接利用的路徑，仍應更新 | BACKLOG R09 |
| 偶發 e2e（`focus-visible`、主管分享 1280px） | 只影響 CI，偶爾要重跑 | BACKLOG C07 |

## 需要 CJ哥 做的事

- [ ] 從外網確認「系統狀態」看到的是自己的真實 IP（進行中）
- [ ] 用外部信箱把 `/ai-check` 從頭走到尾（進行中）
- [ ] 確認教練看得到與看不到的範圍（進行中）
- [ ] 依 `docs/uat/UAT_2026-12-26.md` 走查，並確認三個開關的實際值
- [ ] 主機顯示「System restart required」，找離峰時間重開
- [ ] 回覆 [DECISIONS.md](DECISIONS.md) 的 24 項待確認
