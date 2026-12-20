import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import GroupPrintableReport from '../survey/components/GroupPrintableReport.jsx';
import { buildGroupNarrative } from '../survey/utils/narrative.js';
import { buildExecutiveSummary } from '../survey/utils/groupSummary.js';
import { aggregateStats, latestPerUser } from '../survey/utils/analytics.js';
import { rankDimensions, pickStrengthsAndPriorities } from '../survey/utils/dimensionRanking.js';
import { dimLabel, englishAlias } from '../survey/utils/dimensionLabel.js';
import { getAssessment, REGISTRY } from '../survey/data/assessments/index.js';
import { buildResult } from '../survey/utils/scoring.js';

vi.mock('../survey/api/client', () => ({ api: { getCourseSurveySummary: vi.fn().mockResolvedValue({ attached: false }) } }));

// C1：客戶版班級報告——圖表與表格一律中文構面名；群體敘事開頭與摘要頁用同一套構面排序；敘事模板的描述屬於該構面。
const cfg = getAssessment('leadership-9d');
// 讓不同構面有不同高低：依題目所屬構面給分，構面順序決定分數（有明顯的優勢與弱項）。
const dimScore = (dimId) => {
  const i = cfg.DIMENSIONS.findIndex((d) => d.id === dimId);
  return [2, 5, 3, 4, 1, 5, 2, 4, 3][i] ?? 3;
};
const dimOfQ = (q) => cfg.DIMENSIONS.find((d) => (d.subDimensions ?? []).some((s) => (s.questions ?? s.items ?? []).includes?.(q.id) || s.id === q.subDimensionId || s.id === q.subId))?.id;
function answersFor(offset) {
  const a = {};
  for (const q of cfg.ALL_QUESTIONS) {
    const dimId = q.dimensionId ?? q.dimId ?? dimOfQ(q);
    a[q.id] = Math.max(1, Math.min(5, dimScore(dimId) + offset));
  }
  return a;
}
const users = ['甲', '乙', '丙', '丁', '戊'].map((n, i) => ({ id: `u${i}`, name: `學員${n}`, email: `u${i}@x.com` }));
const subs = users.map((u, i) => ({ id: `s${i}`, userId: u.id, userName: u.name, assessmentId: 'leadership-9d', raterType: 'self', phase: 'pre', createdAt: `2026-11-0${i + 1}T00:00:00Z`, result: buildResult(answersFor(0), cfg) }));
const group = { id: 'g1', name: '測試班', assessmentId: 'leadership-9d', memberIds: users.map((u) => u.id) };

