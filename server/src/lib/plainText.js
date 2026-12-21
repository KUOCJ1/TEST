// 把外部來源（第二大腦知識庫）的 Markdown 摘要轉成可以直接顯示的純文字（UAT DEF-004）。
// 畫面規範本來就不用 emoji，也不會渲染 Markdown，所以在伺服器端一次處理掉：
// 標題井字號、表格直線與分隔列、粗體斜體、連結（留文字）、程式碼標記、清單符號、HTML 標籤、emoji 與其附屬符號。
// 只改「顯示用的摘要」，不動知識庫的原文。
export function toPlainExcerpt(raw, maxLength = 160) {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  let t = raw.replace(/\r\n?/g, '\n');
  t = t.replace(/```[\s\S]*?```/g, ' ');              // 程式碼區塊整段略過
  t = t.replace(/<[^>]+>/g, ' ');                       // HTML 標籤
  t = t.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');       // 圖片留替代文字
  t = t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');        // 連結留文字
  t = t.split('\n').map((line) => {
    let l = line.trim();
    if (/^\|?[\s:|-]+\|?$/.test(l) && l.includes('-')) return '';           // 表格分隔列 |---|---|
    l = l.replace(/^#{1,6}\s*/, '');                                         // 標題
    l = l.replace(/^>\s?/, '');                                              // 引用
    l = l.replace(/^([-*+]|\d+[.)])\s+/, '');                                // 清單符號
    if (l.startsWith('|') || l.endsWith('|')) l = l.split('|').map((c) => c.trim()).filter(Boolean).join('：'); // 表格列
    return l;
  }).filter(Boolean).join(' ');
  t = t.replace(/(\*\*|__|\*|_|~~|`)/g, '');            // 粗體、斜體、刪除線、行內程式碼
  t = t.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, ''); // emoji 與附屬符號
  t = t.replace(/\s+/g, ' ').trim();
  if (t.length > maxLength) t = `${t.slice(0, maxLength).trimEnd()}…`;
  return t;
}
