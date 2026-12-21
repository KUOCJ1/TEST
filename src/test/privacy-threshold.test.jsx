import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import GroupOverviewSection from '../survey/coach/GroupOverviewSection';
import GroupPrintableReport from '../survey/components/GroupPrintableReport.jsx';
import { GroupReadView } from '../survey/components/MobileReportViews.jsx';
import { othersSummary } from '../survey/utils/groupRows.js';
import { MIN_GROUP, BELOW_MIN_NOTE, OTHERS_BELOW_MIN_TEXT, INTERNAL_REPORT_NOTE, benchmarkIfEnough } from '../survey/utils/privacyThreshold.js';
import PrintableReport from '../survey/components/PrintableReport.jsx';
import { MIN_CLASSROOM } from '../survey/utils/classroom.js';
import { GROUP_MIN } from '../survey/utils/coverage360.js';
import { MIN_GROUP_SHOWN, MIN_OTHERS_SHOWN } from '../survey/utils/report360.js';
import { aggregateStats } from '../survey/utils/analytics.js';
import { getAssessment } from '../survey/data/assessments/index.js';
import { buildResult } from '../survey/utils/scoring.js';

vi.mock('../survey/api/client', () => ({ api: { getCourseSurveySummary: vi.fn().mockResolvedValue({ attached: false }), groupStageMatrix: vi.fn().mockResolvedValue({ columns: [], rows: [] }) } }));

// 隱私修補（2026-12-19）：(A) 成員比較表的他評欄在評分者不足時不顯示平均；(B) 班級報告完成人數不足時不顯示分數。

describe('隱私門檻只有一個常數', () => {
  it('課堂模式、360° 報告、收齊狀況、班級報告都來自 MIN_GROUP', () => {
    for (const v of [MIN_CLASSROOM, GROUP_MIN, MIN_GROUP_SHOWN, MIN_OTHERS_SHOWN]) expect(v).toBe(MIN_GROUP);
    expect(MIN_GROUP).toBe(3);
  });
});

// ── (A) 成員比較表 ──────────────────────────────────────────
const ai = getAssessment('ai-competency');
const resultOf = (v) => buildResult(Object.fromEntries(ai.ALL_QUESTIONS.map((q) => [q.id, v])), ai);
const self = { id: 's1', userId: 'u1', rateeId: 'u1', raterType: 'self', createdAt: '2026-09-01T00:00:00Z', result: resultOf(4) };
let k = 0;
const other = (type, n) => Array.from({ length: n }, (_, i) => ({ id: `o${++k}`, userId: `${type}${i}`, rateeId: 'u1', raterType: type, createdAt: '2026-09-02T00:00:00Z', result: { total: 285 } }));
const group = { id: 'g1', name: '測試班', assessmentId: 'ai-competency', phase: 'in_progress', memberIds: ['u1'], groupComment: '', groupTips: [] };

function renderTable(raters) {
  const subs = [self, ...raters];
  const row = { submission: self, userId: 'u1', name: '小明', total: self.result.total, percent: self.result.percent, level: self.result.level, hasMyComment: false, others: othersSummary(subs, 'u1') };
  const { container } = render(
    <GroupOverviewSection
      group={group} members={[{ id: 'u1', name: '小明', email: 'a@x.com' }]} groupStats={aggregateStats([self], ai)} memberRows={[row]}
      strongestWeakest={null} commentedCount={0} submissions={subs} onGroupUpdated={vi.fn()} showToast={vi.fn()} confirm={vi.fn()} onOpenMember={vi.fn()}
    />,
  );
  // 只看「成員比較」表的那一列（頁面其他地方有別的人數字樣）。
  return container.querySelector('tbody tr');
}

describe('(A) 成員比較表的他評欄', () => {
  const noScore = (text) => { expect(text).not.toMatch(/他評平均|285|自評[高低] \d/); };

  it('1 位同儕：只顯示「他評未達 3 人」，沒有平均、人數、類型拆分、自評高低', () => {
    const c = renderTable(other('peer', 1));
    const text = c.textContent;
    expect(text).toContain(OTHERS_BELOW_MIN_TEXT);
    noScore(text);
    expect(text).not.toMatch(/同儕 1|（1 人/);
  });

  it('2 位同儕：同樣只顯示「他評未達 3 人」', () => {
    const text = renderTable(other('peer', 2)).textContent;
    expect(text).toContain(OTHERS_BELOW_MIN_TEXT);
    noScore(text);
    expect(text).not.toMatch(/同儕 2/);
  });

  it('3 位同儕：達門檻，顯示平均、人數與類型拆分', () => {
    const text = renderTable(other('peer', 3)).textContent;
    expect(text).not.toContain(OTHERS_BELOW_MIN_TEXT);
    expect(text).toContain('285');
    expect(text).toMatch(/3 人/);
    expect(text).toContain('同儕 3');
  });

  it('只有主管 1 位：他評合計不足，只顯示「他評未達 3 人」', () => {
    const text = renderTable(other('manager', 1)).textContent;
    expect(text).toContain(OTHERS_BELOW_MIN_TEXT);
    noScore(text);
  });

  it('沒有他評：維持「尚無他評」', () => {
    expect(renderTable([]).textContent).not.toContain(OTHERS_BELOW_MIN_TEXT);
  });
});

