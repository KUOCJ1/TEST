# 敬業度調查（ENGAGEMENT_ENABLED，預設關閉）

> 組織調查，不是個人評測：不產生個人分數、不和職能、DISC、羅盤、發展計畫相連；與掄元 67 題完全分開。

## 1. 匿名設計

| 存什麼 | 不存什麼 |
|---|---|
| 邀請名單 `engagementInvitees`：姓名、Email、單位、層級、寄出了沒 | 誰填了 |
| 連結 `engagementTokens`：連結代碼的雜湊、用過沒 | 屬於誰、哪個單位、何時用 |
| 累計次數 `engagementTallies`：每個單位、每個層級各自「每題 1–5 分各幾人」 | 任何一份單獨作答；單位與層級的組合 |
| 開放題 `engagementComments`：文字，插在隨機位置 | 單位、層級、時間 |

- 連結是 `/engage#代碼`。`#` 後面的內容瀏覽器不會送出，所以 Nginx 日誌、GA 都看不到；作答端點不讀登入狀態、不寫稽核。
- 單位與層級放在代碼裡，資料庫只留雜湊，因此名單、連結、答案三者之間沒有共同欄位。
- **最小儲存單位**：發出邀請時，直屬人數不到 5 人的單位併入上一層，層級不到 5 人就和人數最少的另一個層級合併。就算某單位只有 1 人回覆，也只知道是 5 位以上受邀者之一。受邀不到 5 人不能開始。
- 代價：連結遺失不能補發；送出後不能修改；無法依個人刪除或下載作答。填答頁會先說明。

- **截止時收斂**（`finalizeSurvey`）：看不到的小單位與小層級併入上一層，不足 5 則的文字題與不到 5 人的整場次數直接刪除。截止後資料庫裡不再有少於 5 人的次數。

剩下的風險，都要有主機或寄信信箱的權限才做得到，平台畫面做不到：

- 寄件備份看得到每個連結是寄給誰的（但連結對不到答案）。
- **填答期間**反覆比對資料庫（或每日備份）的人，可以從次數的變化推估；某單位與某層級都只有 1 人回覆時，也可能推出是同一人。截止收斂後，正式資料庫就沒有這個問題，備份則依保留天數輪替。
- Nginx 與 Traefik 的連線紀錄有 IP 與時間（沒有代碼與答案）。`deploy/nginx/` 的設定已對作答端點關閉紀錄，**啟用前要在主機上套用**，並確認 Traefik 沒有開連線紀錄。

## 2. 門檻與反推防護（`MIN_ENGAGEMENT = 5`）

1. 截止後才有結果，截止不能重開，避免看著平均變動推估最後一位。
2. 少於 5 人不顯示。
3. **互補遮蔽**：單位樹每一層，「上層減去看得到的下層」必須是 0 人或 5 人以上；不足就再遮掉人數最少的下層。被遮的單位，底下的課也一起遮。層級用同一套規則。
4. 沒有「單位 × 層級」交叉表，也沒有自由篩選。
5. 開放題：該題滿 5 則才顯示，只給管理員與負責的教練（主管看不到），每次打散順序，不標單位，不送 AI。
6. 平均只給一位小數，正向比例（4、5 分）給整數。
7. 所有結果只從 `buildReport` 出去，新增端點或匯出不要直接讀 `engagementTallies`。

## 3. 題庫

`server/src/lib/engagementBank.js`：榕耀原創草稿 24 題（投入 12、支持 12）加 2 題開放題。管理員在畫面上核可這個版本之前，任何場次都不能發出邀請。改題目要升 `BANK_VERSION`，升版後要重新核可。每個場次保存自己的題目版本；複測沿用上一場的題目，版本不同不比較。

## 4. 權限與端點（`/api/engagement/*`）

| 誰 | 能做什麼 |
|---|---|
| 管理員 | 全部：建立、改派教練、核可題庫、刪除整場 |
| 教練 | 自己建立場次（一律由本人負責，不能指派別人）；自己負責的場次的名單、發送、截止、結果、開放題原文、焦點團體、行動方案 |
| 其他人（含主管角色） | 404 |
| 受訪者 | 不登入；`POST /answer/open`、`POST /answer` |

## 5. 資料期限

- 邀請名單與連結：截止 30 天後自動清除；沒發出的草稿 90 天沒更新，名單也清除。之前可依個資請求下載或刪除單一受邀者；平台帳號刪除與「下載我的資料」也涵蓋同一個 Email。
- 累計次數與開放題：截止滿 1 年刪除。場次名稱、焦點團體摘要與行動方案留到管理員刪除整場。

## 6. 焦點團體、行動方案、複測

- 焦點團體摘要依單位記錄主題與結論，提示不得寫姓名或可辨識個人的內容。
- 行動方案對應一題或一個軸，記行動、負責角色（不寫姓名）、期限、狀態。
- 複測場次截止後，兩次都看得到的單位才比較；平均差 0.2 以上標「有改善」或「變差」，其他是「差不多」。畫面註明不代表因果。
- 單位行動報告：一頁 A4，單位結果看得到才列分數。

## 7. 政策草稿

見 `docs/POLICY_CHANGES_2026-12.md`，須請律師審閱。

## 8. 啟用前在 VPS 執行一次（作答端點不留連線紀錄）

可以重複執行，已套用過就不會再改；語法檢查沒過會自動還原。

```bash
F=/etc/nginx/sites-available/ai-assessment.conf; B=/root/ai-assessment.conf.$(date +%Y%m%d%H%M%S)
cat > /tmp/engage-location.conf <<'CONF'
    location /api/engagement/answer {
        access_log off;
        proxy_pass http://127.0.0.1:3101;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }

CONF
sudo cp $F $B
sudo grep -q 'location /api/engagement/answer' $F || sudo sed -i '/^ *location \/api\/ {/e cat /tmp/engage-location.conf' $F
if sudo nginx -t; then sudo systemctl reload nginx; echo "完成，備份在 $B"; else sudo cp $B $F; echo "設定有誤，已還原"; fi
sudo grep -c 'location /api/engagement/answer' $F   # 預期 1
```

Traefik 如果有開連線紀錄（`accessLog`），也要排除這個路徑或關閉。
