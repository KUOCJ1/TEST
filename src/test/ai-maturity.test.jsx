import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DIMENSIONS, ALL_ITEMS, SIZE_OPTIONS, scoreLocally, topActions } from '../survey/data/aiMaturity';
import * as server from '../../server/src/lib/aiMaturityItems.js';
import AiMaturityPage from '../survey/marketing/AiMaturityPage';
import { csvSafe, leadsToRows } from '../survey/admin/campaignLeads';

// 行銷活動：中小企業 AI 成熟度快速評估（/ai-check）。

const { api } = vi.hoisted(() => ({ api: { submitAiMaturity: vi.fn(), aiMaturityReport: vi.fn() } }));
vi.mock('../survey/api/client', () => ({ api }));
beforeEach(() => Object.values(api).forEach((f) => f.mockReset()));

const all = (v) => Object.fromEntries(ALL_ITEMS.map((it) => [it.id, v]));

describe('前後端一致', () => {
  it('面向、題號、員工人數選項與伺服器相同；每個面向都有說明與建議', () => {
    expect(DIMENSIONS.map((d) => ({ id: d.id, name: d.name, items: d.items.map((i) => i.id) }))).toEqual(server.DIMENSIONS);
    expect(SIZE_OPTIONS).toEqual(server.SIZE_OPTIONS);
    for (const d of DIMENSIONS) { expect(d.intro).toBeTruthy(); expect(d.advice).toBeTruthy(); }
  });
  it('前端的簡要分數與伺服器計分相同', () => {
    for (const a of [all(1), all(2), all(3), all(5), { ...all(4), d1: 1, g2: 2 }, { ...all(2), s1: 5, u3: 4 }]) {
      const s = server.scoreAiMaturity(a);
      const f = scoreLocally(a);
      expect(f.average).toBe(s.average);
      expect(f.score).toBe(s.score);
      expect(f.level).toEqual(s.level);
      expect(f.dimensions).toEqual(s.dimensions);
    }
  });
  it('建議先做的三件事：最弱兩個面向＋等級的下一步', () => {
    const r = server.scoreAiMaturity({ ...all(4), d1: 1, d2: 1, d3: 1, t1: 2, t2: 2, t3: 2 });
    const acts = topActions(r);
    expect(acts).toHaveLength(3);
    expect(acts[0].title).toContain('資料基礎');
    expect(acts[1].title).toContain('工具與系統');
  });
});

const fillAll = (v) => {
  for (let page = 0; page < DIMENSIONS.length; page += 1) {
    for (const g of screen.getAllByRole('group')) fireEvent.click(g.querySelector(`input[value="${v}"]`));
    fireEvent.click(screen.getByRole('button', { name: page < DIMENSIONS.length - 1 ? '下一步' : '看結果' }));
  }
};

