# 匿名組織調查（通用機制）

> 同一套匿名機制，多種調查。敬業度見 `ENGAGEMENT_SURVEY.md`，職場不法侵害風險健檢見 `WPV_SURVEY.md`，團隊心理安全感盤點見 `PSYSAFE_SURVEY.md`。
> 匿名設計（名單、連結、答案沒有共同欄位；門檻 5；互補遮蔽；截止收斂；名單要管理員核准）寫在 `ENGAGEMENT_SURVEY.md` 第 1、2 節，所有種類共用，這裡不重複。

## 1. 種類

| `surveyType` | 名稱 | 開關（預設都關） | 題庫 | 規則 |
|---|---|---|---|---|
| `engagement` | 敬業度調查 | `ENGAGEMENT_ENABLED` | `lib/engagementBank.js` | `ENGAGEMENT_SURVEY.md` |
| `wpv` | 職場不法侵害風險健檢 | `WPV_ENABLED` | `lib/wpvBank.js` | `WPV_SURVEY.md` |
| `psysafe` | 團隊心理安全感盤點 | `PSYSAFE_ENABLED` | `lib/psysafeBank.js` | `PSYSAFE_SURVEY.md` |

- 種類清單只在 `server/src/lib/surveyTypes.js`（前端名稱在 `src/survey/engagement/surveyKinds.js`）。
- 沒有 `surveyType` 的舊場次一律當敬業度，資料不轉換。
- 每一種的開關、題庫版本、管理員核可、報告各自獨立。沒開的種類，場次、作答、題庫、報告一律 404。
- 複測只能接同一種調查。

## 2. 路由選擇：沿用 `/api/engagement/*`，加 `surveyType`

不改名，理由：

1. Nginx 已對 `/api/engagement/answer` 關閉連線紀錄（`deploy/nginx/` 兩份設定）。沿用同一個路徑，新的調查自動受保護；改名就要主機先改設定，漏改時 IP 與作答時間會留在日誌。
2. 敬業度已寄出的連結與既有測試不用動。
3. 權限、名單核准、匿名檢查只有一份程式，不會改了一邊漏了另一邊。

代價：路徑名稱看起來只像敬業度。用這份文件說明，畫面上不會出現路徑。

清單與題庫用 `?surveyType=` 指定（不給就是敬業度）；建立場次時放在內容裡；其餘端點從場次本身判斷，不接受呼叫端指定。

## 3. 新增一種調查要做的事

1. `surveyTypes.js` 加種類、開關與最低受邀人數；題庫另開一個檔，升版規則相同。
2. 報告只從 `buildReport` 出去，專屬段落放自己的純邏輯檔（例如 `lib/wpv.js`）。
3. 需要額外累計時，先想清楚能不能和其他累計相減，再決定存在哪一層；截止收斂（`finalizeSurvey`）要一起處理。
4. 填答頁、報告、客戶版、e2e（375 與 1280）；測試要證明其他種類行為不變。
