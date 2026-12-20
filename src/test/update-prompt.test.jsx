import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import UpdateBanner from '../survey/pwa/UpdateBanner.jsx';
import {
  markUpdateAvailable, applyUpdate, resetUpdateState, getUpdateState,
  startUpdateChecks, autoApplyWhenHidden, initServiceWorker, shouldCheckNow,
  CHECK_INTERVAL_MS, MIN_CHECK_GAP_MS,
} from '../survey/pwa/updatePrompt.js';

function fakeDoc(visibility = 'visible') {
  const handlers = new Set();
  return {
    visibilityState: visibility,
    addEventListener: (_t, fn) => handlers.add(fn),
    removeEventListener: (_t, fn) => handlers.delete(fn),
    set(v) { this.visibilityState = v; handlers.forEach((fn) => fn()); },
    count: () => handlers.size,
  };
}

beforeEach(() => resetUpdateState());

describe('新版本提示：狀態', () => {
  it('有新版才顯示提示；按「立即更新」只換版一次', () => {
    const apply = vi.fn();
    render(<UpdateBanner />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    act(() => markUpdateAvailable(apply));
    expect(screen.getByRole('status')).toHaveTextContent('有新版本可以使用');
    fireEvent.click(screen.getByRole('button', { name: '立即更新' }));
    expect(apply).toHaveBeenCalledTimes(1);
    expect(getUpdateState().available).toBe(false);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(applyUpdate()).toBe(false); // 已經用掉，不會重複換版
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('「稍後」只收起提示，新版仍在等待（離開分頁時還是會自動換）', () => {
    const apply = vi.fn();
    render(<UpdateBanner />);
    act(() => markUpdateAvailable(apply));
    fireEvent.click(screen.getByRole('button', { name: '稍後再更新' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(getUpdateState().available).toBe(true);
    expect(apply).not.toHaveBeenCalled();
  });

  it('換版丟出錯誤也不會讓頁面壞掉', () => {
    markUpdateAvailable(() => { throw new Error('boom'); });
    expect(() => applyUpdate()).not.toThrow();
  });
});

describe('自動更新', () => {
  it('使用者離開分頁（切到背景）時自動換上新版；回到前景不會換', () => {
    const doc = fakeDoc('visible');
    const apply = vi.fn();
    const stop = autoApplyWhenHidden(doc);
    markUpdateAvailable(apply);
    doc.set('visible');
    expect(apply).not.toHaveBeenCalled();
    doc.set('hidden');
    expect(apply).toHaveBeenCalledTimes(1);
    stop();
    expect(doc.count()).toBe(0);
  });

  it('沒有新版時，離開分頁什麼都不做', () => {
    const doc = fakeDoc();
    autoApplyWhenHidden(doc);
    expect(() => doc.set('hidden')).not.toThrow();
    expect(getUpdateState().available).toBe(false);
  });

  it('定時檢查，回到分頁時也檢查（但至少間隔 5 分鐘）', () => {
    const doc = fakeDoc('hidden');
    const registration = { update: vi.fn().mockResolvedValue(undefined) };
    let t = 1_000_000;
    let tick;
    const stop = startUpdateChecks(registration, {
      doc, now: () => t,
      setIntervalFn: (fn, ms) => { tick = fn; expect(ms).toBe(CHECK_INTERVAL_MS); return 7; },
      clearIntervalFn: vi.fn(),
    });
    doc.set('visible'); // 剛檢查過，不再問
    expect(registration.update).not.toHaveBeenCalled();
    t += MIN_CHECK_GAP_MS + 1;
    doc.set('hidden'); doc.set('visible');
    expect(registration.update).toHaveBeenCalledTimes(1);
    t += 1000; tick();
    expect(registration.update).toHaveBeenCalledTimes(2);
    stop();
    expect(doc.count()).toBe(0);
  });

  it('shouldCheckNow：沒檢查過、或超過間隔才檢查', () => {
    expect(shouldCheckNow(0, 5)).toBe(true);
    expect(shouldCheckNow(1000, 1000 + MIN_CHECK_GAP_MS - 1)).toBe(false);
    expect(shouldCheckNow(1000, 1000 + MIN_CHECK_GAP_MS)).toBe(true);
  });
});

describe('initServiceWorker', () => {
  it('註冊後有新版就進入「可更新」，按更新才呼叫 updateSW(true)', async () => {
    const updateSW = vi.fn();
    let opts;
    const registerSW = vi.fn((o) => { opts = o; return updateSW; });
    await initServiceWorker(async () => ({ registerSW }), { doc: fakeDoc() });
    expect(registerSW).toHaveBeenCalledWith(expect.objectContaining({ immediate: true }));
    act(() => opts.onNeedRefresh());
    expect(getUpdateState().available).toBe(true);
    expect(updateSW).not.toHaveBeenCalled();
    applyUpdate();
    expect(updateSW).toHaveBeenCalledWith(true);
  });

  it('載入或註冊失敗時不丟錯（網站照常使用）', async () => {
    await expect(initServiceWorker(async () => { throw new Error('no sw'); })).resolves.toBeUndefined();
    expect(getUpdateState().available).toBe(false);
  });
});