describe('活動頁', () => {
  it('免註冊作答 → 簡要分數 → 必填與同意齊全才能送出 → 完整報告與預約按鈕', async () => {
    api.submitAiMaturity.mockImplementation(async (body) => ({ id: 'L1', result: server.scoreAiMaturity(body.answers), bookingUrl: 'https://calendar.app.google/x' }));
    render(<MemoryRouter><AiMaturityPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: '開始評估' }));
    expect(screen.getByRole('button', { name: '還有 3 題' })).toBeDisabled();
    fillAll(2);
    const brief = screen.getByRole('region', { name: '簡要結果' });
    expect(brief).toHaveTextContent('試用期');
    expect(brief).toHaveTextContent('25 分');
    const submit = screen.getByRole('button', { name: '領取完整報告' });
    expect(submit).toBeDisabled();
    const type = (label, v) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
    type(/^姓名/, '王老闆'); type(/^公司名稱/, '範例商行'); type(/^職稱/, '總經理'); type(/^Email/, 'boss@example.com'); type(/^電話或 LINE ID/, '0912');
    fireEvent.change(screen.getByLabelText(/^員工人數/), { target: { value: '10–50人' } });
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /同意貴公司用以上資料/ }));
    fireEvent.click(submit);
    const report = await screen.findByRole('article', { name: 'AI 成熟度完整報告' });
    expect(report).toHaveTextContent('範例商行');
    expect(report).toHaveTextContent('建議先做的三件事');
    expect(screen.getByRole('link', { name: '選擇諮詢時段' })).toHaveAttribute('href', 'https://calendar.app.google/x');
    // 收成一條路（M01）：先做深度版，再挑時段；兩步都看得到，不鎖預約。
    const steps = screen.getByRole('list', { name: '預約步驟' }); const deep = screen.getByRole('link', { name: /開始深度版評測/ });
    expect(steps.children[0]).toContainElement(deep); expect(deep).toHaveAttribute('href', '/company-check'); expect(steps.children[1]).toContainElement(screen.getByRole('link', { name: '選擇諮詢時段' }));
    const body = api.submitAiMaturity.mock.calls[0][0];
    expect(body.consent).toEqual({ privacy: true, marketing: false });
    expect(Object.keys(body.answers)).toHaveLength(18);
    expect(body.contact.size).toBe('10–50人');
  });

  it('信裡的報告連結：載入報告；沒有預約連結時說明會由顧問聯絡', async () => {
    window.history.pushState({}, '', '/ai-check?report=abc');
    api.aiMaturityReport.mockResolvedValue({ company: '範例商行', createdAt: '2026-12-17T00:00:00Z', result: server.scoreAiMaturity(all(4)), bookingUrl: '' });
    render(<MemoryRouter><AiMaturityPage /></MemoryRouter>);
    expect(await screen.findByRole('article', { name: 'AI 成熟度完整報告' })).toHaveTextContent('擴展期');
    expect(screen.getByText(/2 個工作天內與您聯絡/)).toBeInTheDocument();
    expect(api.aiMaturityReport).toHaveBeenCalledWith('abc');
    window.history.pushState({}, '', '/');
  });
});

describe('名單匯出', () => {
  it('公式注入防護；欄位齊全', () => {
    expect(csvSafe('=HYPERLINK("x")')).toBe('\'=HYPERLINK("x")');
    expect(csvSafe('+886')).toBe("'+886");
    expect(csvSafe('一般文字')).toBe('一般文字');
    const lead = { createdAt: '2026-12-17T00:00:00Z', contact: { company: '=cmd', name: '王', title: '總經理', size: '10人以下', email: 'a@b.co', phone: '0912', industry: '', painPoint: '' }, result: server.scoreAiMaturity(all(3)), consent: { marketing: true }, source: { utm_source: 'fb' }, status: 'new' };
    const [head, row] = leadsToRows([lead]);
    expect(head).toContain('電話／LINE');
    expect(row[1]).toBe("'=cmd");
    expect(row).toContain('導入期');
    expect(row).toContain('utm_source=fb');
  });
});

describe('預約頁嵌入', () => {
  it('有嵌入網址時直接嵌 Google 預約頁，並保留新視窗開啟的連結', async () => {
    window.history.pushState({}, '', '/ai-check?report=emb');
    api.aiMaturityReport.mockResolvedValue({
      company: '範例商行', createdAt: '2026-12-17T00:00:00Z', result: server.scoreAiMaturity(all(3)),
      bookingUrl: 'https://calendar.app.google/abc', bookingEmbedUrl: 'https://calendar.google.com/calendar/appointments/schedules/XYZ?gv=true',
    });
    render(<MemoryRouter><AiMaturityPage /></MemoryRouter>);
    const frame = await screen.findByTitle('選擇諮詢時段');
    expect(frame).toHaveAttribute('src', 'https://calendar.google.com/calendar/appointments/schedules/XYZ?gv=true');
    expect(screen.getByRole('link', { name: /在新視窗開啟預約頁/ })).toHaveAttribute('href', 'https://calendar.app.google/abc');
    window.history.pushState({}, '', '/');
  });
});
