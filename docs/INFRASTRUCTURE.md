# 正式環境規格與路徑（交接用）

榕光評測（https://assess.rong-rise.com）目前跑在**單一台 VPS** 上，Traefik、Nginx、Node API 與 SQLite 都在同一台機器。
本檔整理環境規格、路徑、埠、服務、設定與備份，供接手維運的工程師對照。完整的架構說明、功能地圖與 SOP 在
[`PLATFORM_MANUAL.md`](PLATFORM_MANUAL.md)（第 11 節「部署架構與維運」、第 14 節「常見維運情境 SOP」）；
首次安裝與部署細節在根目錄 `DEPLOYMENT.md`。**本檔不放任何密碼、金鑰或 `.env` 的值。**

> 資料來源：`CLAUDE.md`、`deploy/` 設定檔與部署驗證輸出，**不是**從 VPS 實際查得。VPS 的作業系統版本、CPU、記憶體、
> 主機商與方案，專案裡沒有紀錄，請接手者補在最下面的「待補資料」。

## 1. 架構

```
使用者 ──HTTPS──> Traefik（host 網路，80/443，Cloudflare DNS challenge 自動簽 TLS）
                    └─> Nginx（127.0.0.1:8090，不對外、不處理 TLS）
                          ├─ /      靜態前端   /var/www/ai-assessment
                          └─ /api   反向代理 → Node API 127.0.0.1:3101
```

- 正式網址：`https://assess.rong-rise.com`；Nginx 也接 `ai.rong-rise.com`（與 Traefik 路由一致）。
- TLS 由 Traefik 負責；Nginx 只處理 HTTP，回報 `X-Forwarded-Proto: https` 讓後端發 Secure cookie。
- **80／443 只給 Traefik**。本機其他站台一律只聽 127.0.0.1 的高埠；不要啟動別的專案宣告發布 80／443 的容器。
- `TRUST_PROXY=2`（Traefik、Nginx 兩層代理）。設太高會讓偽造的 `X-Forwarded-For` 被當真，設太低會讓流量限制全站共用一份額度；
  部署後要從外部網路開「管理後台 → 系統狀態」，確認「伺服器看到的你的 IP」是真實 IP。

## 2. 軟體規格

| 層 | 技術 |
|---|---|
| 前端 | React 19、Vite 8、Tailwind CSS 3；PWA（service worker：`sw.js` ＋ workbox） |
| 後端 | Node.js **≥ 22**（`better-sqlite3` 原生模組要求；Node 20 載入時會 segfault）、Express 4 |
| 資料庫 | SQLite（`better-sqlite3`），WAL 模式；單一檔案，所有集合以 JSON 存在 `records` 表 |
| 認證 | JWT（httpOnly cookie）＋ bcryptjs；教練與管理員可啟用 TOTP 兩步驟驗證 |
| 程序管理 | systemd 服務 `ai-assessment-api` |
| 反向代理 | Traefik（TLS）＋ Nginx（靜態檔與 `/api` 轉發） |
| 測試 | Vitest（前端）、`node --test`（後端）、Playwright（端對端） |

## 3. 路徑

| 用途 | 路徑 |
|---|---|
| 前端原始碼（git clone，checkout 功能分支） | `/opt/ai-assessment/app` |
| 後端程式（`deploy.sh` 用 rsync 同步，`--delete` 但保留 `.env`、`data`、`node_modules`） | `/opt/ai-assessment/server` |
| 後端設定檔（不進版控） | `/opt/ai-assessment/server/.env` |
| 前端靜態檔（`deploy.sh` rsync `dist/`，`--delete`） | `/var/www/ai-assessment` |
| 版本資訊 | `/var/www/ai-assessment/build-info.json`、`/opt/ai-assessment/server/build-info.json` |
| 資料庫 | `/var/lib/ai-assessment/db.json.sqlite3`（擁有者 `www-data`） |
| 舊版遷移前快照（程式不再讀寫，僅供備援參考） | `/var/lib/ai-assessment/db.json` |
| 備份目錄 | `/var/backups/ai-assessment`（`BACKUP_DIR` 可覆寫） |
| systemd unit | `/etc/systemd/system/ai-assessment-api.service`（範本：`deploy/ai-assessment-api.service`） |
| Nginx 站台設定 | `/etc/nginx/sites-available/ai-assessment.conf`，並以捷徑連到 `sites-enabled`（範本：`deploy/nginx/ai-assessment-behind-traefik.conf`） |
| Nginx 錯誤日誌 | `/var/log/nginx/error.log` |
| 後端日誌 | `journalctl -u ai-assessment-api`（systemd journal） |

> `deploy.sh` 只會 `reload` Nginx，**不會**更新 `/etc/nginx/sites-available/` 裡的設定。改了 `deploy/nginx/*.conf`（例如 CSP）
> 要另外套用到 VPS 上並 `sudo nginx -t` 通過再重載。

## 4. 埠

| 服務 | 埠 | 備註 |
|---|---|---|
| Traefik | 80、443 | host 網路模式；對外只有這兩個 |
| Nginx | 127.0.0.1:8090 | 不對外（8080 已被其他服務佔用） |
| Node API | 127.0.0.1:3101 | `PORT=3101`（3001 已被其他服務佔用） |

