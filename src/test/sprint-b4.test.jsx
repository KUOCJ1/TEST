import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import NeedRoleNotice from '../survey/components/NeedRoleNotice.jsx';
import ScrollFade from '../survey/components/ScrollFade.jsx';
import { showCoachOnboarding } from '../survey/utils/onboarding.js';
import CoachingSessionsSection from '../survey/coach/CoachingSessionsSection.jsx';
import GroupListPanel from '../survey/coach/GroupListPanel.jsx';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';

// Sprint B4：沒權限的說明頁、新手引導判斷、會談失敗的錯誤提示、建班表單 label、橫向捲動的漸層提示。
const auth = vi.hoisted(() => ({ user: { name: '王學員', email: 'student@weineng.com.tw', role: 'user' }, logout: vi.fn() }));
vi.mock('../survey/auth/useAuth', () => ({ useAuth: () => ({ user: auth.user, logout: auth.logout }) }));
const m = vi.hoisted(() => ({ replyReflection: vi.fn(), deleteSession: vi.fn(), groupSessions: vi.fn(), createSession: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api: m }));
beforeEach(() => { auth.logout.mockReset(); Object.values(m).forEach((f) => f.mockReset()); });

describe('B4-1 沒有權限的說明頁', () => {
  it('說明需要什麼權限、目前登入的是誰，並提供「切換帳號」', () => {
    render(<MemoryRouter><NeedRoleNotice area="coach" /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: /需要教練（或管理員）權限/ })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('王學員（student@weineng.com.tw）');
    fireEvent.click(screen.getByRole('button', { name: '切換帳號' }));
    expect(auth.logout).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: '回到我的首頁' })).toHaveAttribute('href', '/home');
  });
  it('管理後台只說需要管理員', () => {
    render(<MemoryRouter><NeedRoleNotice area="admin" /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: /需要管理員權限/ })).toBeInTheDocument();
  });
  it('不會被導回首頁：頁面就停在 /coach', () => {
    render(<MemoryRouter initialEntries={['/coach']}><Routes><Route path="/coach" element={<NeedRoleNotice area="coach" />} /><Route path="/home" element={<p>首頁</p>} /></Routes></MemoryRouter>);
    expect(screen.queryByText('首頁')).toBeNull();
    expect(screen.getByRole('button', { name: '切換帳號' })).toBeInTheDocument();
  });
});

describe('B4-5 教練新手引導依「是否曾建立過班級」判斷', () => {
  it('曾經建過班（即使全部封存、看不到學員）不再跳引導；從沒建過才跳', () => {
    expect(showCoachOnboarding({ hasCreatedGroup: true, users: [] })).toBe(false);
    expect(showCoachOnboarding({ hasCreatedGroup: false, users: [{ id: 'u1' }] })).toBe(true);
    expect(showCoachOnboarding(null)).toBe(false);
  });
  it('舊版伺服器沒回 hasCreatedGroup：退回「看得到的學員為 0」', () => {
    expect(showCoachOnboarding({ users: [] })).toBe(true);
    expect(showCoachOnboarding({ users: [{ id: 'u1' }] })).toBe(false);
  });
});

describe('B4-3 會談回覆與刪除失敗要有錯誤提示', () => {
  const session = {
    id: 's1', title: '授權與交辦', typeLabel: '一對一', sessionDate: '2027-01-05', dueAt: '2027-01-12', focus: '',
    participants: [{ userId: 'u1', name: '王小明', status: 'submitted', reflection: { gain: '有收穫', action: '試試看', support: '', coachReply: null } }],
    feedback: { count: 0, average: null },
  };
  const group = { id: 'g1', name: '韋能班' };
  function renderSection(showToast, confirm = vi.fn().mockResolvedValue(true)) {
    m.groupSessions.mockResolvedValue([session]);
    render(<ConfirmProvider><CoachingSessionsSection group={group} members={[{ id: 'u1', name: '王小明' }]} showToast={showToast} /></ConfirmProvider>);
    return confirm;
  }
  it('回覆失敗：跳錯誤 toast，不是默默沒反應', async () => {
    const showToast = vi.fn();
    m.replyReflection.mockRejectedValue(new Error('伺服器忙線'));
    renderSection(showToast);
    fireEvent.click(await screen.findByRole('button', { name: /^回覆$/ }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('伺服器忙線', 'error'));
  });
  it('回覆成功：跳成功 toast', async () => {
    const showToast = vi.fn();
    m.replyReflection.mockResolvedValue({ ...session });
    renderSection(showToast);
    fireEvent.click(await screen.findByRole('button', { name: /^回覆$/ }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('已回覆 王小明'));
  });
  it('刪除失敗：跳錯誤 toast，會談仍留在清單上', async () => {
    const showToast = vi.fn();
    m.deleteSession.mockRejectedValue(new Error('刪除不了'));
    m.groupSessions.mockResolvedValue([{ ...session, participants: [{ ...session.participants[0], status: 'pending', reflection: null }] }]);
    render(<ConfirmProvider><CoachingSessionsSection group={group} members={[{ id: 'u1', name: '王小明' }]} showToast={showToast} /></ConfirmProvider>);
    fireEvent.click(await screen.findByRole('button', { name: /刪除會談/ }));
    fireEvent.click(await screen.findByRole('button', { name: '刪除' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('刪除不了', 'error'));
    expect(screen.getByText('授權與交辦')).toBeInTheDocument();
  });
});

describe('B4-2 建立班別表單的欄位有 label', () => {
  it('班別名稱、公司名稱、目標人數都能用 label 找到並綁定輸入框', () => {
    render(<GroupListPanel groups={[]} selectedId={null} onSelect={() => {}} onCreate={() => {}} onDelete={() => {}} templates={[]} assessmentIds={['ai-competency']} creatingInitial />);
    const btn = screen.queryByRole('button', { name: /建立班別/ });
    if (btn) fireEvent.click(btn);
    for (const name of ['班別名稱（必填）', '公司名稱（選填）', '目標人數（選填）']) {
      expect(screen.getByLabelText(name)).toBeInTheDocument();
    }
  });
});

describe('B4-6 橫向捲動區的漸層提示', () => {
  it('右側還有內容時顯示右漸層；捲動後兩側都有；漸層不攔截點擊', () => {
    const { container } = render(<ScrollFade><div style={{ width: 2000 }}>很長的分頁列</div></ScrollFade>);
    const scroller = container.querySelector('.overflow-x-auto');
    Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 300 });
    Object.defineProperty(scroller, 'scrollWidth', { configurable: true, value: 2000 });
    scroller.scrollLeft = 0; fireEvent.scroll(scroller);
    expect(screen.getByTestId('scroll-fade-right').className).toContain('opacity-100');
    expect(screen.getByTestId('scroll-fade-left').className).toContain('opacity-0');
    scroller.scrollLeft = 400; fireEvent.scroll(scroller);
    expect(screen.getByTestId('scroll-fade-left').className).toContain('opacity-100');
    expect(screen.getByTestId('scroll-fade-left').className).toContain('pointer-events-none');
    scroller.scrollLeft = 1700; fireEvent.scroll(scroller);
    expect(screen.getByTestId('scroll-fade-right').className).toContain('opacity-0');
  });
});
