import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// e2e 與走查用的假題庫（src/test/fixtures/sample-banks.js）：只在開發伺服器、且設了 SAMPLE_BANKS=1 才載入。
// `apply: 'serve'` 保證正式建置一定不會包含。
const sampleBanks = {
  name: 'sample-banks',
  apply: 'serve',
  transform(code, id) {
    if (process.env.SAMPLE_BANKS !== '1' || !id.split('?')[0].endsWith('/src/main.jsx')) return null;
    return { code: `import '/src/test/fixtures/sample-banks.js';\n${code}`, map: null };
  },
};

export default defineConfig({
  plugins: [
    sampleBanks,
    react(),
    VitePWA({
      // 新版 Service Worker 先等待，不直接換掉（autoUpdate 會讓作答到一半的頁面被換版）：
      // 由 src/survey/pwa/updatePrompt.js 提示使用者更新，或在使用者離開分頁時自動換上。
      registerType: 'prompt',
      injectRegister: false, // 註冊改由 main.jsx 透過 virtual:pwa-register 處理，不再產生 registerSW.js
      includeAssets: ['favicon.svg', 'icons.svg', 'logo-mark.svg', 'logo-mark-reverse.svg'],
      manifest: {
        name: '榕光評測',
        short_name: '榕光',
        description: '線上自動計分與多構面落點分析',
        lang: 'zh-TW',
        theme_color: '#153f36',
        background_color: '#f7f5ef',
        display: 'standalone',
        orientation: 'portrait',
        // 相對路徑：VPS 正式站（base '/'）與 GitHub Pages 預覽（base '/TEST/'）都能正確解析。
        start_url: '.',
        scope: '.',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // 只快取打包後的靜態檔（JS/CSS/HTML/圖示）做為 App Shell；/api 一律不快取
        // ——評測資料、登入狀態都是動態且與身分相關，快取到就是回傳錯誤/過期資料。
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        navigateFallbackDenylist: [/^\/api\//],
        // 換上新版後立刻接管已開啟的頁面（搭配 updatePrompt 的「立即更新」重新載入）。
        clientsClaim: true,
      },
      // 開發模式（vite dev）不啟用 service worker，避免開發時被舊快取干擾。
      devOptions: { enabled: false },
    }),
  ],
  base: process.env.VITE_BASE_URL || '/',
  // 本機開發時將 /api 轉發到後端服務，前端統一以相對路徑呼叫 API。
  server: {
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
  build: {
    rollupOptions: {
      output: {
        // React 全家桶變動頻率遠低於應用程式碼，獨立成 vendor chunk 讓瀏覽器長期快取；
        // 其餘各頁面/功能已透過 lazy() 動態載入自然拆分（如 CoachDashboard、
        // AdminDashboard 及其內部的 BatchUploadSection／xlsx），這裡不再手動介入。
        manualChunks(id) {
          if (id.includes('node_modules') && /\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) {
            return 'vendor';
          }
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.js',
    // 整合測試會走到 lazy() 載入的頁面（管理後台等），冷啟動或整套一起跑時編譯 chunk 很慢；
    // 預設 5 秒的單一測試上限會跟 findBy 的等待時間撞在一起而隨機失敗（Sprint 7、8、9、10 都遇過）。
    testTimeout: 20000,
    // CI 上整套並行時偶爾有整合測試因為 lazy 頁面編譯太慢而逾時（本機單獨跑都過）。只在 CI 重試一次，
    // 本機不重試，才看得到真正不穩定的測試；根因（編譯時間）見 app-flow.test.jsx 的預先載入。
    retry: process.env.CI ? 1 : 0,
    // 後端有自己的測試（node --test），不納入 Vitest；e2e/ 是 Playwright 測試
    // （@playwright/test 的 test()/expect() 跟 vitest 的不是同一套，混進來會
    // 直接執行失敗），也不納入（scripts/ 裡的手冊截圖腳本同理）。
    exclude: ['**/node_modules/**', '**/dist/**', 'server/**', 'e2e/**', 'scripts/**'],
  },
})