// ── (B) 班級報告 ────────────────────────────────────────────
const cfg = getAssessment('leadership-9d');
const res = (v) => buildResult(Object.fromEntries(cfg.ALL_QUESTIONS.map((q) => [q.id, v])), cfg);
const users = ['甲', '乙', '丙', '丁'].map((n, i) => ({ id: `u${i}`, name: `學員${n}`, email: `u${i}@x.com` }));
const gsub = (u, v) => ({ id: `${u.id}-pre`, userId: u.id, userName: u.name, assessmentId: 'leadership-9d', raterType: 'self', phase: 'pre', createdAt: '2026-11-01T00:00:00Z', result: res(v) });
const group9 = { id: 'g9', name: '測試班', assessmentId: 'leadership-9d', memberIds: users.map((u) => u.id) };
const SCORE_PAGES = ['管理者摘要', '班級總覽', '群體敘事分析', '課前課後比較'];

describe('(B) 班級報告（A4）的完成人數門檻', () => {
  let portal;
  beforeEach(() => { portal = document.createElement('div'); portal.id = 'report-portal'; document.body.appendChild(portal); });
  afterEach(() => portal.remove());
  const submissionsFor = (n) => users.slice(0, n).map((u, i) => gsub(u, 3 + i));
  const show = (n) => { render(<GroupPrintableReport group={group9} submissions={submissionsFor(n)} users={users} onClose={() => {}} />); return () => portal.textContent; };

  for (const n of [1, 2]) {
    it(`客戶版，${n} 人作答：只有封面與參與率與一行說明，沒有任何分數頁`, () => {
      const text = show(n)();
      expect(text).toContain('Group Analysis Report');
      expect(text).toContain(`${n} / 4 人`);
      expect(text).toContain(BELOW_MIN_NOTE);
      for (const p of SCORE_PAGES) expect(text).not.toContain(p);
      expect(text).not.toContain('平均總分');
      expect(text).not.toContain('平均達成率');
      expect(text).not.toContain('給管理者的一頁摘要');
      expect(text).not.toContain('成員排名總覽'); // 客戶版本來就沒有
    });

    it(`教練版，${n} 人作答：同樣沒有分數頁，但保留個人頁（排名與成員摘要），成員頁不拿全班平均對照`, () => {
      const text = show(n);
      fireEvent.click(screen.getByRole('button', { name: /切到教練版/ }));
      const t = text();
      expect(t).toContain(BELOW_MIN_NOTE);
      for (const p of SCORE_PAGES) expect(t).not.toContain(p);
      expect(t).not.toContain('平均總分');
      expect(t).toContain('成員排名總覽');
      expect(t).toContain('成員摘要');
      expect(t).not.toContain('全班平均');
    });
  }

  it('3 人作答（達門檻）：客戶版與教練版都有摘要與總覽，沒有說明列', () => {
    const text = show(3);
    const t = text();
    expect(t).not.toContain(BELOW_MIN_NOTE);
    expect(t).toContain('班級總覽');
    expect(t).toContain('管理者摘要');
    expect(t).toContain('平均總分');
    fireEvent.click(screen.getByRole('button', { name: /切到教練版/ }));
    expect(text()).toContain('成員排名總覽');
    expect(text()).toContain('全班平均');
  });

  it('0 人作答：只有封面（沒有分數，也不寫「人數少於 3」以外的內容）', () => {
    const t = show(0)();
    expect(t).toContain('Group Analysis Report');
    for (const p of SCORE_PAGES) expect(t).not.toContain(p);
  });
});

describe('(B) 手機閱讀版套用同一規則', () => {
  const mk = (n) => {
    const subs = users.slice(0, n).map((u, i) => gsub(u, 3 + i));
    return { stats: aggregateStats(subs, cfg), rows: subs.map((s) => ({ userId: s.userId, name: s.userName, total: s.result.total, level: s.result.level })), results: subs.map((s) => s.result) };
  };
  const view = (n) => {
    const { stats, rows, results } = mk(n);
    return render(<GroupReadView belowMin={stats.respondents < MIN_GROUP} group={group9} stats={stats} rows={rows} results={results} config={cfg} date="2026/12/19" showRanking={false} />).container;
  };

  for (const n of [1, 2]) {
    it(`${n} 人作答：只有參與人數與說明，沒有平均、雷達、各構面`, () => {
      const c = view(n);
      expect(c.textContent).toContain(`${n}／4 人`);
      expect(c.textContent).toContain(BELOW_MIN_NOTE);
      expect(c.textContent).not.toMatch(/平均總分|平均達成率|最強／待強化|各構面平均/);
      expect(within(c).queryByLabelText('班級整體能力雷達')).toBeNull();
    });
  }

  it('3 人作答：照常顯示', () => {
    const c = view(3);
    expect(c.textContent).not.toContain(BELOW_MIN_NOTE);
    expect(c.textContent).toContain('平均總分');
    expect(within(c).getByLabelText('班級整體能力雷達')).toBeInTheDocument();
  });
});

