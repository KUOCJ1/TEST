# 2026-12-24 總指令進度

> **目前狀態看 [STATUS.md](STATUS.md)**；本檔只保留 2026-12-24 總指令的執行紀錄。
>
> 原文：`docs/ROADMAP_2026-12.md`。換對話接手時：先讀原文與本檔，從第一個未完成的 Sprint 接著做。
> 每個 Sprint 都要：先寫失敗的測試 → 實作 → 前後端測試、lint、build、e2e → 用非授權帳號實打 API 自審 → commit、push、CI 綠燈 → 更新本檔。
> 開關：`COACH_PREP_ENABLED`、`MANAGER_ROLE_ENABLED`、`ENGAGEMENT_ENABLED`，預設關閉。政策版本等全部做完、律師看過、CJ哥 下令才升。

| Sprint | 狀態 | commit | 測試 |
|---|---|---|---|
| S0 盤點與收尾 | 完成 | 869736d | 前端 1336、後端 778、e2e 128 |
| S1 學習發展方式可選 | 完成 | 3f5e35d | 前端 1346、後端 794、e2e 134 |
| S2 教練備課助手 | 完成（開關關閉） | 同上 | 同上 |
| S3 主管角色 | 完成（開關關閉） | 5063b94 | 後端 `manager-role.test.js` 11 項、前端 5 項、e2e 137 |
| S4 個人發展計畫 IDP | 完成（開關關閉） | 7142efc | 後端 `development-plans.test.js` 8 項、前端 3 項、e2e 3 種寬度 |
| S5 提醒與教練端 | 完成（開關關閉） | 同上 | 後端 `plan-reminders.test.js` 9 項；e2e 併入 `development-plan.spec.js` |
| S6a 敬業度調查：匿名施測與彙總 | 完成（開關關閉） | 見 git log「S6a」 | 後端 `engagement.test.js` 24 項、前端 6 項、e2e 3 種寬度 |
| S6b 焦點團體、行動方案、複測比較 | 完成（開關關閉） | 同上 | 同上 |
| 驗收修正（F1–F8） | 完成 | 見 git log「驗收修正」 | 新增後端 15 項、前端 8 項；e2e 併入 `engagement.spec.js`、`development-plan.spec.js` |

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

## S1 學習發展方式

- 規則：`server/src/lib/learningOptions.js`（預設、驗證、依「該筆結果所屬班級」取設定）；前端一律讀 `src/survey/learning/learningContext.js` 的 `useLearning()`，學員端由 `LearningScope` 向 `GET /api/learning-options` 取，教練端用 `learningFromGroup(group)`。
- 班級欄位 `learningOptions`、`materials`（`PUT /api/coach/groups/:id`，封存班 409、稽核 `set_group_learning`）。
- 發展活動沿用 Sprint 45 的 `DevelopmentActivities`，沒有另做一套。
- 測試：`server/test/learning-options.test.js`、`src/test/learning-options.test.jsx`、`e2e/learning-options.spec.js`（三種寬度）。

## S2 教練備課助手（`COACH_PREP_ENABLED`）

- `POST /api/coach/groups/:id/prep`（`server/src/routes/coachPrep.js`）；提示詞、送出欄位白名單、草稿檢查在 `server/src/lib/coachPrep.js`。開關在 `server/src/lib/features.js`，前端用 `useFeatures()`（`GET /api/features`）。
- 每日上限與小幫手共用（`lib/aiQuota.js`）。草稿不存伺服器；建立會談時可一起存成 `coachNotes`。
- 尚未用正式金鑰實際呼叫過模型（這個環境沒有金鑰）；啟用後要由教練實測草稿品質。
- 測試：`server/test/coach-prep.test.js`、`src/test/coach-prep.test.jsx`、`e2e/coach-prep.spec.js`（AI 回應用假資料）。

## S3 主管角色（`MANAGER_ROLE_ENABLED`）

