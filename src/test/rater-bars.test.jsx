import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import MultiRaterDashboard from '../survey/analysis/MultiRaterDashboard.jsx';
import { planBarGroups, suppressedNote, mergedNote } from '../survey/utils/raterBars.js';
import { MIN_GROUP } from '../survey/utils/privacyThreshold.js';

const { rateeSubmissions } = vi.hoisted(() => ({ rateeSubmissions: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api: { rateeSubmissions } }));

// DEF-011：學員本人讀自己的 360°，伺服器遮蔽他評（suppressed 空殼、pooled 合併平均）後，
// 「各評測者類型分數比較」不能畫成「同儕 0%」，也不能把合併組畫成三列相同的百分比。

const dim = (id, name, avg) => ({ id, name, subtitle: name, color: '#2b6cb0', score: avg * 4, max: 20, percent: Math.round((avg / 5) * 100), average: avg, rating: { label: '熟練' } });
const dims = (avg) => ['d1', 'd2'].map((id, i) => dim(id, i ? '構面乙' : '構面甲', avg));
const result = (avg) => ({ assessmentId: 'ai-competency', total: avg * 10, dimensions: dims(avg) });
let n = 0;
const self = { id: 's', raterType: 'self', userId: 'u', rateeId: 'u', createdAt: '2020-01-01', result: result(4) }; // 80%
const real = (type, avg) => ({ id: `r${++n}`, raterType: type, userId: `anon-${n}`, userName: '匿名', rateeId: 'u', createdAt: '2020-01-02', result: result(avg) });
const stub = (type) => ({ id: `hidden-${++n}`, raterType: type, userId: 'anonymous', userName: '匿名', rateeId: 'u', suppressed: true });
const pooled = (type, avg) => ({ ...real(type, avg), pooled: true });

const show = async (list) => {
  rateeSubmissions.mockResolvedValue(list);
  const view = render(<MultiRaterDashboard rateeId="u" rateeName="小明" assessmentId="ai-competency" />);
  await screen.findByText('各評測者類型分數比較');
  return view.container;
};
// 只看「各評測者類型分數比較」這一塊（其他面板如落差表也會出現百分比）。
const bars = () => within(screen.getByText('各評測者類型分數比較').closest('div.rounded-2xl'));
// 找「獨立的 0%」（不是 80%、60% 結尾的 0%）。
const hasZeroPercent = (text) => /(^|[^\d])0%/.test(text);
beforeEach(() => { rateeSubmissions.mockReset(); n = 0; });

describe('planBarGroups（純函式）', () => {
  const types = ['self', 'manager', 'peer', 'subordinate'];
  it('沒有標記：全部逐列（教練、管理員與一般資料維持原樣）', () => {
    const r = planBarGroups({ self: [self], peer: [real('peer', 3)] }, types);
    expect(r).toEqual({ normal: ['self', 'peer'], merged: null, suppressed: null });
  });
  it('suppressed：該類不逐列，只給人數', () => {
    const r = planBarGroups({ self: [self], peer: [stub('peer'), stub('peer')] }, types);
    expect(r.normal).toEqual(['self']);
    expect(r.suppressed).toEqual({ types: ['peer'], count: 2 });
    expect(r.merged).toBeNull();
  });
  it('pooled：多個類別併成一組，人數是各類加總', () => {
    const r = planBarGroups({ self: [self], manager: [pooled('manager', 3)], peer: [pooled('peer', 3), pooled('peer', 3), pooled('peer', 3)], subordinate: [pooled('subordinate', 3)] }, types);
    expect(r.normal).toEqual(['self']);
    expect(r.merged).toEqual({ types: ['manager', 'peer', 'subordinate'], count: 5 });
  });
  it('同儕單獨呈現（3 位，沒有標記）、主管與部屬合併：兩種並存', () => {
    const r = planBarGroups({ self: [self], peer: [real('peer', 3), real('peer', 4), real('peer', 5)], manager: [pooled('manager', 3)], subordinate: [pooled('subordinate', 3), pooled('subordinate', 3)] }, types);
    expect(r.normal).toEqual(['self', 'peer']);
    expect(r.merged).toEqual({ types: ['manager', 'subordinate'], count: 3 });
  });
  it('說明文字與列印版同一套門檻（3 位）', () => {
    expect(MIN_GROUP).toBe(3);
    expect(suppressedNote(2)).toContain('少於 3 位');
    expect(suppressedNote(2)).toContain('尚未達匿名門檻');
    expect(mergedNote(['主管', '部屬'])).toContain('已合併計算');
    expect(mergedNote(['主管', '部屬'])).toContain('每類至少 3 位');
  });
});

