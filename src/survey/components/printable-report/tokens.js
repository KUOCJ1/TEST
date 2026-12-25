// ─── Design tokens shared across PrintableReport 的所有分頁 ──────────

export const TONE_COLOR = {
  strong: '#276b42', good: '#0284c7', mid: '#9a5b00', low: '#b3261e', weak: '#7f1d1d',
};
export const TONE_BG = {
  strong: '#f0fdf4', good: '#f0f9ff', mid: '#fffbeb', low: '#fef2f2', weak: '#fff1f2',
};
export const TONE_BORDER = {
  strong: '#bbf7d0', good: '#bae6fd', mid: '#fde68a', low: '#fecaca', weak: '#fecdd3',
};

export const BARS_ANCHOR = {
  '精熟': '在此能力展現模範行為，能主動應用於複雜情境並指導他人，是團隊的學習榜樣。',
  '熟練': '在多數情境中穩定展現此能力，具備良好的實踐基礎，持續精進即可達到精熟。',
  '發展中': '能在有利情境中展現此能力，但在高壓或複雜情境中仍有明顯的成長空間。',
  '萌芽': '此能力正處於發展初期，需要刻意練習、外部回饋與情境強化。',
  '待啟蒙': '此能力尚待開發，建議優先納入個人發展計畫並尋求導師指導。',
};

export const DIM_DEVELOPMENT = {
  'communication': {
    impact: '訊息傳遞不清晰或表達方式未能因對象調整，易造成誤解與重工，降低跨層級信任。',
    action: '每次重要溝通後發送書面摘要確認共識；對話前先確認對方背景與期望。',
  },
  'collaboration': {
    impact: '跨部門協作摩擦增加，資源整合效率下降，長期影響內部信任與專案交付品質。',
    action: '主動建立定期跨部門 check-in；遇衝突先理解立場，再提解決方案。',
  },
};

export const RATING_SCALE = [
  { level: '精熟', range: '≥ 4.2', tone: 'strong', desc: '展現模範行為，能指導他人，在高壓情境中持續表現' },
  { level: '熟練', range: '3.4–4.19', tone: 'good', desc: '在多數情境中穩定展現，具良好實踐基礎' },
  { level: '發展中', range: '2.6–3.39', tone: 'mid', desc: '能在有利情境展現，高壓情境有待加強' },
  { level: '萌芽', range: '1.8–2.59', tone: 'low', desc: '偶爾展現，需刻意練習與強化' },
  { level: '待啟蒙', range: '< 1.8', tone: 'weak', desc: '尚待開發，應優先納入發展計畫' },
];
