import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { defaultSettings, publicConfig, respondentReport, itemsOf } from '../../server/src/lib/companyMaturity.js';
import { orderedPages, nextUnansweredPage, needsMissing, emptyState } from '../survey/companyMaturity/flow.js';
import { contactsToRows } from '../survey/companyMaturity/companyMaturityRows.js';

const cfg = publicConfig(defaultSettings());
const state = { saves: [], submitted: null };
vi.mock('../survey/api/client', () => ({
  api: {
    companyMaturityConfig: vi.fn(() => Promise.resolve(cfg)),
    companyMaturityMe: vi.fn(() => Promise.resolve({ drafts: { full: null, starter: null }, submissions: [], noticeAccepted: false })),
    companyMaturityNotice: vi.fn(() => Promise.resolve({ ok: true })),
    saveCompanyMaturityDraft: vi.fn((b) => { state.saves.push(b); return Promise.resolve({ ok: true }); }),
    submitCompanyMaturity: vi.fn((version) => {
      const last = state.saves.filter((s) => s.version === version).at(-1);
      state.submitted = last;
      return Promise.resolve(respondentReport({ id: 'r1', ...last, submittedAt: '2026-12-18T08:00:00Z' }, defaultSettings(), { bookingUrl: 'https://x.test/b' }));
    }),
    companyMaturityResult: vi.fn(),
  },
}));
// 登入的人：預設是一般學員；入口（/company-check）進來的帳號用 authState.user 換掉。
const authState = { user: { id: 'u1', name: '王', profileComplete: true, entry: null }, updateProfile: vi.fn(() => Promise.resolve()) };
vi.mock('../survey/auth/useAuth', () => ({ useAuth: () => authState }));
const { default: CompanyMaturityApp } = await import('../survey/companyMaturity/CompanyMaturityApp.jsx');

Element.prototype.scrollIntoView = vi.fn(); // jsdom 沒有

const mount = () => render(<MemoryRouter><CompanyMaturityApp /></MemoryRouter>);

describe('企業 AI 成熟度評測：流程純函式', () => {
  it('完整版 6 個構面頁＋需求頁、起步版 4 個構面頁＋需求頁；起步版題目沒有反向題', () => {
    expect(orderedPages(cfg, 'full').map((p) => p.kind)).toEqual([...Array(6).fill('items'), 'needs']);
    expect(orderedPages(cfg, 'starter').map((p) => p.kind)).toEqual([...Array(4).fill('items'), 'needs']);
    expect(orderedPages(cfg, 'full').filter((p) => p.kind === 'items').every((p) => p.items.length === 4)).toBe(true);
    expect(orderedPages(cfg, 'starter').filter((p) => p.last)).toHaveLength(1);
    expect(itemsOf('starter').some((i) => i.reverse)).toBe(false);
  });
  it('續填：回到第一個還有沒答題目的頁；需求頁必填檢查（N5、N6 選填）', () => {
    const st = { ...emptyState(), version: 'full', answers: { A1: 3, A2: 3, A3: 3, A4: 3, B1: 2 } };
    expect(nextUnansweredPage(cfg, st)).toBe(1);
    expect(needsMissing(emptyState())).toEqual(['N1', 'N2', 'N3', 'N4a', 'N4b']);
    const ok = { ...emptyState(), n: { n1: ['行銷內容'], n2: ['降成本'], n3: ['缺人才'], n4a: '半年', n4b: '未編列', n5: '', n6: false } };
    expect(needsMissing(ok)).toEqual([]);
  });
  it('給前端的設定不含反向、承受度標籤與一致性配對', () => {
    const t = JSON.stringify(cfg.items);
    for (const banned of ['reverse', 'tolerance', 'pair']) expect(t).not.toContain(banned);
  });
  it('名單 CSV 的公司名稱與姓名過 csvSafe（開頭 = 的值加單引號）', () => {
    const rows = contactsToRows([{ submittedAt: '2026-12-18T00:00:00Z', company: '=HYPERLINK("x")', name: '王', title: '', headcount: '11–30', industry: '製造', email: 'a@b.c', version: 'full', stage: { label: 'AI 觀望期', sub: null }, total: 50, max: 120, consentContact: true }]);
    expect(rows[1][1]).toBe('\'=HYPERLINK("x")');
    expect(rows[1].at(-1)).toBe('是');
  });
});

