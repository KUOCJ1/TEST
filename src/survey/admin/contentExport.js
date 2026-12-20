// 題庫內容的「事實來源」工具（Sprint D5）。
//
// 題庫文字有三個地方：程式碼內建、題庫 Excel（顧問與客戶溝通用的版本）、管理後台線上覆寫（已發佈）。
// 線上改文字不會回寫到 Excel 或程式碼，久了三邊會分岔。這裡提供兩個東西：
//   1. effectiveTextSheets：把「目前生效」的文字（內建原文＋已發佈的覆寫）整理成可匯出的 Excel 工作表；
//   2. diffAgainstBuiltin：列出一份覆寫和內建原文的差異（發佈前給管理者確認）。
// 規則：線上改過文字之後，要匯出 Excel 對照、並把改動同步回題庫 Excel 與程式碼（見 CLAUDE.md、docs/PLATFORM_MANUAL.md）。
import { normalizeEdits } from './contentEdits';

const text = (builtin, override) => (typeof override === 'string' && override.trim() !== '' ? override : builtin);
const field = (edits, group, id, f, builtin) => text(builtin, group === 'questions' ? edits.questions[id] : edits[group]?.[id]?.[f]);

/** 構面／子能力／題目／評語／等級的「位置名稱」，差異清單與匯出共用。 */
function labels(cfg, builtin) {
  const number = Object.fromEntries((cfg.ALL_QUESTIONS ?? []).map((q, i) => [q.id, i + 1]));
  return {
    dimension: (id) => builtin.dimensions[id]?.name ?? id,
    subDimension: (id) => builtin.subDimensions[id]?.name ?? id,
    question: (id) => `第 ${number[id] ?? '?'} 題`,
    level: (id) => (cfg.LEVELS ?? []).find((l) => l.id === id)?.badge ?? id,
  };
}

const FIELD_LABEL = { name: '名稱', subtitle: '副標', high: '高分評語', mid: '中間評語', low: '待加強評語', desc: '等級說明', advice: '發展建議' };

/**
 * 覆寫和內建原文的差異清單（只列真的不同的欄位）。
 * @returns {Array<{group:string,id:string,field:string|null,where:string,label:string,before:string,after:string}>}
 */
export function diffAgainstBuiltin(cfg, builtin, overrides) {
  const edits = normalizeEdits(overrides);
  const L = labels(cfg, builtin);
  const out = [];
  const push = (group, id, f, where, before, after) => {
    if (typeof before !== 'string' || typeof after !== 'string' || before === after) return;
    out.push({ group, id, field: f, where, label: f ? FIELD_LABEL[f] : '題目文字', before, after });
  };
  for (const [id, row] of Object.entries(edits.dimensions)) for (const [f, v] of Object.entries(row)) push('dimensions', id, f, `構面「${L.dimension(id)}」`, builtin.dimensions[id]?.[f], v);
  for (const [id, row] of Object.entries(edits.subDimensions)) for (const [f, v] of Object.entries(row)) push('subDimensions', id, f, `子能力「${L.subDimension(id)}」`, builtin.subDimensions[id]?.[f], v);
  for (const [id, v] of Object.entries(edits.questions)) push('questions', id, null, L.question(id), builtin.questions[id], v);
  for (const [id, row] of Object.entries(edits.commentary)) for (const [f, v] of Object.entries(row)) push('commentary', id, f, `評語・${L.subDimension(id)}`, builtin.commentary[id]?.[f], v);
  for (const [id, row] of Object.entries(edits.levels)) for (const [f, v] of Object.entries(row)) push('levels', id, f, `等級「${L.level(id)}」`, builtin.levels[id]?.[f], v);
  return out;
}

/**
 * 「目前生效」文字的 Excel 工作表（二維陣列）。published = 已發佈版本的覆寫（沒有發佈過就是 null）。
 * 每個工作表第一列是欄名；「已修改」欄標出和內建原文不同的列，方便對照題庫 Excel。
 */
