import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import ContentEditorTab from '../survey/admin/ContentEditorTab';
import BatchUploadSection from '../survey/admin/BatchUploadSection';
import AnalyticsTab from '../survey/admin/AnalyticsTab';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { ToastProvider } from '../survey/components/Toast';
import { REGISTRY } from '../survey/data/assessments/index.js';

// A6：已下架題庫在管理後台的殘留。
// 其他 API 呼叫（內容草稿、漏斗、延伸閱讀統計…）與這個測試無關：任何函式都回一個空結果。
vi.mock('../survey/api/client', () => ({ api: new Proxy({}, { get: () => () => Promise.resolve({ content: { id: 'x', draft: null, published: null, history: [] }, items: [], stats: {}, assessments: [] }) }) }));
vi.mock('../survey/content/useContent', () => ({ useContent: () => ({ reload: vi.fn() }) }));

const RETIRED = new Set(['leadership-9d', 'leadership-360-70']);
const optionIds = (labelRe) => screen.getByLabelText(labelRe).querySelectorAll('option');

describe('下架題庫不再出現在寫入類功能的選單', () => {
  it('題庫內容：選單不含下架題庫；其他題庫都在', () => {
    render(<ToastProvider><ConfirmProvider><ContentEditorTab retiredIds={RETIRED} /></ConfirmProvider></ToastProvider>);
    const names = [...optionIds(/選擇題庫/)].map((o) => o.textContent);
    expect(names).not.toContain(REGISTRY['leadership-9d'].NAME);
    expect(names).not.toContain(REGISTRY['leadership-360-70'].NAME);
    expect(names).toContain(REGISTRY['ai-competency'].NAME);
    expect(names).toHaveLength(Object.keys(REGISTRY).length - 2);
  });

  it('批次上傳：選單不含下架題庫；選項文字不再出現「（70 題）（70 題）」重複', () => {
    const { container } = render(<ToastProvider><ConfirmProvider><BatchUploadSection retiredIds={RETIRED} /></ConfirmProvider></ToastProvider>);
    const opts = [...container.querySelectorAll('select option')].map((o) => o.textContent);
    expect(opts.some((t) => t.includes('領導力九大構面') || t.includes('八大構面'))).toBe(false);
    for (const t of opts) expect(t).not.toMatch(/題）.*題）/);
    expect(opts.some((t) => t.includes(REGISTRY['ai-competency'].NAME))).toBe(true);
  });

  it('批次上傳（沒有下架題庫時）：70 題的名稱已含題數，不再重複加', () => {
    const { container } = render(<ToastProvider><ConfirmProvider><BatchUploadSection /></ConfirmProvider></ToastProvider>);
    const t = [...container.querySelectorAll('select option')].map((o) => o.textContent).find((x) => x.includes('八大構面'));
    expect(t).toBe(REGISTRY['leadership-360-70'].NAME);
    expect((t.match(/70 題/g) ?? []).length).toBe(1);
  });

  it('批次上傳：題號不連續的題庫會說明為什麼第一欄到最後一欄不是 q1～qN', () => {
    const { container } = render(<ToastProvider><ConfirmProvider><BatchUploadSection retiredIds={RETIRED} /></ConfirmProvider></ToastProvider>);
    expect(container.textContent).toContain('不是連續編號');
    expect(container.textContent).toMatch(/第一欄 q1、最後一欄 q37/);
  });
});

describe('各評量統計', () => {
  const list = [
    { id: 'leadership-9d', name: REGISTRY['leadership-9d'].NAME, retired: true },
    { id: 'ai-competency', name: REGISTRY['ai-competency'].NAME },
    { id: 'leadership-360-70', name: REGISTRY['leadership-360-70'].NAME, retired: true },
    { id: 'disc', name: REGISTRY.disc.NAME },
  ];
  it('下架題庫排到選單最後、標「已下架・唯讀」；核心 7 構面跨評量比較整塊隱藏', () => {
    render(<ToastProvider><ConfirmProvider><AnalyticsTab submissions={[]} users={[]} adminAssessments={list} retiredIds={RETIRED} groups={[]} /></ConfirmProvider></ToastProvider>);
    const names = [...document.querySelectorAll('#admin-assessment-select option')].map((o) => o.textContent);
    expect(names.slice(0, 2)).toEqual([REGISTRY['ai-competency'].NAME, REGISTRY.disc.NAME]);
    expect(names.slice(2).every((n) => n.endsWith('（已下架・唯讀）'))).toBe(true);
    expect(names).toHaveLength(4);
    expect(screen.queryByText('核心 7 構面跨評量比較')).toBeNull();
  });
  it('沒有下架題庫時仍有跨評量比較區塊', () => {
    render(<ToastProvider><ConfirmProvider><AnalyticsTab submissions={[]} users={[]} adminAssessments={list.map((a) => ({ ...a, retired: false }))} retiredIds={new Set()} groups={[]} /></ConfirmProvider></ToastProvider>);
    expect(screen.getAllByText('核心 7 構面跨評量比較').length).toBeGreaterThan(0);
  });
});