describe('企業 AI 成熟度評測：作答畫面', () => {
  beforeEach(() => { state.saves = []; state.submitted = null; authState.user = { id: 'u1', name: '王', profileComplete: true, entry: null }; authState.updateProfile.mockClear(); });

  it('入口：標題、副標、作答提醒原文；「評測目的與架構」可點開並顯示受測者版原文；未看資料使用說明前不能開始', async () => {
    mount();
    expect(await screen.findByRole('heading', { name: cfg.copy.title })).toBeInTheDocument();
    expect(screen.getByText(cfg.copy.subtitle)).toBeInTheDocument();
    expect(screen.getByText(cfg.copy.reminder)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /評測目的與架構/ }));
    expect(screen.getByText('這份評測是什麼')).toBeVisible();
    expect(screen.getByText(/從高階主管的視角/)).toBeVisible();
    expect(screen.queryByText(/設計邏輯/)).toBeNull(); // 管理者版不會出現
    expect(screen.getByRole('button', { name: '開始評測' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '我了解了' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '開始評測' })).toBeEnabled());
  });

  it('G1 選「完全沒有」→ 顯示起步版入口文案、進入起步版（沒有反向題）→ 填完 → 取得報告；N6 未勾選沒有預約按鈕', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: '我了解了' }));
    fireEvent.click(await screen.findByRole('button', { name: '開始評測' }));
    fireEvent.click(await screen.findByRole('radio', { name: /完全沒有/ }));
    expect(screen.getByText(cfg.copy.starterEntry)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: '11–30' }));
    fireEvent.click(screen.getByRole('radio', { name: '製造' }));
    fireEvent.click(screen.getByRole('button', { name: '開始作答' }));
    expect(await screen.findByText(/起步版・第 1 \/ 5 頁/)).toBeInTheDocument();
    // 沒答完不能往下
    fireEvent.click(screen.getByRole('button', { name: '下一頁' }));
    expect(await screen.findByText(/這一頁還有 3 項沒填/)).toBeInTheDocument();
    for (let page = 0; page < 4; page += 1) {
      for (const input of document.querySelectorAll('input[type=radio][value="3"]')) fireEvent.click(input);
      if (page === 3) fireEvent.click(screen.getByRole('radio', { name: '沒有' }));
      fireEvent.click(screen.getByRole('button', { name: '下一頁' }));
    }
    expect(await screen.findByRole('heading', { name: /最後，想聽聽您的期待/ })).toBeInTheDocument();
    expect(screen.getByText(cfg.copy.n5Reminder)).toBeInTheDocument();
    expect(screen.getByLabelText(/同意預約/)).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: '送出，看我的報告' }));
    expect(await screen.findByText(/這一頁還有 5 項沒填/)).toBeInTheDocument();
    const pick = (group, name) => fireEvent.click(within(screen.getByRole(group.role, { name: group.label })).getByRole(group.child, { name }));
    pick({ role: 'group', label: cfg.needs.N1.text, child: 'checkbox' }, '行銷內容');
    pick({ role: 'group', label: cfg.needs.N2.text, child: 'checkbox' }, '降成本');
    pick({ role: 'group', label: cfg.needs.N3.text, child: 'checkbox' }, '缺人才');
    pick({ role: 'radiogroup', label: cfg.needs.N4a.text, child: 'radio' }, '半年');
    pick({ role: 'radiogroup', label: cfg.needs.N4b.text, child: 'radio' }, '不想回答');
    fireEvent.click(screen.getByRole('button', { name: '送出，看我的報告' }));
    expect(await screen.findByRole('article', { name: '企業 AI 成熟度評測報告' })).toBeInTheDocument();
    expect(state.submitted.version).toBe('starter');
    expect(state.submitted.n.n6).toBe(false);
    expect(Object.keys(state.submitted.answers)).toHaveLength(12);
    expect(screen.getByText(/AI 觀望期・可以起步/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /預約 30 分鐘面談/ })).toBeNull();
    expect(screen.getByText(cfg.copy.footer)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/落後|不及格|矛盾|燈/);
  });

  it('多選有上限：N1 最多 3 項，選滿後其餘選項停用', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: '我了解了' }));
    fireEvent.click(await screen.findByRole('button', { name: '開始評測' }));
    fireEvent.click(await screen.findByRole('radio', { name: /部分部門/ }));
    fireEvent.click(screen.getByRole('radio', { name: '31–100' }));
    fireEvent.click(screen.getByRole('radio', { name: '資訊科技' }));
    fireEvent.click(screen.getByRole('button', { name: '開始作答' }));
    expect(await screen.findByText(/完整版・第 1 \/ 7 頁/)).toBeInTheDocument();
    for (let page = 0; page < 6; page += 1) {
      for (const input of document.querySelectorAll('input[type=radio][value="4"]')) fireEvent.click(input);
      fireEvent.click(screen.getByRole('button', { name: '下一頁' }));
    }
    const g = await screen.findByRole('group', { name: cfg.needs.N1.text });
    for (const name of ['行銷內容', '研發設計', '資料分析與決策']) fireEvent.click(within(g).getByRole('checkbox', { name }));
    expect(within(g).getByRole('checkbox', { name: '其他' })).toBeDisabled();
    await waitFor(() => expect(state.saves.at(-1)?.version).toBe('full'), { timeout: 3000 });
    expect(state.saves.at(-1).n.n1).toEqual(['行銷內容', '研發設計', '資料分析與決策']); // 依勾選順序存
  });
});

