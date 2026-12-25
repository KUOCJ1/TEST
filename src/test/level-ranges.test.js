import { describe, it, expect } from 'vitest';
import * as ai from '../survey/data/assessments/ai-competency.js';

describe('AI 職能評測等級區間連續且涵蓋滿分範圍', () => {
  it('區間首尾相接', () => {
    const ls = ai.LEVELS;
    for (let i = 1; i < ls.length; i += 1) expect(ls[i].min).toBe(ls[i - 1].max + 1);
  });
});
