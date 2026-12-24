import { describe, it, expect } from 'vitest';
import { isComparable, mainVersion, benchmarkFor } from '../survey/utils/comparable.js';
import * as server from '../../server/src/lib/comparable.js';
import { aggregateStats, computeGroupGain } from '../survey/utils/analytics.js';
import { buildPrePost } from '../survey/utils/prePost.js';
import { getAssessment } from '../survey/data/assessments/index.js';
import { buildResult } from '../survey/utils/scoring.js';

const cfg = getAssessment('ai-competency');
const answers = (v) => Object.fromEntries(cfg.DIMENSIONS.flatMap((d) => d.questions).map((q) => [q.id, v]));
let n = 0;
const sub = (userId, phase, v) => ({ id: `s${n += 1}`, userId, phase, createdAt: new Date(2026, 0, n).toISOString(), result: buildResult(answers(v), cfg) });
// 改版前 37 題：沒有 itemVersion、滿分 185
const old = (userId, phase, total) => {
  const s = sub(userId, phase, 3);
  const { itemVersion, ...r } = s.result; // eslint-disable-line no-unused-vars
  return { ...s, result: { ...r, total, maxScore: 185 } };
};

describe('題庫版本不混算', () => {
  it('前後端規則一致', () => {
    const cases = [[{ itemVersion: 'a', maxScore: 1 }, { itemVersion: 'b', maxScore: 1 }], [{ itemVersion: 'a' }, { itemVersion: 'a' }], [{ maxScore: 185 }, { itemVersion: 'a', maxScore: 240 }], [{ maxScore: 240 }, { itemVersion: 'a', maxScore: 240 }], [{}, { maxScore: 5 }]];
    const want = [false, true, false, true, true];
    cases.forEach(([a, b], i) => {
      expect(isComparable({ result: a }, { result: b })).toBe(want[i]);
      expect(server.isComparable({ result: a }, { result: b })).toBe(want[i]);
    });
  });

  it('班級平均只算人數最多的一版，完成人數仍含全部', () => {
    const subs = [sub('a', 'pre', 4), sub('b', 'pre', 4), sub('c', 'pre', 4), old('d', 'pre', 50)];
    const s = aggregateStats(subs, cfg);
    expect([s.respondents, s.completed, s.excludedOldVersion]).toEqual([3, 4, 1]);
    expect(s.avgTotal).toBe(subs[0].result.total);
    expect(server.mainVersion(subs)).toHaveLength(3);
    expect(mainVersion([])).toEqual({ main: [], excluded: 0 });
  });

  it('課前舊版、課後新版的人不算成長', () => {
    const subs = [old('a', 'pre', 60), sub('a', 'post', 4), sub('b', 'pre', 3), sub('b', 'post', 4)];
    expect(computeGroupGain(subs, cfg).pairedCount).toBe(1);
    expect(computeGroupGain(subs.slice(0, 2), cfg)).toBeNull();
    const pp = buildPrePost(subs, cfg, []);
    expect(pp.paired.n).toBe(1);
    expect(pp.excludedOldVersion).toBe(1);
  });

  it('常模和結果不同版時不比百分位', () => {
    const r = old('a', 'pre', 60).result;
    expect(benchmarkFor(r, { maxScore: 240, itemVersion: 'x', totals: [1, 2, 3] })).toBeNull();
    expect(benchmarkFor(r, { maxScore: 185, totals: [1, 2, 3] })).not.toBeNull();
    expect(benchmarkFor(r, null)).toBeNull();
  });
});

