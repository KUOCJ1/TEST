# 外部監控（站掛了要有人知道）

2026-12-05 事故：Nginx 因另一個站台搶 80 埠起不來，整站 502 約 33 小時，**沒有任何通知**。後端內建的健康檢查
（`HEALTH_CHECK_INTERVAL_MINUTES`）只在後端自己活著時才能寄信，看不到外網入口壞掉；所以要有「從外面看」的監控。

## 建議：UptimeRobot（或同類服務）免費方案

1. 新增 Monitor：
   - 類型 **HTTP(s) – Keyword**
   - 網址 `https://assess.rong-rise.com/api/health`
   - 關鍵字 `"ok":true`（存在才算正常）
   - 間隔 5 分鐘
2. 再加一個 **HTTP(s)** monitor：`https://assess.rong-rise.com/`（檢查首頁 200，抓得到 Nginx／Traefik 壞掉）。
3. 通知：Email 給 CJ 與一位備援聯絡人；有 LINE 的話加 LINE 通知。
4. 設定「連續 2 次失敗才通知」，避免重啟瞬間誤報。

## 其他一起看的

- 憑證到期：UptimeRobot 可以加 SSL 到期提醒。
- 備份：`deploy/verify.sh` 會檢查 26 小時內有備份；排進 cron 每天跑一次並把結果寄給自己也可以。
- 同機其他站台（例如 stock-watch）各自加 monitor，這次就是它的設定拖累了評測站。

## 出事時的第一步

`sudo systemctl is-active nginx ai-assessment-api`，再看 `docs/PLATFORM_MANUAL.md` 第 14 節「排查『502 Bad Gateway』與『整站 502、Nginx 沒在執行』」。
