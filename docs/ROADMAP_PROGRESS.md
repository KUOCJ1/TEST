# 2026-12-24 總指令進度

> 原文：`docs/ROADMAP_2026-12.md`。換對話接手時：先讀原文與本檔，從第一個未完成的 Sprint 接著做。
> 每個 Sprint 都要：先寫失敗的測試 → 實作 → 前後端測試、lint、build、e2e → 用非授權帳號實打 API 自審 → commit、push、CI 綠燈 → 更新本檔。
> 開關：`COACH_PREP_ENABLED`、`MANAGER_ROLE_ENABLED`，預設關閉。政策版本等全部做完、律師看過、CJ哥 下令才升。

| Sprint | 狀態 | commit | 測試 |
|---|---|---|---|
| S0 盤點與收尾 | 完成 | 見 git log「S0」 | 前端 1336、後端 778、e2e 128 |
| S1 學習發展方式可選 | 未開始 | | |
| S2 教練備課助手 | 未開始 | | |
| S3 主管角色 | 未開始 | | |
| S4 個人發展計畫 IDP | 未開始 | | |
| S5 提醒與教練端 | 未開始 | | |
| S6 敬業度調查設計說明 | 未開始 | | |

## S0 盤點結果

| 項目 | 結果 | 依據 |
|---|---|---|
| Sprint A（A1–A7） | 已完成 | 00b54a7、a65c9af、4463df6、43a13e1、5fd33d4、3e8b64e、d408084 |
| Sprint B（B1–B4） | 已完成 | 892201f、183e464、143b378 |
| Sprint C（C1–C3） | 已完成 | b9d02ec、e2ca0e0、9629924、c3b58d0、d99f586 |
| Sprint D（D1–D5） | 已完成 | 039d048、8d3d21c、c5a78dc、f66d461 |
| Sprint E（E1–E6） | 已完成；總開關預設關閉 | 1b92b3e、e5c984a、13de496 |
| C+ 班級非受測帳號 | 已完成 | 2cf4fd8；`server/test/learners-x2.test.js` |
| C+ 新版本提示 | 已完成 | ac46991；`e2e/update-banner.spec.js` |
| C+ 政策清單 | 已完成 | `docs/POLICY_CHANGES_2026-12.md` |
| **C+ 題庫版本混算** | **原本未做，本次補上** | `utils/comparable.js`、`lib/comparable.js`；`item-version.test.js` |
| 評他人後「我的分析」誤用他評 | 已修 | 93d1e70；`own-submissions.test.jsx` |
| 複測信沒略過下架評量 | 已修 | 8257e7d；`notifications.test.js` |
| 教練端列印把個別分數帶進客戶版 | 已修 | 7c9b322、39c2ba9；`privacy-threshold.test.jsx` |
| CLAUDE.md 教練可見範圍 | 一致 | 「教練與管理員可見範圍（2026-12-21 決策）」與 `routes/submissions.js` 的 ratee 端點相符 |
| `/company-check` 資料進刪除／下載／清理 | 已完成 | 1a6949a；`entry-link.test.js` |
| **提醒紀錄沒有存檔（盤點時發現）** | **已修** | `reminderLog` 不在資料庫集合清單，每次重啟「每人每週 1 則」歸零，可能重複寄信；`collections-persist.test.js` 會檢查所有集合 |

需人工：Service Worker 與 CSP 的主機指令 CJ哥 已於 12/20、12/23 跑完，**沒有剩下的主機指令**；主機仍待重新開機（系統更新）。