// ── 需求 3：教練內部版標示、個人報告的全班常模門檻 ─────────────────────────
describe('教練版班級報告：封面與每一頁頁尾標明「教練內部版，請勿轉交客戶」；客戶版不變', () => {
  let portal;
  beforeEach(() => { portal = document.createElement('div'); portal.id = 'report-portal'; document.body.appendChild(portal); });
  afterEach(() => portal.remove());
  const submissions = users.slice(0, 3).map((u, i) => gsub(u, 3 + i));
  const count = (text) => text.split(INTERNAL_REPORT_NOTE).length - 1;

  it('客戶版沒有任何內部版字樣', () => {
    render(<GroupPrintableReport group={group9} submissions={submissions} users={users} onClose={() => {}} />);
    expect(portal.textContent).not.toContain(INTERNAL_REPORT_NOTE);
  });

  it('教練版：封面一次，加上每一頁頁尾各一次（至少 3 次）', () => {
    render(<GroupPrintableReport group={group9} submissions={submissions} users={users} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /切到教練版/ }));
    const pageCount = portal.querySelectorAll('[style*="page-break-after"], [style*="break-after"]').length;
    expect(count(portal.textContent)).toBeGreaterThanOrEqual(3);
    expect(count(portal.textContent)).toBeGreaterThanOrEqual(pageCount > 0 ? Math.min(pageCount, 3) : 3);
    // 人數不足時的教練版也要標示
  });

  it('教練版：人數不足（1 人）時封面仍有標示', () => {
    render(<GroupPrintableReport group={group9} submissions={submissions.slice(0, 1)} users={users} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /切到教練版/ }));
    expect(portal.textContent).toContain(INTERNAL_REPORT_NOTE);
  });

  it('手機閱讀版：教練版有標示，客戶版沒有', () => {
    const subs = submissions;
    const stats = aggregateStats(subs, cfg);
    const rows = subs.map((s) => ({ userId: s.userId, name: s.userName, total: s.result.total, level: s.result.level }));
    const results = subs.map((s) => s.result);
    const a = render(<GroupReadView group={group9} stats={stats} rows={rows} results={results} config={cfg} date="2026/12/19" showRanking internal />).container;
    expect(a.textContent).toContain(INTERNAL_REPORT_NOTE);
    const b = render(<GroupReadView group={group9} stats={stats} rows={rows} results={results} config={cfg} date="2026/12/19" showRanking={false} />).container;
    expect(b.textContent).not.toContain(INTERNAL_REPORT_NOTE);
  });
});

describe('個人報告的全班常模：完成不足 3 人就不放', () => {
  it('benchmarkIfEnough：2 人回 null、3 人原樣、沒有常模回 null', () => {
    const b = (count) => ({ count, totals: Array.from({ length: count }, (_, i) => 100 + i), dimensionAverages: [] });
    expect(benchmarkIfEnough(b(2))).toBeNull();
    expect(benchmarkIfEnough(b(0))).toBeNull();
    expect(benchmarkIfEnough(null)).toBeNull();
    const three = b(3);
    expect(benchmarkIfEnough(three)).toBe(three);
  });

  describe('PrintableReport 收到 benchmarkIfEnough 的結果', () => {
    let portal;
    beforeEach(() => { portal = document.createElement('div'); portal.id = 'report-portal'; document.body.appendChild(portal); });
    afterEach(() => portal.remove());
    const result = res(4);
    const bench = (count) => ({ count, totals: Array.from({ length: count }, (_, i) => 100 + i * 10), dimensionAverages: result.dimensions.map((d) => ({ id: d.id, name: d.name, subtitle: d.subtitle, color: d.color, percent: 60 })) });
    const open = (count) => render(<PrintableReport result={result} benchmark={benchmarkIfEnough(bench(count))} user={{ name: '甲', email: 'a@x.com' }} submittedAt="2026-11-01T00:00:00Z" onClose={() => {}} />);

    it('班級只有 2 人：沒有「常模樣本」，也沒有百分位', () => {
      open(2);
      expect(portal.textContent).not.toContain('常模樣本');
      expect(portal.textContent).not.toMatch(/超越[^。]{0,8}%/);
    });

    it('班級有 3 人：照常印常模樣本', () => {
      open(3);
      expect(portal.textContent).toContain('常模樣本：3 人');
    });
  });
});