describe('企業 AI 成熟度評測：專用入口（/company-check）帳號', () => {
  beforeEach(() => { state.saves = []; state.submitted = null; authState.updateProfile.mockClear(); });

  const fillToNeeds = async () => {
    fireEvent.click(await screen.findByRole('button', { name: '我了解了' }));
    fireEvent.click(await screen.findByRole('button', { name: '開始評測' }));
    fireEvent.click(await screen.findByRole('radio', { name: /部分部門/ }));
    fireEvent.click(screen.getByRole('radio', { name: '31–100' }));
    fireEvent.click(screen.getByRole('radio', { name: '資訊科技' }));
    fireEvent.click(screen.getByRole('button', { name: '開始作答' }));
    await screen.findByText(/完整版・第 1 \/ 7 頁/);
    for (let page = 0; page < 6; page += 1) {
      for (const input of document.querySelectorAll('input[type=radio][value="4"]')) fireEvent.click(input);
      fireEvent.click(screen.getByRole('button', { name: '下一頁' }));
    }
    await screen.findByRole('group', { name: cfg.needs.N1.text });
    const pick = (role, label, child, name) => fireEvent.click(within(screen.getByRole(role, { name: label })).getByRole(child, { name }));
    pick('group', cfg.needs.N1.text, 'checkbox', '行銷內容');
    pick('group', cfg.needs.N2.text, 'checkbox', '降成本');
    pick('group', cfg.needs.N3.text, 'checkbox', '缺人才');
    pick('radiogroup', cfg.needs.N4a.text, 'radio', '半年');
    pick('radiogroup', cfg.needs.N4b.text, 'radio', '不想回答');
  };

  it('公司與職稱還沒填：作答時不問，最後一頁才出現「最後一步」；沒填完不能送出，填完先存會員資料再送出', async () => {
    authState.user = { id: 'u2', name: '老闆', profileComplete: false, entry: 'company-check' };
    mount();
    await fillToNeeds();
    expect(screen.getByRole('group', { name: '最後一步' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '回到我的評量' })).toBeNull(); // 入口帳號沒有「我的評量」可回
    fireEvent.click(screen.getByRole('button', { name: '送出，看我的報告' }));
    expect(await screen.findByText(/請填寫公司／組織與職稱/)).toBeInTheDocument();
    expect(authState.updateProfile).not.toHaveBeenCalled();
    expect(state.submitted).toBeNull();
    fireEvent.change(screen.getByLabelText(/公司／組織/), { target: { value: '某某公司' } });
    fireEvent.change(screen.getByLabelText(/職稱/), { target: { value: '總經理' } });
    fireEvent.click(screen.getByRole('button', { name: '送出，看我的報告' }));
    expect(await screen.findByRole('article', { name: '企業 AI 成熟度評測報告' })).toBeInTheDocument();
    expect(authState.updateProfile).toHaveBeenCalledWith({ profile: { company: '某某公司', title: '總經理' } });
    expect(state.submitted.version).toBe('full');
  });

  it('公司與職稱本來就填好了（一般學員、或補過了）：不出現「最後一步」', async () => {
    authState.user = { id: 'u3', name: '老闆', profileComplete: true, entry: 'company-check' };
    mount();
    await fillToNeeds();
    expect(screen.queryByRole('group', { name: '最後一步' })).toBeNull();
  });
});