export function effectiveTextSheets(cfg, builtin, publishedOverrides, meta = {}) {
  const edits = normalizeEdits(publishedOverrides);
  const mark = (a, b) => (a === b ? '' : '是');
  const sheets = [];

  sheets.push({
    sheet: '說明',
    data: [
      ['題庫', cfg.NAME],
      ['題庫代碼', cfg.ID],
      ['目前生效版本', meta.version ? `版本 ${meta.version}（${meta.publishedAt ?? ''}）${meta.note ? `：${meta.note}` : ''}` : '內建原文（沒有發佈過線上修改）'],
      ['匯出時間', meta.exportedAt ?? ''],
      ['用途', '這是平台「目前生效」的題庫文字（內建原文＋已發佈的線上修改）。「已修改」欄標「是」的列，是線上改過、和程式碼內建原文不同的地方。'],
      ['提醒', '題庫文字的事實來源是題庫 Excel 與程式碼。線上改過文字之後，請把標「是」的列同步回題庫 Excel 與程式碼，否則三邊會分岔。'],
    ],
  });

  sheets.push({
    sheet: '構面與子能力',
    data: [
      ['類型', '代碼', '構面', '目前名稱', '目前副標', '內建名稱', '內建副標', '已修改'],
      ...cfg.DIMENSIONS.flatMap((d) => {
        const b = builtin.dimensions[d.id] ?? {};
        const name = field(edits, 'dimensions', d.id, 'name', b.name);
        const sub = field(edits, 'dimensions', d.id, 'subtitle', b.subtitle);
        const dimRow = ['構面', d.id, b.name ?? d.name, name, sub ?? '', b.name ?? '', b.subtitle ?? '', name !== b.name || (sub ?? '') !== (b.subtitle ?? '') ? '是' : ''];
        return [dimRow, ...(d.subDimensions ?? []).map((sd) => {
          const sb = builtin.subDimensions[sd.id] ?? {};
          const sname = field(edits, 'subDimensions', sd.id, 'name', sb.name);
          return ['子能力', sd.id, b.name ?? d.name, sname, '', sb.name ?? '', '', mark(sname, sb.name)];
        })];
      }),
    ],
  });

  const number = Object.fromEntries((cfg.ALL_QUESTIONS ?? []).map((q, i) => [q.id, i + 1]));
  sheets.push({
    sheet: '題目',
    data: [
      ['題號', '代碼', '構面', '反向題', '目前題目文字', '內建題目文字', '已修改'],
      ...cfg.DIMENSIONS.flatMap((d) => (d.questions ?? []).map((q) => {
        const orig = builtin.questions[q.id];
        const now = field(edits, 'questions', q.id, null, orig);
        return [number[q.id], q.id, builtin.dimensions[d.id]?.name ?? d.name, q.reversed ? '是' : '', now, orig, mark(now, orig)];
      })),
    ],
  });

  const commentaryIds = Object.keys(builtin.commentary ?? {});
  if (commentaryIds.length) {
    sheets.push({
      sheet: '子能力評語',
      data: [
        ['子能力', '代碼', '區間', '目前評語', '內建評語', '已修改'],
        ...commentaryIds.flatMap((id) => ['high', 'mid', 'low'].map((f) => {
          const orig = builtin.commentary[id][f];
          const now = field(edits, 'commentary', id, f, orig);
          return [builtin.subDimensions[id]?.name ?? id, id, FIELD_LABEL[f], now, orig, mark(now, orig)];
        })),
      ],
    });
  }

  const levelIds = Object.keys(builtin.levels ?? {});
  if (levelIds.length) {
    sheets.push({
      sheet: '等級說明',
      data: [
        ['等級', '代碼', '欄位', '目前文字', '內建文字', '已修改'],
        ...levelIds.flatMap((id) => ['desc', 'advice'].map((f) => {
          const orig = builtin.levels[id][f];
          const now = field(edits, 'levels', id, f, orig);
          return [labels(cfg, builtin).level(id), id, FIELD_LABEL[f], now, orig, mark(now, orig)];
        })),
      ],
    });
  }
  return sheets;
}

// 開頭是 = + - @ 的文字在 Excel 會被當成公式；題庫文字雖然來自管理員，一樣加單引號防呆。
const safe = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

/** 在瀏覽器匯出成 .xlsx（write-excel-file 只在按下按鈕時才載入，不拖慢後台其他頁）。 */
export async function downloadEffectiveText(cfg, builtin, publishedOverrides, meta = {}) {
  const { default: writeExcelFile } = await import('write-excel-file/universal');
  const sheets = effectiveTextSheets(cfg, builtin, publishedOverrides, meta);
  const blob = await writeExcelFile(sheets.map((s) => ({ sheet: s.sheet, data: s.data.map((row) => row.map((v) => (v === '' || v == null ? null : { value: safe(v) }))) }))).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `題庫文字_${cfg.ABBR ?? cfg.ID}_${(meta.exportedAt ?? '').slice(0, 10).replace(/-/g, '') || 'export'}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // 下載是非同步開始的：馬上收掉暫存網址，瀏覽器會拿不到檔名甚至下載失敗；晚一點再收。
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return blob;
}