describe('C1：構面名稱一律中文', () => {
  it('dimLabel／englishAlias：副標是英文時中文名當主角、英文當別名；副標本來是中文就維持原樣', () => {
    const en = { name: '溝通力', subtitle: 'Communication' };
    expect(dimLabel(en)).toBe('溝通力');
    expect(englishAlias(en)).toBe('Communication');
    const zh = { name: '工具認知與基礎操作', subtitle: '基礎力' };
    expect(dimLabel(zh)).toBe('基礎力');
    expect(englishAlias(zh)).toBeNull();
    expect(englishAlias({ name: 'x' })).toBeNull();
  });

  describe('列印版', () => {
    let portal;
    beforeEach(() => { portal = document.createElement('div'); portal.id = 'report-portal'; document.body.appendChild(portal); });
    afterEach(() => portal.remove());

    it('客戶版：雷達圖與數值表都是中文構面名，沒有 Communication、Task Management 這類英文；英文只在表格下方的註腳', () => {
      render(<GroupPrintableReport group={group} submissions={subs} users={users} onClose={() => {}} />);
      const svgText = [...portal.querySelectorAll('svg text')].map((t) => t.textContent).join('|');
      for (const d of cfg.DIMENSIONS) expect(svgText, `雷達圖要有「${d.name}」`).toContain(d.name);
      expect(svgText).not.toMatch(/Communication|Task Management|Execution|Critical Thinking/);
      // 數值表（總覽頁）：中文名，英文不在列裡，只在註腳。
      const text = portal.textContent;
      expect(text).toContain('構面英文名稱對照：');
      const foot = text.slice(text.indexOf('構面英文名稱對照：'));
      expect(foot).toContain('溝通力＝Communication');
      expect(foot).toContain('任務管理＝Task Management');
      const beforeFoot = text.slice(0, text.indexOf('構面英文名稱對照：'));
      const overview = beforeFoot.slice(beforeFoot.indexOf('構面平均達成率'));
      expect(overview).not.toMatch(/Communication|Task Management/);
    });

    it('副標本來就是中文的題庫（AI 職能）：不出現英文註腳，也不被改動', () => {
      const ai = getAssessment('ai-competency');
      const aiRes = buildResult(Object.fromEntries(ai.ALL_QUESTIONS.map((q) => [q.id, 3])), ai);
      const aiSubs = users.map((u, i) => ({ id: `a${i}`, userId: u.id, userName: u.name, assessmentId: 'ai-competency', raterType: 'self', phase: 'pre', createdAt: '2026-11-01T00:00:00Z', result: aiRes }));
      render(<GroupPrintableReport group={{ ...group, assessmentId: 'ai-competency' }} submissions={aiSubs} users={users} onClose={() => {}} />);
      expect(portal.textContent).not.toContain('構面英文名稱對照');
      expect(portal.textContent).toContain('基礎力');
    });
  });
});

describe('C1：雷達圖的螢幕閱讀器表格不會撐寬頁面', () => {
  it('數值表外面包一層 sr-only 的 div（table 本身不受 1px 寬度限制，內容長了手機會多出橫向捲動）；英文別名在列標題裡', async () => {
    const { default: RadarChart } = await import('../survey/components/RadarChart.jsx');
    const dims = cfg.DIMENSIONS.map((d, i) => ({ id: d.id, name: d.name, subtitle: d.subtitle, color: '#123456', percent: 40 + i * 5 }));
    const { container } = render(<RadarChart dimensions={dims} friendly />);
    const table = container.querySelector('table');
    expect(table).not.toBeNull();
    expect(table.parentElement.className).toContain('sr-only');
    expect(table.className).not.toContain('sr-only');
    const rowHeaders = [...table.querySelectorAll('tbody th')].map((th) => th.textContent);
    expect(rowHeaders[0]).toBe('溝通力（Communication）');
  });
});