describe('「各評測者類型分數比較」畫面', () => {
  it('同儕 1 位（空殼）：顯示「尚未達匿名門檻」，沒有「同儕」那一列，也沒有 0%', async () => {
    const c = await show([self, stub('peer')]);
    expect(c.textContent).toContain('尚未達匿名門檻');
    expect(c.textContent).toContain('他評共 1 位');
    expect(hasZeroPercent(c.textContent)).toBe(false);
    expect(bars().queryByText('同儕（1 份）')).not.toBeInTheDocument();
    // 自評仍然正常
    expect(c.textContent).toContain('80%');
  });

  it('同儕 2 位（空殼）：同上，人數寫 2', async () => {
    const c = await show([self, stub('peer'), stub('peer')]);
    expect(c.textContent).toContain('他評共 2 位');
    expect(c.textContent).toContain('尚未達匿名門檻');
    expect(hasZeroPercent(c.textContent)).toBe(false);
  });

  it('主管 1＋同儕 1＋部屬 1（合併、各拿到同一份平均）：一列「已合併」，不是三列相同百分比', async () => {
    const c = await show([self, pooled('manager', 3), pooled('peer', 3), pooled('subordinate', 3)]); // 60%
    expect(c.textContent).toContain('已合併計算');
    expect(c.textContent).toContain('主管＋同儕＋部屬（已合併計算，共 3 份）');
    // 兩個構面，每個構面只有「自評 80%」與「已合併 60%」兩列
    expect(bars().getAllByText('60%')).toHaveLength(2);
    expect(bars().getAllByText('已合併')).toHaveLength(2);
    expect(bars().queryByText('同儕')).not.toBeInTheDocument();
    expect(c.textContent).not.toContain('尚未達匿名門檻');
  });

  it('同儕 3 位單獨呈現、主管與部屬合併：同儕逐列、合併組一列', async () => {
    const c = await show([self, real('peer', 3), real('peer', 4), real('peer', 5), pooled('manager', 2), pooled('subordinate', 2), pooled('subordinate', 2)]);
    expect(bars().getAllByText('同儕').length).toBe(2); // 兩個構面各一列
    expect(bars().getAllByText('已合併')).toHaveLength(2);
    expect(c.textContent).toContain('主管＋部屬（已合併計算，共 3 份）');
  });

  it('沒有標記（教練、管理員看的資料；或每類都 ≥ 3 位）：維持原本逐列，不出現合併或匿名說明', async () => {
    const c = await show([self, real('peer', 3), real('peer', 4), real('peer', 5)]);
    expect(bars().getAllByText('同儕').length).toBe(2);
    expect(c.textContent).not.toContain('已合併');
    expect(c.textContent).not.toContain('尚未達匿名門檻');
  });

  it('教練看 1 位同儕（有分數、沒有標記）：照舊顯示該同儕的百分比（教練可見個別分數）', async () => {
    const c = await show([self, real('peer', 3)]);
    expect(bars().getAllByText('同儕').length).toBe(2);
    expect(bars().getAllByText('60%')).toHaveLength(2);
    expect(c.textContent).not.toContain('尚未達匿名門檻');
  });
});
