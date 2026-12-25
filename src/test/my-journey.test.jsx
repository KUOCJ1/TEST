import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import GroupStatusBar from '../survey/components/GroupStatusBar.jsx';
import { journeyStages, currentJourneyStage, daysLeft } from '../survey/utils/journey.js';
import { thisWeekLine, NEXT_STEP_TITLE } from '../survey/utils/nextStepText.js';

// T6：學員端「我的旅程」。時間固定 2027-06-20 12:00（台灣）。
const NOW = new Date('2027-06-20T04:00:00Z');
const DAY = 86400000;
const ymd = (d) => new Date(NOW.getTime() + d * DAY + 8 * 3600000).toISOString().slice(0, 10);
const st = (id, type, a, b, extra = {}) => ({ id, name: id, type, order: 0, startDate: ymd(a), endDate: ymd(b), optional: false, ...extra });
const group = (stages, extra = {}) => ({ id: 'g1', name: '示範班', coachName: '王教練', phase: 'in_progress', assessmentId: 'ai-competency', stages: stages.map((s, i) => ({ ...s, order: i })), ...extra });
const sub = (phase) => ({ groupId: 'g1', raterType: 'self', phase });
const STAGES = [st('名單與報到', 'roster', -12, -6), st('課前評測', 'pre', -5, 3), st('上課', 'session', 6, 6), st('目標設定', 'goal', 6, 12), st('課後複測', 'post', 20, 30), st('追蹤', 'followup', 40, 70, { optional: true })];

describe('journeyStages 自己的狀態', () => {
  it('只用自己看得到的資料：名單＝已完成；課前看自己的作答；上課、追蹤只顯示日期', () => {
    const s = journeyStages(group(STAGES), { mySubmissions: [], goals: [] }, NOW);
    const by = Object.fromEntries(s.map((x) => [x.id, x.status]));
    expect(by['名單與報到']).toBe('done');
    expect(by['課前評測']).toBe('soon'); // 3 天內截止、還沒做
    expect(by['上課']).toBe('info');
    expect(by['目標設定']).toBe('upcoming');
    expect(by['課後複測']).toBe('upcoming');
    expect(by['追蹤']).toBe('info');
  });
  it('做完課前＝已完成；過了截止還沒做＝已過截止日（不用紅色）；選填過期不催', () => {
    const done = journeyStages(group(STAGES), { mySubmissions: [sub('pre')], goals: [] }, NOW);
    expect(done.find((x) => x.id === '課前評測').status).toBe('done');
    const late = journeyStages(group([st('課前評測', 'pre', -12, -5), st('選填課後', 'post', -12, -5, { optional: true })]), { mySubmissions: [], goals: [] }, NOW);
    expect(late[0].status).toBe('overdue');
    expect(late[1].status).toBe('info');
  });
  it('目標設定：自己有這份評量的目標＝已完成', () => {
    const s = journeyStages(group([st('目標設定', 'goal', -3, 12)]), { mySubmissions: [], goals: [{ assessmentId: 'ai-competency' }] }, NOW);
    expect(s[0].status).toBe('done');
    expect(journeyStages(group([st('目標設定', 'goal', -3, 12)]), { mySubmissions: [], goals: [{ assessmentId: 'other' }] }, NOW)[0].status).toBe('current');
  });
  it('目前站與倒數', () => {
    const s = journeyStages(group(STAGES), {}, NOW);
    expect(currentJourneyStage(s).id).toBe('課前評測');
    expect(daysLeft(s[1], NOW)).toBe(3);
  });
  it('沒有階段的舊班：用開始日／截止日推出課前、課後兩站', () => {
    const s = journeyStages({ id: 'l', startDate: ymd(-5), endDate: ymd(5) }, {}, NOW);
    expect(s.map((x) => x.label)).toEqual(['課前評測', '課後複測']);
  });
});