## 5. 服務與執行身分

- systemd 服務 `ai-assessment-api`：`User=www-data`、`WorkingDirectory=/opt/ai-assessment/server`、
  `EnvironmentFile=/opt/ai-assessment/server/.env`、`ExecStart=/usr/bin/node src/server.js`、`Restart=on-failure`（間隔 3 秒）。
- 安全強化：`NoNewPrivileges=true`、`PrivateTmp=true`、`ProtectSystem=full`，只允許寫入 `/var/lib/ai-assessment`。
- 每小時排程（程式內）：到期帳號永久刪除、過期紀錄清理、自動提醒；告警排程預設每 5 分鐘（`HEALTH_CHECK_INTERVAL_MINUTES`）。

## 6. 後端設定（`.env`，只列鍵名）

| 鍵 | 用途 |
|---|---|
| `JWT_SECRET`、`PORT`、`DB_PATH`、`ADMIN_EMAIL`、`ADMIN_PASSWORD`、`NODE_ENV=production` | 必填；`ADMIN_PASSWORD` 只在資料庫還沒有管理員時用來建立帳號 |
| `TRUST_PROXY` | 本站為 `2` |
| `CAMPAIGN_SUBMIT_LIMIT` | 選填：`/ai-check` 每個 IP 每 15 分鐘可送出幾筆名單，不設是 `60`（見 `CAMPAIGN_AI_MATURITY.md`） |
| `TOTP_ENC_KEY` | 兩步驟驗證密鑰的加密金鑰；沒設才借用 `JWT_SECRET`（之後輪替 `JWT_SECRET` 會讓所有人的 2FA 失效） |
| `SMTP_HOST`／`SMTP_USER`／`SMTP_PASS`（`SMTP_PORT`、`SMTP_FROM`） | 三者齊全才啟用寄信（驗證信、提醒、告警、活動通知、忘記密碼） |
| `OPENROUTER_API_KEY`（`OPENROUTER_MODEL`） | AI 小幫手；失效時學員看到「小幫手暫時無法使用」，原因看「管理後台 → 系統狀態 → AI 服務狀態」與日誌 `[ai-chat]` |
| `GOOGLE_CLIENT_ID` | 設定才顯示「使用 Google 帳號繼續」（公開值，沒有 client secret） |
| `LINE_CHANNEL_ACCESS_TOKEN`、`LINE_CHANNEL_SECRET` | 兩個都有才啟用 LINE 提醒 |
| `CAMPAIGN_BOOKING_URL`、`CAMPAIGN_BOOKING_EMBED_URL`、`CAMPAIGN_NOTIFY_EMAIL`、`CAMPAIGN_WEBHOOK_URL` | 行銷活動 `/ai-check` 與企業評測的預約、通知 |
| `RETIRED_ASSESSMENT_IDS` | 下架的題庫（目前 L9D、八大構面 70 題） |
| `CSP_MODE` | 只在後端自己提供靜態檔時有效；正式站的安全標頭由 Nginx 加 |
| `AUTH_RATE_LIMIT`、`PULSE_INTERVAL_DAYS`、`PROFILE_GATE=off` | **只給 E2E 或緊急維運用，正式環境不要設** |

完整範本：`server/.env.example`。**絕不把 `.env` 的值貼進對話、文件、提交訊息或日誌。** `.env.bak.*` 備份檔含金鑰，留在 VPS 上，不要複製出去。

## 7. 外部服務

| 服務 | 用途 | 說明 |
|---|---|---|
| OpenRouter | AI 小幫手 | 送出評測結果摘要與使用者輸入，不送姓名與 Email；見隱私權政策第五條 |
| 榕耀「第二大腦」`brain.rong-rise.com` | 報告下方延伸閱讀 | 只送主題關鍵字 |
| Google 登入 | 身分驗證 | 只用 openid／email／profile；授權來源只有 `https://assess.rong-rise.com`；說明在 `docs/GOOGLE_LOGIN.md` |
| Google 日曆預約／試算表 | 活動頁預約、名單同步 | 說明在 `docs/CAMPAIGN_AI_MATURITY.md` |
| SMTP 服務商 | 寄信 | 見上表 |
| LINE 官方帳號 | 選用的學習提醒 | 說明在 `docs/LINE_SETUP.md` |
| Cloudflare | DNS（Traefik 用 DNS challenge 簽憑證） | |

## 8. 備份

- `bash deploy/backup.sh`：SQLite 線上備份、完整性驗證、自動清舊檔；已排在 cron（每天凌晨），本機保留 14 份（`KEEP`），
- **備份狀態檔**：`deploy/backup.sh` 每次跑完會寫 `backup-status.json`（放在資料庫同一個資料夾 `/var/lib/ai-assessment/`，權限 644；只有最近備份時間、檔名、本機份數、異地副本結果，不含任何資料庫內容）。管理後台「工作台」的「資料庫備份」卡片讀它：超過 26 小時沒備份或異地上傳失敗是錯誤，沒設定異地副本是提醒，找不到檔案（新版剛部署、還沒跑過備份）顯示「尚無紀錄」。可用 `STATUS_FILE`（腳本）／`BACKUP_STATUS_FILE`（伺服器）覆寫路徑。
  異地加密副本保留 180 天（`OFFSITE_KEEP_DAYS`）。`deploy.sh` 每次部署前也會先備份，備份失敗就中止部署。
