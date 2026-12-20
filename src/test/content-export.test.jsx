import { describe, it, expect, vi } from 'vitest';
import { readSheet } from 'read-excel-file/universal';
import writeExcelFile from 'write-excel-file/universal';
import { REGISTRY } from '../survey/data/assessments/index.js';
import { getBuiltinContent } from '../survey/data/assessments/overrides.js';
import { diffAgainstBuiltin, effectiveTextSheets, downloadEffectiveText } from '../survey/admin/contentExport.js';

// D5：題庫文字的事實來源——發佈前的差異清單、目前生效文字的 Excel 匯出。
const cfg = REGISTRY['leadership-9d'];
const builtin = getBuiltinContent('leadership-9d');
const q1 = cfg.ALL_QUESTIONS[0];
const dim = cfg.DIMENSIONS[0];
const sub = dim.subDimensions[0];

describe('diffAgainstBuiltin', () => {
  it('列出和內建原文不同的欄位：位置、內建、新文字；相同的不列', () => {
    const d = diffAgainstBuiltin(cfg, builtin, {
      questions: { [q1.id]: '改寫過的第一題', [cfg.ALL_QUESTIONS[1].id]: builtin.questions[cfg.ALL_QUESTIONS[1].id] },
      dimensions: { [dim.id]: { name: '新構面名稱', subtitle: builtin.dimensions[dim.id].subtitle } },
      subDimensions: { [sub.id]: { name: '新子能力名稱' } },
      commentary: { [sub.id]: { mid: '新的中間評語' } },
    });
    expect(d).toHaveLength(4);
    const byGroup = Object.fromEntries(d.map((x) => [x.group, x]));
    expect(byGroup.questions).toMatchObject({ where: '第 1 題', label: '題目文字', before: builtin.questions[q1.id], after: '改寫過的第一題' });
    expect(byGroup.dimensions).toMatchObject({ where: `構面「${builtin.dimensions[dim.id].name}」`, label: '名稱', after: '新構面名稱' });
    expect(byGroup.subDimensions.where).toContain(builtin.subDimensions[sub.id].name);
    expect(byGroup.commentary).toMatchObject({ label: '中間評語', after: '新的中間評語', before: builtin.commentary[sub.id].mid });
  });
  it('沒有覆寫、或覆寫等於內建原文：沒有差異', () => {
    expect(diffAgainstBuiltin(cfg, builtin, null)).toEqual([]);
    expect(diffAgainstBuiltin(cfg, builtin, { questions: { [q1.id]: builtin.questions[q1.id] } })).toEqual([]);
  });
  it('指向不存在的代碼的覆寫不列（伺服器不知道前端題庫有哪些 id，套用時本來就忽略）', () => {
    expect(diffAgainstBuiltin(cfg, builtin, { questions: { nope: 'x' }, commentary: { ghost: { mid: 'y' } } })).toEqual([]);
  });
  it('等級說明也能比對', () => {
    const lv = cfg.LEVELS[0];
    const d = diffAgainstBuiltin(cfg, builtin, { levels: { [lv.id]: { advice: '新的發展建議' } } });
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ label: '發展建議', after: '新的發展建議', before: builtin.levels[lv.id].advice });
    expect(d[0].where).toContain(lv.badge);
  });
});