- 規格 `docs/MANAGER_ROLE.md`。關係判斷只有一處：`server/src/lib/managers.js` 的 `activeRelation`；摘要白名單在 `lib/managerSummary.js`；端點在 `routes/team.js`。
- 前端 `src/survey/team/`、教練端 `coach/ManagersPanel.jsx`。主管邀請連結是 `/?manager=碼`，登入後先看保密聲明。
- 自審：以主管、別的主管、同班學員、別班教練實打 13 個既有端點與新端點，回應不含部屬 id、Email、逐題作答、評語、評分者。

## S4、S5 個人發展計畫與提醒（`MANAGER_ROLE_ENABLED`）

- 規格 `docs/MANAGER_ROLE.md` 第 7、8 節。計畫規則在 `lib/plans.js`，提醒在 `lib/planReminders.js`，排程步驟「發展計畫提醒」在 `server.js`。
- 自審：別的主管、同班學員、教練、學員本人打主管端點都是 404；教練端與主管端回應不含草稿；信件與 LINE 不含計畫內容。
- 尚未實測：真實寄信與 LINE（這個環境沒有設定），啟用後要各寄一次確認。

## S6a、S6b 敬業度調查（`ENGAGEMENT_ENABLED`）

- 設計與規則 `docs/ENGAGEMENT_SURVEY.md`。伺服器：`lib/engagementBank.js`（題庫）、`lib/engagement.js`（匿名、遮蔽、彙總、期限）、`routes/engagement.js`。前端 `src/survey/engagement/`；匿名填答頁 `/engage#代碼`。
- 門檻 5 人（`MIN_ENGAGEMENT`），與其他功能的 3 人分開。結果只從 `buildReport` 出去。
- 自審：別班教練、一般使用者、未登入實打全部端點都拿不到資料；資料庫中名單、連結、答案沒有共同值；500 組隨機單位結構驗證相減推不出 1–4 人。
- 尚未實測：真實寄信（這個環境沒有設定）。

## 個資推估修正（2026-12-24 第二張需求單的單二）

- 需求單共四張：單一、單三、單四在 `dd7c8b6` 已完成；這次補單二（D-05、D-11）。
- 主管端羅盤他評平均改讀 `managerOthersSnapshots`（`server/src/lib/othersSnapshot.js`），規則見 `docs/MANAGER_ROLE.md` 第 4 節；測試 `server/test/manager-others-snapshot.test.js`。
- 備課助手：學員關閉 AI 與「沒有構面分數」回同一個 409 `PREP_UNAVAILABLE`。
- 測試：前端 1368、後端 871、e2e 143 項全過；lint 0、build、機密掃描、手機與桌機走查通過。

## 啟用順序

1. （已完成 2026-12-24）律師確認三段草稿，無修改。
2. （程式已完成，等 CJ哥 部署）`POLICY_VERSION` 升為 `2026-12-24.1`。使用者下次登入重新同意一次。
3. 在 VPS 的 `.env` 先開 `COACH_PREP_ENABLED=true`，教練實測草稿品質。
4. 用測試班走完主管劇本後，再開 `MANAGER_ROLE_ENABLED=true`。
5. 敬業度調查：在主機套用 Nginx 的作答端點不留紀錄 → `ENGAGEMENT_ENABLED=true` → 管理員在「敬業度調查」看過並核可題庫 → 先用 5 位以上同事試填一場。
6. 要停用：改回 `false` 並重啟；資料保留，畫面與 API 消失。

## 最後一輪驗證

- S0–S5：前端 1354、後端 822、e2e 140 項全過；lint 0、build、機密掃描通過。
- S6a、S6b：前端 1360、後端 846、e2e 143 項全過；lint 0、build、機密掃描通過。
- `audit:mobile`、`audit:desktop` 各 43 個畫面，沒有整頁水平溢出。走查腳本原本因「要先填會員資料」跑不起來，已更新。
- `e2e/focus-visible.spec.js` 在其中一輪失敗過一次，重跑與之後的完整驗證都通過；沒有重現出原因，測試沒有改。再出現時要查。
