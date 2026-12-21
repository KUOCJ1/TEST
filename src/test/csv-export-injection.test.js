import { describe, it, expect } from 'vitest';
import { buildCsvText, neutralizeCell } from '../survey/utils/csvExport';

describe('CSV 公式注入防護（DEF-006）', () => {
  it('以 = + - @ Tab CR 開頭的文字會被補上單引號', () => {
    for (const bad of ['=HYPERLINK("http://x","a")', '+1', '-2+3', '@SUM(A1)', '\t=cmd', '\r=cmd']) {
      expect(neutralizeCell(bad), bad).toBe(`'${bad}`);
    }
  });

  it('純數字（含負數、小數、數字型別）維持數字，不補單引號', () => {
    expect(neutralizeCell(-3.5)).toBe('-3.5');
    expect(neutralizeCell('-3.5')).toBe('-3.5');
    expect(neutralizeCell('42')).toBe('42');
    expect(neutralizeCell(0)).toBe('0');
    expect(neutralizeCell('12.50')).toBe('12.50');
  });

  it('一般文字、空值、百分比、中文原樣；開頭不是觸發字元的不動', () => {
    expect(neutralizeCell('王小明')).toBe('王小明');
    expect(neutralizeCell('85%')).toBe('85%');
    expect(neutralizeCell(undefined)).toBe('');
    expect(neutralizeCell(null)).toBe('');
    expect(neutralizeCell('a=b')).toBe('a=b');
  });

  it('輸出：欄位順序與雙引號包法不變，危險儲存格被中和、雙引號照舊轉義', () => {
    const rows = [['姓名', '總分'], ['=HYPERLINK("http://x","a")', -3.5], ['王"小"明', '+1']];
    const csv = buildCsvText(rows);
    expect(csv).toBe([
      '"姓名","總分"',
      '"\'=HYPERLINK(""http://x"",""a"")","-3.5"',
      '"王""小""明","\'+1"',
    ].join('\n'));
  });
});