describe('effectiveTextSheets', () => {
  const published = { questions: { [q1.id]: '線上改過的第一題' }, commentary: { [sub.id]: { low: '線上改過的待加強評語' } } };
  const sheets = effectiveTextSheets(cfg, builtin, published, { version: 3, publishedAt: '2026/12/20', note: '修正用字', exportedAt: '2026-12-20T08:00:00.000Z' });
  const by = Object.fromEntries(sheets.map((s) => [s.sheet, s.data]));

  it('有說明、構面與子能力、題目、子能力評語、等級說明五個工作表；說明帶版本與提醒', () => {
    expect(sheets.map((s) => s.sheet)).toEqual(['說明', '構面與子能力', '題目', '子能力評語', '等級說明']);
    const text = by['說明'].flat().join(' ');
    expect(text).toContain('版本 3');
    expect(text).toContain('修正用字');
    expect(text).toContain('同步回題庫 Excel 與程式碼');
  });

  it('題目：目前文字用線上改過的、內建文字保留原文，「已修改」只標有改的那題', () => {
    const rows = by['題目'];
    expect(rows[0]).toEqual(['題號', '代碼', '構面', '反向題', '目前題目文字', '內建題目文字', '已修改']);
    expect(rows).toHaveLength(1 + cfg.ALL_QUESTIONS.length);
    const r1 = rows.find((r) => r[1] === q1.id);
    expect(r1[0]).toBe(1);
    expect(r1[4]).toBe('線上改過的第一題');
    expect(r1[5]).toBe(builtin.questions[q1.id]);
    expect(r1[6]).toBe('是');
    expect(rows.slice(1).filter((r) => r[6] === '是')).toHaveLength(1);
    const reversed = rows.slice(1).filter((r) => r[3] === '是').length;
    expect(reversed).toBe(cfg.ALL_QUESTIONS.filter((q) => q.reversed).length);
  });

  it('評語：每個子能力三段（高／中／低）；改過的那一段標「是」', () => {
    const rows = by['子能力評語'].slice(1);
    expect(rows).toHaveLength(Object.keys(builtin.commentary).length * 3);
    const low = rows.find((r) => r[1] === sub.id && r[2] === '待加強評語');
    expect(low[3]).toBe('線上改過的待加強評語');
    expect(low[5]).toBe('是');
    expect(rows.filter((r) => r[5] === '是')).toHaveLength(1);
  });

  it('沒有發佈過線上修改：說明寫內建原文，沒有任何「已修改」', () => {
    const plain = effectiveTextSheets(cfg, builtin, null, { exportedAt: '2026-12-20T08:00:00.000Z' });
    expect(plain[0].data.flat().join(' ')).toContain('內建原文（沒有發佈過線上修改）');
    for (const s of plain.slice(1)) expect(s.data.slice(1).every((r) => r.at(-1) === '')).toBe(true);
  });

  it('風格型題庫（沒有評語與等級）：只有說明、構面、題目三個工作表，不會壞', () => {
    const disc = REGISTRY.disc;
    const s = effectiveTextSheets(disc, getBuiltinContent('disc'), null, {});
    expect(s.map((x) => x.sheet)).toEqual(expect.arrayContaining(['說明', '構面與子能力', '題目']));
    expect(s.map((x) => x.sheet)).not.toContain('等級說明');
  });

  it('真的寫成 .xlsx 再讀回來：工作表與內容都對（涵蓋中文與公式字元開頭的防呆）', async () => {
    const data = by['題目'].map((row) => row.map((v) => (v === '' || v == null ? null : { value: typeof v === 'string' && /^[=+\-@]/.test(v) ? `'${v}` : v })));
    const blob = await writeExcelFile([{ sheet: '題目', data }]).toBlob();
    const back = await readSheet(blob, '題目');
    expect(back[0]).toEqual(['題號', '代碼', '構面', '反向題', '目前題目文字', '內建題目文字', '已修改']);
    expect(back.find((r) => r[1] === q1.id)[4]).toBe('線上改過的第一題');
    expect(back.length).toBe(by['題目'].length);
  });
});

describe('downloadEffectiveText（瀏覽器下載）', () => {
  it('產生 .xlsx（zip 檔頭）、檔名含題庫簡稱與日期、下載後延遲回收暫存網址', async () => {
    const created = [];
    const clicks = [];
    const origCreate = URL.createObjectURL; const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = (b) => { created.push(b); return 'blob:fake'; };
    const revoke = vi.fn(); URL.revokeObjectURL = revoke;
    const spy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() { clicks.push({ name: this.download, href: this.href }); });
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      const blob = await downloadEffectiveText(cfg, builtin, null, { exportedAt: '2026-12-20T08:00:00.000Z' });
      expect(clicks).toHaveLength(1);
      expect(clicks[0].name).toBe(`題庫文字_${cfg.ABBR ?? cfg.ID}_20261220.xlsx`);
      expect(created[0]).toBe(blob);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      expect(String.fromCharCode(bytes[0], bytes[1])).toBe('PK');
      expect(revoke).not.toHaveBeenCalled(); // 馬上收掉會讓下載失敗／丟失檔名
      vi.advanceTimersByTime(10000);
      expect(revoke).toHaveBeenCalledWith('blob:fake');
    } finally { vi.useRealTimers(); spy.mockRestore(); URL.createObjectURL = origCreate; URL.revokeObjectURL = origRevoke; }
  });
});
