# LINE 提醒啟用步驟

學員提醒除了 Email，可以改走 LINE 官方帳號。程式已經完成（`server/src/lib/line.js`、`routes/line.js`），
只要完成下面三件事就會自動啟用；沒設定時整個功能（含個人設定的 LINE 卡片）不會出現。

> 隱私權政策已在 `POLICY_VERSION 2026-12-05.1` 加入 LINE（蒐集的識別碼、第三方、傳送內容、保存與解除）。
> **部署這一版之後，每位用戶下次登入都會看到「政策更新，請重新同意」的畫面**，建議選沒有進行中班級的時段，
> 並先跟學員說明。

## 1. 在 LINE 開發者後台建立 Messaging API 頻道

1. 登入 LINE Developers Console（需要 LINE 帳號），建立 **Provider**（建議用「榕耀」）。
2. 在 Provider 底下建立 **Messaging API channel**，名稱建議「榕光評測」。
3. 在頻道的 **Messaging API** 分頁：
   - 取得 **Channel access token（long-lived）**。
   - **Webhook URL** 填：`https://assess.rong-rise.com/api/line/webhook`，按 Verify，並打開 **Use webhook**。
   - 關閉 **Auto-reply messages** 與 **Greeting messages**（避免和平台自己的回覆重複）。
4. 在 **Basic settings** 取得 **Channel secret**。
5. 學員要加官方帳號為好友才能綁定：把官方帳號的 QR Code／加好友連結放在「個人設定 → LINE 提醒」旁邊的說明或課堂簡報裡。

> Channel access token 與 Channel secret 是密鑰：**只放在 VPS 的 `server/.env`**，不要貼在聊天、commit 或文件裡。

## 2. 在 VPS 設定環境變數並重啟

```bash
sudo nano /opt/ai-assessment/server/.env     # 加入下面兩行（值填 LINE 後台取得的）
# LINE_CHANNEL_ACCESS_TOKEN=...
# LINE_CHANNEL_SECRET=...
sudo systemctl restart ai-assessment-api
curl -s localhost:3101/api/health
```

Nginx 要讓 `/api/line/webhook` 走到後端（本站既有的 `/api` 反向代理已涵蓋，不用另外設定）。

### 先確認 webhook 能被 LINE 打到（最常卡關的一步）

- 在 LINE 後台按 Webhook 旁的 **Verify**，要顯示 Success。
- 如果你的網域經過 **Cloudflare 代理（橘色雲朵）**，WAF／Bot Fight Mode 可能擋掉 LINE 的請求：
  到 Cloudflare 的 Security → WAF，針對路徑 `/api/line/webhook` 建一條 Skip（或 Allow）規則，再按一次 Verify。
- Verify 失敗時先在 VPS 看 `sudo journalctl -u ai-assessment-api -n 30`：完全沒有紀錄＝請求在 Cloudflare／Traefik 就被擋了；
  有紀錄但 401＝Channel secret 填錯。

## 3. 驗收

1. 用自己的帳號登入 → 個人設定 → 出現「LINE 提醒」卡片 → 按「產生綁定碼」。
2. 用手機 LINE 把 8 碼綁定碼傳給官方帳號 → 收到「綁定完成」回覆；網頁按「我已傳送」，卡片變成「已綁定」。
3. 之後的自動提醒會傳到 LINE；每位學員每週最多 1 則。解除綁定在同一張卡片。
4. 封鎖官方帳號 → 下一次提醒時系統會改寄 Email 並自動解除綁定。

## 上線後（建議）

- `bash deploy/verify.sh` 會檢查 LINE 兩個設定值是否齊全（不會印出值）。
- 把官方帳號的加好友連結放進課堂簡報與開班通知：學員要先加好友，才能傳綁定碼。
- 監控與事故處理見 `docs/MONITORING.md`。

## 維運備註

- 綁定碼 10 分鐘有效、一次性；webhook 以 `X-Line-Signature` 驗簽，驗不過回 401。
- LINE 免費方案每月推播則數有上限（依 LINE 方案而定）。學員人數多時先估算：每人每週最多 1 則。
- 要停用：把 `.env` 的兩個值刪掉再重啟，功能與卡片會自動消失，既有綁定的 userId 保留在帳號上但不會再使用。
- 隱私：帳號刪除、解除綁定都會刪除 LINE userId（見 `lib/accountDeletion.js`、`routes/line.js`）。
