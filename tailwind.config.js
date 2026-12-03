/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // 「榕光 Banyan Glow」視覺系統（2026-11，docs/design/UI_UX_REFRESH_PROPOSAL.md）：
        // 榕綠（主色）＋暖陽金（點綴）＋暖紙（底色）。為了讓既有元件不用逐一改 class，
        // 沿用原本的 token 名稱，只重新對映色值：
        //   ink   → 榕綠色階（ink-700 ＝ 主色，bg-ink-700 是主要按鈕／選取狀態；ink-50／100 是次要文字灰）
        //   brass → 暖陽金色階（500／600 當文字用，已調到過 WCAG AA）
        //   paper → 暖紙色階（50 ＝ 卡片白、100 ＝ 頁面底）
        //   slate → 偏綠的暖灰（中性色階）
        // 所有文字配色對比皆已驗算 ≥ 4.5:1（見建議書 3.1）。
        brand: {
          50: '#e4f0e6', 100: '#cfe5d6', 200: '#a9d1ba', 300: '#7cb89a', 400: '#4a9477',
          500: '#2f7a55', 600: '#1f5d4a', 700: '#174838', 800: '#10352a', 900: '#0b261e',
        },
        paper: {
          50: '#fefdf9',   // surface-raised
          100: '#f7f5ef',  // surface（頁面底）
          200: '#ece9e0',
          300: '#d3dad4',  // line
        },
        ink: {
          50: '#56635e',   // ink-muted
          100: '#56635e',
          200: '#4a5a54',
          300: '#3b6b5a',
          400: '#2e6652',
          500: '#256050',
          600: '#1b4a3f',
          700: '#153f36',  // brand-green／action
          800: '#10332b',
          900: '#0b2620',
        },
        brass: {
          50: '#f7ead3',   // warning-surface
          100: '#f8dfa6',
          200: '#d4a24c',  // 榕金（深底版）：填色用，深色字 6.9:1
          300: '#c99236',
          400: '#b5802f',  // brand-gold
          500: '#8a5200',
          600: '#7a4900',
          700: '#5f3800',
        },
        slate: {
          50: '#f7f5ef',
          100: '#efede6',
          200: '#d3dad4',
          300: '#c5cec9',
          400: '#56635e',  // ink-muted
          500: '#4e5b56',
          600: '#414e48',
          700: '#33403b',
          800: '#26332f',  // ink
          900: '#1c2824',
          950: '#141c18',
        },
        // 狀態色：正向用 sage、待加強用深琥珀（文字色皆 ≥ 4.5:1）。
        // 狀態色（UX-3）：success／warning／danger 對映榕耀 token，50 是各自的 *-surface 底色。
        // 狀態一定搭配文字或符號，不單靠顏色；「錯誤」專用 red，分數增減、待辦數字不用 red。
        emerald: { 50: '#e2efe5', 100: '#cfe5d6', 200: '#a9cfb6', 300: '#7fb893', 400: '#4f9a6c', 500: '#2f7a55', 600: '#276b42', 700: '#1f5836', 800: '#174528' },
        amber: { 50: '#f7ead3', 100: '#efd9ae', 200: '#e3c07f', 300: '#d5a24e', 400: '#c28a2e', 500: '#a86b0d', 600: '#9a5b00', 700: '#7e4a00', 800: '#653b00' },
        red: { 50: '#f8e4e1', 100: '#f1cfcb', 200: '#e7b1ab', 300: '#d98a82', 400: '#c85a50', 500: '#bc3f36', 600: '#b3261e', 700: '#931f19', 800: '#721915' },
      },
      fontFamily: {
        sans: ['"Noto Sans TC"', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
        serif: ['"Noto Serif TC"', 'Georgia', 'serif'],
        display: ['"Noto Serif TC"', 'Georgia', 'serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(31,41,36,.05), 0 10px 28px -16px rgba(31,41,36,.22)',
        'card-hover': '0 4px 12px rgba(31,41,36,.07), 0 18px 36px -16px rgba(31,41,36,.28)',
        cta: '0 6px 14px -8px rgba(23,72,56,.8)',
      },
      // 圓角收斂成榕耀的四級（UX-2）：4px／8px／12px／按鈕與標籤 pill（rounded-full）。
      borderRadius: {
        sm: '0.25rem',   // radius-sm 4px：小標記
        md: '0.5rem',    // radius-md 8px：輸入框、小卡片
        lg: '0.75rem',   // radius-lg 12px：卡片
        xl: '0.75rem',
        '2xl': '0.75rem',
        '3xl': '0.75rem',
      },
    },
  },
  plugins: [],
}
