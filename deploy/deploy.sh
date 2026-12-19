#!/usr/bin/env bash
#
# 在 VPS 上更新部署：建置前端 → 同步靜態檔 → 同步後端 → 重啟服務。
# 於專案根目錄執行：bash deploy/deploy.sh
#
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_ROOT="${WEB_ROOT:-/var/www/ai-assessment}"
SERVER_DIR="${SERVER_DIR:-/opt/ai-assessment/server}"
SERVICE="${SERVICE:-ai-assessment-api}"

cd "$APP_DIR"

# 部署前先備份資料庫：新版的資料遷移是單向的，出問題時要能「程式與資料一起回滾」。
# 備份失敗就中止部署；明確要略過（例如第一次部署、還沒有資料庫）才設 SKIP_BACKUP=1。
DB_FILE="${DB_FILE:-/var/lib/ai-assessment/db.json.sqlite3}"
if [ "${SKIP_BACKUP:-0}" != "1" ] && [ -f "$DB_FILE" ]; then
  echo "==> 部署前備份資料庫"
  sudo -E env DB_FILE="$DB_FILE" bash "$APP_DIR/deploy/backup.sh"
fi

# 版本資訊（Sprint 7）：寫進前端打包與前後端各一份 build-info.json，部署後
# `curl /api/health` 或管理後台「系統狀態」就能確認跑的是不是這一版。
COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
BUILT_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
BUILD_INFO="{\"commit\":\"$COMMIT\",\"builtAt\":\"$BUILT_AT\"}"

# 前端建置需要 devDependencies（vite、tailwind…）。登入的終端若帶著 NODE_ENV=production（或 npm 設了 omit=dev），
# `npm ci` 會把它們整個跳過，建置就停在「vite: not found」（2026-12-19 實際發生）。所以前端的安裝與建置一律在
# 「清掉這些變數」的環境裡跑；不改使用者的終端環境，只影響這兩個指令。後端的 `npm ci --omit=dev` 是故意的，不受影響。
frontend_env() { env -u NODE_ENV -u NPM_CONFIG_PRODUCTION -u NPM_CONFIG_OMIT -u npm_config_production -u npm_config_omit NPM_CONFIG_INCLUDE=dev "$@"; }

echo "==> 建置前端（base=/, API=/api，版本 $COMMIT）"
frontend_env npm ci --include=dev
if [ ! -x node_modules/.bin/vite ]; then
  echo "錯誤：node_modules 裡沒有 vite（開發套件沒裝成功）。請看上面 npm ci 的輸出；常見原因是網路或磁碟空間。" >&2
  exit 1
fi
frontend_env VITE_BUILD_COMMIT="$COMMIT" VITE_BUILT_AT="$BUILT_AT" npm run build

echo "==> 部署前端靜態檔 → $WEB_ROOT"
sudo mkdir -p "$WEB_ROOT"
sudo rsync -a --delete dist/ "$WEB_ROOT/"
echo "$BUILD_INFO" | sudo tee "$WEB_ROOT/build-info.json" > /dev/null

echo "==> 同步後端程式 → $SERVER_DIR（保留 .env 與 data）"
sudo mkdir -p "$SERVER_DIR"
sudo rsync -a --delete \
  --exclude node_modules --exclude data --exclude .env \
  "$APP_DIR/server/" "$SERVER_DIR/"
echo "$BUILD_INFO" | sudo tee "$SERVER_DIR/build-info.json" > /dev/null

echo "==> 安裝後端相依（僅 production）"
( cd "$SERVER_DIR" && sudo npm ci --omit=dev )

echo "==> 重啟服務並重載 Nginx"
sudo systemctl restart "$SERVICE"
sudo systemctl reload nginx

echo "==> 完成 ✅  服務狀態："
sudo systemctl --no-pager --lines=0 status "$SERVICE" || true

# 部署後自動驗證（Sprint 7）：服務剛重啟，稍等它開始監聽再檢查。
sleep 3
bash "$APP_DIR/deploy/verify.sh"