describe('「這週要做的」與首頁下一步同一個來源', () => {
  it('標題文字來自同一份 NEXT_STEP_TITLE', () => {
    const next = { kind: 'pre', assessmentName: 'AI 職能' };
    expect(thisWeekLine(next)).toBe(NEXT_STEP_TITLE.pre(next));
    expect(thisWeekLine(null)).toBeNull();
    expect(thisWeekLine({ kind: '不存在' })).toBeNull();
  });
});

describe('GroupStatusBar（我的旅程）', () => {
  const next = { kind: 'pre', assessmentName: 'AI 職能' };
  const props = { group: group(STAGES), nextStep: next, mySubmissions: [], goals: [], now: NOW };

  it('收合時（第一屏）就有：目前第幾站、這站還有幾天、這週要做的', () => {
    render(<GroupStatusBar {...props} />);
    expect(screen.getByTestId('journey-current')).toHaveTextContent('第 2／6 站 課前評測');
    expect(screen.getByTestId('journey-current')).toHaveTextContent('還有 3 天截止');
    expect(screen.getByTestId('journey-this-week')).toHaveTextContent('這週要做的：開始「AI 職能」課前評測');
    expect(screen.queryByTestId('journey-stage')).toBeNull();
    expect(screen.getByRole('button', { name: /我的旅程/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('展開：全部階段、各自日期、自己的狀態、目前在這一站；固定說明教練看得到／看不到什麼', () => {
    render(<GroupStatusBar {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /我的旅程/ }));
    const items = screen.getAllByTestId('journey-stage');
    expect(items).toHaveLength(6);
    expect(within(items[0]).getByText('已完成')).toBeInTheDocument();
    expect(within(items[1]).getByText('快到期')).toBeInTheDocument();
    expect(within(items[1]).getByText('目前在這')).toBeInTheDocument();
    expect(within(items[2]).queryByText(/已完成|快到期|進行中|還沒到/)).toBeNull(); // 上課：只有日期
    expect(items[5]).toHaveTextContent('（選填）');
    const text = screen.getByTestId('journey-privacy').textContent;
    expect(text).toMatch(/教練看得到：你有沒有完成課前、課後評測/);
    expect(text).toMatch(/教練看不到：你有沒有設定發展目標/);
    expect(text).not.toMatch(/誰給你他評/); // 這個班的評量沒有他評
    fireEvent.click(screen.getByRole('button', { name: /我的旅程/ }));
    expect(screen.queryByTestId('journey-stage')).toBeNull();
  });

  it('隱私說明依班級評量：一般 360° 題庫教練看得到評分者；羅盤看不到；附加評量也算', () => {
    const textOf = (extra) => {
      const { unmount } = render(<GroupStatusBar {...props} group={group(STAGES, extra)} />);
      fireEvent.click(screen.getByRole('button', { name: /我的旅程/ }));
      const t = screen.getByTestId('journey-privacy').textContent; unmount(); return t.split('教練看不到：');
    };
    const [see, hide] = textOf({ assessmentId: 'disc' });
    expect(see).toMatch(/誰給你他評、每個人給的分數/); expect(hide).not.toMatch(/誰給你他評/);
    expect(textOf({ assessmentId: 'ai-competency', extraAssessmentIds: ['disc'] })[0]).toMatch(/誰給你他評/);
    const compass = textOf({ assessmentId: 'leadership-compass' });
    expect(compass[0]).not.toMatch(/誰給你他評/); expect(compass[1]).toMatch(/誰給你他評、每個人給的分數/);
  });

  it('班級還沒開始：顯示哪天開始；沒有下一步時不顯示「這週要做的」；沒有班不顯示', () => {
    const future = group([st('課前評測', 'pre', 5, 9)], { phase: 'not_started' });
    const { rerender, container } = render(<GroupStatusBar group={future} nextStep={null} now={NOW} />);
    expect(screen.getByTestId('journey-current')).toHaveTextContent('開始');
    expect(screen.queryByTestId('journey-this-week')).toBeNull();
    rerender(<GroupStatusBar group={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
