import { describe, it, expect } from 'vitest';
import { selfSubmissions, othersSummary, othersCounts, isSelf } from '../survey/utils/groupRows.js';
import { MIN_GROUP } from '../survey/utils/privacyThreshold.js';

// 作答的 userId 是填答的人，rateeId 才是被評的人：班級總覽的「成員成績」只能用自評。

let n = 0;
const sub = (userId, rateeId, raterType, total, extra = {}) => ({
  id: `s${++n}`, userId, rateeId, raterType, createdAt: new Date(2026, 10, 1, 0, n).toISOString(), result: { total }, ...extra,
});

describe('selfSubmissions', () => {
  it('只留自評；沒有 raterType 的舊資料視為自評；他評（主管／同儕／部屬）不算成員成績', () => {
    const subs = [
      sub('a', 'a', 'self', 200),
      { id: 'old', userId: 'b', createdAt: '2026-01-01T00:00:00Z', result: { total: 100 } },
      sub('m', 'a', 'manager', 150),
      sub('s1', 'a', 'subordinate', 250),
    ];
    expect(selfSubmissions(subs).map((s) => s.userId)).toEqual(['a', 'b']);
    expect(isSelf(subs[2])).toBe(false);
    expect(selfSubmissions(undefined)).toEqual([]);
  });
});

describe('othersSummary', () => {
  const subs = [
    sub('a', 'a', 'self', 300),
    sub('m', 'a', 'manager', 200),
    sub('s1', 'a', 'subordinate', 240),
    sub('s2', 'a', 'subordinate', 260),
    sub('s3', 'a', 'subordinate', 280),
    sub('a', 'p', 'subordinate', 320), // a 也是 p 的部屬
  ];

  it('某位受評者的他評：人數、平均總分、各類評分者人數；不含自評，也不含他評給別人的', () => {
    expect(othersSummary(subs, 'a')).toEqual({ count: 4, avgTotal: 245, byType: { manager: 1, peer: 0, subordinate: 3 } });
  });

  it('同一位評分者重複送出只取最新一筆', () => {
    const again = [...subs, sub('s1', 'a', 'subordinate', 100)];
    const s = othersSummary(again, 'a');
    expect(s.count).toBe(4);
    expect(s.avgTotal).toBe(Math.round(((200 + 100 + 260 + 280) / 4) * 10) / 10);
  });

  it('沒有他評回 null', () => {
    expect(othersSummary(subs, 'nobody')).toBeNull();
    expect(othersSummary([sub('a', 'a', 'self', 1)], 'a')).toBeNull();
  });
});

describe('othersSummary 的隱私門檻（與「他評收齊狀況」、個人 360° 報告同一套）', () => {
  const mk = (types) => types.flatMap(([t, n]) => Array.from({ length: n }, (_, i) => sub(`${t}${i}`, 'a', t, 280 + i)));
  const run = (types) => othersSummary([sub('a', 'a', 'self', 400), ...mk(types)], 'a');

  it('門檻是共用常數 MIN_GROUP（3）', () => { expect(MIN_GROUP).toBe(3); });

  it('1 位同儕：只回 hidden，沒有平均、人數、類型拆分', () => {
    const s = run([['peer', 1]]);
    expect(s).toEqual({ hidden: true, threshold: 3 });
    expect(Object.keys(s)).not.toContain('avgTotal');
    expect(JSON.stringify(s)).not.toMatch(/28\d|byType|count/);
  });

  it('2 位同儕：仍然 hidden', () => {
    expect(run([['peer', 2]])).toEqual({ hidden: true, threshold: 3 });
  });

  it('3 位同儕：達門檻，顯示平均與人數', () => {
    const s = run([['peer', 3]]);
    expect(s.hidden).toBeUndefined();
    expect(s.count).toBe(3);
    expect(s.avgTotal).toBe(281);
    expect(s.byType).toEqual({ manager: 0, peer: 3, subordinate: 0 });
  });

  it('只有主管 1 位：他評合計不足，hidden', () => {
    expect(run([['manager', 1]])).toEqual({ hidden: true, threshold: 3 });
  });

  it('主管 1 位＋同儕 3 位：主管不算不足，顯示', () => {
    expect(run([['manager', 1], ['peer', 3]]).count).toBe(4);
  });

  it('合計夠但某一類（同儕／部屬）有人卻不足：hidden（不把單一類的人數與分數帶進平均）', () => {
    expect(run([['manager', 1], ['peer', 2], ['subordinate', 3]])).toEqual({ hidden: true, threshold: 3 });
    expect(run([['manager', 1], ['peer', 2]])).toEqual({ hidden: true, threshold: 3 });
  });

  it('沒有他評仍回 null；othersCounts 只有人數、沒有分數（給收齊狀況面板）', () => {
    expect(run([])).toBeNull();
    const c = othersCounts([sub('a', 'a', 'self', 400), ...mk([['peer', 1]])], 'a');
    expect(c).toEqual({ count: 1, byType: { manager: 0, peer: 1, subordinate: 0 } });
    expect(JSON.stringify(c)).not.toMatch(/avg|total/);
  });
});