describe('C1：群體敘事與摘要頁用同一套構面排序', () => {
  const latest = latestPerUser(subs);
  const results = latest.map((s) => s.result);
  const stats = aggregateStats(subs, cfg);
  const summary = buildExecutiveSummary({ stats, memberCount: users.length, prepost: null });
  const narrative = buildGroupNarrative(results, cfg);

  it('測試資料本身有意義：各構面分數有明顯高低，不是全部同分（同分的話排序只剩題庫順序，測不出東西）', () => {
    const pcts = stats.dimensionAverages.map((d) => d.percent);
    expect(new Set(pcts).size).toBeGreaterThanOrEqual(4);
    expect(Math.max(...pcts) - Math.min(...pcts)).toBeGreaterThanOrEqual(40);
  });

  it('rankDimensions／pickStrengthsAndPriorities：由高到低、同分維持原順序；優先發展是最低三個且最弱的排最前', () => {
    const dims = [{ id: 'a', percent: 50 }, { id: 'b', percent: 80 }, { id: 'c', percent: 50 }, { id: 'd', percent: 20 }, { id: 'e', percent: 90 }];
    expect(rankDimensions(dims).map((d) => d.id)).toEqual(['e', 'b', 'a', 'c', 'd']);
    const p = pickStrengthsAndPriorities(dims);
    expect(p.strengths.map((d) => d.id)).toEqual(['e', 'b', 'a']);
    expect(p.priorities.map((d) => d.id)).toEqual(['d', 'c', 'a']);
    expect(pickStrengthsAndPriorities(dims.slice(0, 3)).priorities).toEqual([]);
  });

  it('敘事開頭的「集體優勢」是摘要頁前兩個優勢構面、「最需投資」是前兩個優先發展構面（用的是構面名，不是題目層級的子能力名）', () => {
    expect(narrative).not.toBeNull();
    const [s1, s2] = summary.strengths.map(dimLabel);
    const [p1, p2] = summary.priorities.map(dimLabel);
    for (const name of [s1, s2, p1, p2]) expect(narrative.overall, `開頭應出現「${name}」`).toContain(`「${name}」`);
    // 開頭不能再出現子能力名稱（例如「採取行動」「使命承諾」）
    const subNames = cfg.DIMENSIONS.flatMap((d) => (d.subDimensions ?? []).map((x) => x.name));
    for (const n of subNames) expect(narrative.overall, `開頭不該出現子能力「${n}」`).not.toContain(`「${n}」`);
  });

  it('優勢在前、需投資在後：開頭裡優勢構面的出現順序早於優先發展構面（兩頁方向不矛盾）', () => {
    const idx = (n) => narrative.overall.indexOf(`「${n}」`);
    const strengthNames = summary.strengths.slice(0, 2).map(dimLabel);
    const priorityNames = summary.priorities.slice(0, 2).map(dimLabel);
    for (const s of strengthNames) for (const p of priorityNames) expect(idx(s), `${s} 應該在 ${p} 前面`).toBeLessThan(idx(p));
    // 同一個構面不會同時是優勢與需投資
    expect(strengthNames.filter((n) => priorityNames.includes(n))).toEqual([]);
  });

  it('敘事其餘各構面段落仍在，題目層級的觀察留在各構面自己的段落', () => {
    expect(narrative.dimensions.length).toBeGreaterThan(0);
    for (const d of narrative.dimensions) expect(d.text.length).toBeGreaterThan(10);
  });
});

describe('C1：敘事模板的描述屬於該構面（所有有敘事評語的題庫）', () => {
  // 「這句話其實是在講別的構面」的詞：每個構面不該出現的詞。發現新的錯放時加在這裡。
  const NOT_THIS_DIMENSION = {
    'task-management': ['學習新知', '學習力'], // 學習屬於自我成長／應變與創新
    execution: ['果斷決策'], // 決策屬於思辨與決策
  };
  const withCommentary = Object.entries(REGISTRY).filter(([, c]) => c.COMMENTARY && c.DIMENSIONS);

  it('至少涵蓋 L9D 與八大構面', () => {
    const names = withCommentary.map(([id]) => id);
    expect(names).toContain('leadership-9d');
    expect(names).toContain('leadership-360-70');
  });

  for (const [id, c] of withCommentary) {
    it(`${id}：構面與子能力的評語沒有出現其他構面的描述`, () => {
      for (const d of c.DIMENSIONS) {
        const banned = NOT_THIS_DIMENSION[d.id] ?? [];
        const texts = [
          ...Object.values(c.DIMENSION_COMMENTARY?.[d.id] ?? {}),
          ...(d.subDimensions ?? []).flatMap((s) => Object.values(c.COMMENTARY[s.id] ?? {})),
        ];
        for (const t of texts) for (const w of banned) expect(t, `${id}／${d.name} 不該出現「${w}」：${t}`).not.toContain(w);
      }
    });

    it(`${id}：每個子能力的高／中／低三段評語都有，而且沒有構面裡不存在的孤兒評語`, () => {
      const subIds = new Set();
      for (const d of c.DIMENSIONS) for (const s of d.subDimensions ?? []) {
        subIds.add(s.id);
        for (const band of ['high', 'mid', 'low']) expect(c.COMMENTARY[s.id]?.[band], `${id}／${s.id}／${band}`).toBeTruthy();
      }
      expect(Object.keys(c.COMMENTARY).filter((k) => !subIds.has(k)), `${id} 有沒有對應構面的評語`).toEqual([]);
    });
  }
});
