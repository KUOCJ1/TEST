import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import StyleComparePanel from '../survey/compare/StyleComparePanel';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { pairNotes, WORK_WITH, STYLE_AXES } from '../survey/data/disc-compare';
import { savePendingCompare, readPendingCompare } from '../survey/compare/pendingCompare';

// DISC 同事風格對照：合作建議內容、產生連結、自動接受同事的連結、取消對照。

const { api } = vi.hoisted(() => ({
  api: { styleCompare: vi.fn(), createCompareLink: vi.fn(), revokeCompareLink: vi.fn(), acceptCompare: vi.fn(), removeComparePair: vi.fn() },
}));
vi.mock('../survey/api/client', () => ({ api }));

const style = (primary, secondary) => ({
  primary, secondary, profile: null,
  dimensions: ['dominance', 'influence', 'steadiness', 'conscientiousness'].map((id) => ({ id, subtitle: id, color: '#333', percent: id === primary ? 90 : 40, average: id === primary ? 4.5 : 2 })),
});
const pair = { id: 'p1', createdAt: '2026-12-01', partner: { name: '林小華', style: style('steadiness', 'conscientiousness') } };
const renderPanel = () => render(<ConfirmProvider><StyleComparePanel /></ConfirmProvider>);

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  window.localStorage.clear();
  api.styleCompare.mockResolvedValue({ link: null, myStyle: style('dominance', 'influence'), pairs: [] });
});

describe('合作建議內容', () => {
  it('四種風格都有合作方式、卡點、開場', () => {
    for (const id of Object.keys(STYLE_AXES)) {
      expect(WORK_WITH[id].how && WORK_WITH[id].friction && WORK_WITH[id].opener).toBeTruthy();
    }
  });
  it('節奏與焦點都不同時給兩條提醒；相同風格提醒共同盲點', () => {
    expect(pairNotes('dominance', 'steadiness')).toHaveLength(2);
    expect(pairNotes('dominance', 'influence')).toHaveLength(1);
    expect(pairNotes('influence', 'influence')[0]).toMatch(/盲點/);
  });
});

describe('StyleComparePanel', () => {
  it('還沒有連結：按「產生邀請連結」後顯示連結與複製按鈕', async () => {
    api.createCompareLink.mockResolvedValue({ code: 'ABCDEFGHJK', url: 'https://x/?compare=ABCDEFGHJK', expiresAt: '2026-12-15' });
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: /產生邀請連結/ }));
    expect(await screen.findByText('https://x/?compare=ABCDEFGHJK')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /複製連結/ })).toBeInTheDocument();
  });

  it('從同事的連結進來：自動接受並清掉暫存的代碼；點名字看到合作建議', async () => {
    savePendingCompare('ABCDEFGHJK');
    api.acceptCompare.mockResolvedValue({ pairs: [pair] });
    api.styleCompare.mockResolvedValue({ link: null, myStyle: style('dominance', 'influence'), pairs: [pair] });
    renderPanel();
    expect(await screen.findByText(/已和對方建立風格對照/)).toBeInTheDocument();
    expect(api.acceptCompare).toHaveBeenCalledWith('ABCDEFGHJK');
    expect(readPendingCompare()).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /林小華/ }));
    expect(screen.getByText(WORK_WITH.steadiness.how)).toBeInTheDocument();
    expect(screen.getByText(/你的節奏比對方快/)).toBeInTheDocument();
  });

  it('連結失效：顯示原因，不擋住其他內容', async () => {
    savePendingCompare('BADCODE');
    api.acceptCompare.mockRejectedValue(new Error('這個對照連結無效、已過期或已被收回'));
    renderPanel();
    expect(await screen.findByText(/已過期或已被收回/)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /產生邀請連結/ })).toBeInTheDocument();
  });

  it('取消對照要先確認，確認後清單更新', async () => {
    api.styleCompare.mockResolvedValue({ link: null, myStyle: style('dominance', 'influence'), pairs: [pair] });
    api.removeComparePair.mockResolvedValue({ pairs: [] });
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: /林小華/ }));
    fireEvent.click(screen.getByRole('button', { name: /取消和 林小華 的對照/ }));
    fireEvent.click(await screen.findByRole('button', { name: '取消對照' }));
    await waitFor(() => expect(api.removeComparePair).toHaveBeenCalledWith('p1'));
    await waitFor(() => expect(screen.queryByRole('button', { name: /林小華/ })).toBeNull());
  });
});
