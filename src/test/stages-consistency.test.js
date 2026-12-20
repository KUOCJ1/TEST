import { describe, it, expect } from 'vitest';
import { deriveLegacyStages as feDerive, effectiveStages as feStages, assessmentStages, stageState, postOpensAt, toYmd as feYmd, STAGE_TYPES as feTypes, STAGE_TYPE_LABEL as feLabels } from '../survey/utils/stages.js';
import { deriveLegacyStages as beDerive, stagesOf as beStages, datesFromStages, STAGE_TYPES as beTypes, STAGE_TYPE_LABEL as beLabels, toYmd as beYmd, STAGE_PRESETS, generateStages } from '../../server/src/lib/stages.js';
import { retestDueAt } from '../survey/utils/nextStep.js';

// 前後端各有一份階段推算（和 MIN_GROUP 同樣的做法）：兩邊必須給出一樣的結果。
describe('階段：前後端一致', () => {
  it('類型與名稱一樣', () => {
    expect(feTypes).toEqual(beTypes);
    expect(feLabels).toEqual(beLabels);
  });
  it('toYmd：含時間的 ISO 換成台灣當地日期', () => {
    for (const v of ['2027-03-01', '2027-03-01T17:00:00.000Z', '2027-03-01T15:59:59Z', 'bad', '', null]) expect(feYmd(v)).toBe(beYmd(v));
  });
  it('舊班推算一樣（含只有一個日期、沒有日期）', () => {
    for (const g of [{ startDate: '2027-03-01', endDate: '2027-03-31' }, { startDate: '2027-03-01T10:00:00Z', endDate: null }, { endDate: '2027-03-31' }, {}]) {
      expect(feDerive(g)).toEqual(beDerive(g));
      expect(feStages(g)).toEqual(beStages(g));
    }
  });
  it('有階段時依 order 排序、評測期間不含結案報告與選填階段', () => {
    const stages = generateStages(STAGE_PRESETS.workshop.stages, '2027-06-15').reverse();
    const g = { stages };
    expect(feStages(g)).toEqual(beStages(g));
    const core = assessmentStages(feStages(g));
    expect(core.map((s) => s.type)).not.toContain('report');
    expect(core.map((s) => s.type)).not.toContain('followup');
    expect(core.map((s) => s.endDate).sort().at(-1)).toBe(datesFromStages(beStages(g)).endDate);
  });
});

describe('階段：狀態與複測開放日', () => {
  const s = { startDate: '2027-03-10', endDate: '2027-03-12' };
  it('stageState：未到／進行中／已過（以台灣當地日期的整天計）', () => {
    expect(stageState(s, new Date('2027-03-09T15:59:00Z'))).toBe('upcoming'); // 台灣 3/9 23:59
    expect(stageState(s, new Date('2027-03-09T16:00:00Z'))).toBe('current'); // 台灣 3/10 00:00
    expect(stageState(s, new Date('2027-03-12T15:59:00Z'))).toBe('current'); // 台灣 3/12 23:59
    expect(stageState(s, new Date('2027-03-12T16:00:00Z'))).toBe('past');
  });
  it('課後複測開放日：有 post 階段看階段開始日；沒有階段沿用「課前 +21 天、截止前 7 天取早」', () => {
    const post = { id: 'p', name: '課後', type: 'post', order: 0, startDate: '2027-07-06', endDate: '2027-07-18', optional: false };
    expect(postOpensAt({ stages: [post] })).toBe(new Date('2027-07-06T00:00:00+08:00').getTime());
    expect(postOpensAt({ startDate: '2027-01-01' })).toBeNull();
    expect(postOpensAt({ stages: [{ ...post, type: 'pre' }] })).toBeNull();
    const group = { id: 'g', stages: [post] };
    const pre = [{ raterType: 'self', groupId: 'g', phase: 'pre', createdAt: '2027-07-01T00:00:00Z' }];
    expect(retestDueAt(pre, group)).toBe(new Date('2027-07-06T00:00:00+08:00').getTime()); // 不看個人課前日
    const legacy = { id: 'g', endDate: '2027-12-31' };
    expect(retestDueAt(pre, legacy)).toBe(new Date('2027-07-01T00:00:00Z').getTime() + 21 * 86400000);
  });
});
