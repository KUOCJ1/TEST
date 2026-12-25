import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

const m = vi.hoisted(() => ({ features: vi.fn(async () => ({ manager: true })), myManagers: vi.fn(), setManagerShare: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api: m }));
import MyManagersCard from '../survey/team/MyManagersCard';

const view = (disc, ai) => ({ id: 'a1', managerName: '王主管', groupName: 'A 班', assessments: [{ id: 'disc', name: 'DISC', shared: disc }, { id: 'ai', name: 'AI', shared: ai }] });

describe('分享給主管：連續勾兩份', () => {
  it('回應順序顛倒時，畫面仍和實際分享狀態一致；存檔中的那一格不能再按', async () => {
    m.myManagers.mockResolvedValue([view(false, false)]);
    const reply = {};
    m.setManagerShare.mockImplementation((_, id) => new Promise((r) => { reply[id] = r; }));
    render(<MyManagersCard />);
    const disc = await screen.findByRole('checkbox', { name: /DISC/ }); const ai = screen.getByRole('checkbox', { name: /AI/ });
    fireEvent.click(disc); fireEvent.click(ai);
    expect(disc.disabled).toBe(true); expect(ai.disabled).toBe(true);
    // 伺服器先處理 DISC 再處理 AI，但 AI 的回應先到
    await act(async () => { reply.ai(view(true, true)); });
    expect(disc.disabled).toBe(true);
    await act(async () => { reply.disc(view(true, false)); });
    await waitFor(() => expect(disc.disabled).toBe(false));
    expect(disc.checked).toBe(true); expect(ai.checked).toBe(true);
  });
});