- **不要直接 `cp` 資料庫檔案**：WAL 模式下服務執行中複製主檔，可能漏掉尚未寫入主檔的內容。
- 還原演練：`bash deploy/restore-drill.sh`（不動正式資料庫）。

## 9. 常用指令（在 VPS 上執行）

```bash
sudo systemctl status ai-assessment-api          # 服務狀態
sudo journalctl -u ai-assessment-api -f          # 後端日誌
sudo tail -f /var/log/nginx/error.log            # Nginx 錯誤
curl -s localhost:3101/api/health                # 健康檢查（含版本）
bash /opt/ai-assessment/app/deploy/verify.sh     # 部署驗證（PASS／WARN／FAIL）
sudo bash /opt/ai-assessment/app/deploy/backup.sh  # 手動備份
```

更新版本（在 VPS 上；部署前先備份）：

```bash
cd /opt/ai-assessment/app && sudo bash deploy/backup.sh \
 && git fetch origin claude/ai-assessment-survey-4vhjun && git checkout claude/ai-assessment-survey-4vhjun \
 && git pull origin claude/ai-assessment-survey-4vhjun && bash deploy/deploy.sh
```

`deploy.sh` 流程：備份資料庫 → 建置前端 → rsync 到 `/var/www/ai-assessment` → rsync 後端到 `/opt/ai-assessment/server`
（保留 `.env`）→ `npm ci --omit=dev` → 重啟服務、重載 Nginx → 自動跑 `verify.sh`。

## 10. 其他環境

- **GitHub Pages 預覽**：base 為 `/TEST/`，只作預覽，與正式站獨立；GitHub Actions `deploy.yml` 在功能分支 push 時建置並部署。
- **雲端開發容器**（Claude Code）：寫程式與跑測試用，**不是正式環境**，連不到 VPS，也不能直接部署。部署一律由人在 VPS 上執行。
- 另有手動部署流程 `.github/workflows/deploy-vps.yml`（需自行設定 Secrets，見 `docs/AUTO_DEPLOY.md`）。

## 11. 已知踩雷（摘要，完整在 `CLAUDE.md`「疑難排解」與 `PLATFORM_MANUAL.md` 第 14 節）

- **整站 502、`verify.sh` 說 Nginx 沒在執行**：多半是某個 Nginx 站台設定聽 80／443，和 Traefik 搶埠。
  用 `sudo journalctl -u nginx -n 30` 與 `grep -rnE "^\s*listen" /etc/nginx/sites-available/` 找出來；
  Nginx「reload 成功」不代表設定生效，改完要看 `systemctl is-active nginx`。
- **登入後一直登出**：確認 HTTPS 與 `NODE_ENV=production`（Secure cookie 需要 HTTPS）。
- **部署時建置停在 `vite: not found`**：登入的終端帶著 `NODE_ENV=production`（或 npm 設了 `omit=dev`），`npm ci` 跳過了開發套件。`deploy.sh` 已改成前端的安裝與建置一律清掉這些變數（後端仍是 `--omit=dev`）；若自己手動跑 `npm ci`／`npm run build`，要先 `unset NODE_ENV` 並加 `--include=dev`。
- **整班掃 QR 註冊出現「請求過於頻繁」**：檢查 `TRUST_PROXY`。
- **AI 小幫手無法回覆**：先看「管理後台 → 系統狀態 → AI 服務狀態」；`401` 是金鑰失效，`402` 是額度，`404` 是模型名稱。
- **`sw.js` 註冊失敗**：用 `verify.sh` 的 Service Worker 檢查看是轉址、MIME 還是 workbox 檔拿不到。
- **前端版本與後端版本不一致的提示**：先看部署輸出與 `/build-info.json` 是否都是新版；若都是，是瀏覽器還拿著舊版快取。新版 Service Worker 採「先等待」模式（`vite.config.js` 的 `registerType: 'prompt'`），使用者按「立即更新」、離開分頁時自動換版（`src/survey/pwa/updatePrompt.js`）；不再產生 `registerSW.js`，註冊在 `src/main.jsx`。

## 12. 待補資料（專案裡沒有，請接手者補上）

- VPS 主機商、方案、作業系統與版本、CPU、記憶體、磁碟大小
- VPS 登入方式與管理者名單（不要寫金鑰或密碼，只寫「誰有權限、怎麼申請」）
- 網域註冊商與 DNS（Cloudflare）帳號持有人
- Traefik 的設定位置與版本、`deploy/traefik/ai-assessment.yml` 併入哪份 `dynamic.yml`
- 異地備份的實際位置與還原負責人
- 外部帳號持有人：OpenRouter、Google Cloud 專案、SMTP 服務商、LINE 官方帳號
