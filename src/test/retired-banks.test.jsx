import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { render, screen } from '@testing-library/react';
import AnalyticsTab from '../survey/admin/AnalyticsTab';
import ArchivedGroupsSection from '../survey/admin/ArchivedGroupsSection';
import ResultPanel from '../survey/components/ResultPanel';
import PrintableReport from '../survey/components/PrintableReport';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { ToastProvider } from '../survey/components/Toast';
import { REGISTRY, getAssessment } from '../survey/data/assessments/index.js';
import { refreshResultsInPlace } from '../survey/data/assessments/refreshResult.js';
import { reportFilename } from '../survey/utils/reportFilename.js';
import { buildResult } from '../survey/utils/scoring.js';
import { NINE_BANK, registerSampleBanks, unregisterSampleBanks } from './fixtures/sample-banks.js';

vi.mock('../survey/api/client', () => ({ api: new Proxy({}, { get: (_, k) => () => Promise.resolve(k === 'archivedGroups' || k === 'adminArchivedGroups' ? [] : { content: {}, items: [], stats: {}, assessments: [], groups: [] }) }) }));

const IDS = ['leadership-9d', 'leadership-360-70'];
const wrap = (ui) => render(<ToastProvider><ConfirmProvider>{ui}</ConfirmProvider></ToastProvider>);

// 正式站的樣子：題庫不在程式碼裡，資料庫仍有以前的作答。
describe('下架題庫只剩名稱時', () => {
  const result = buildResult(Object.fromEntries(NINE_BANK.ALL_QUESTIONS.map((q) => [q.id, q.reversed ? 2 : 4])), NINE_BANK);
  const sub = { id: 's1', userId: 'u1', userName: '甲同學', assessmentId: 'leadership-9d', raterType: 'self', createdAt: '2026-11-01T00:00:00Z', result };
  beforeAll(unregisterSampleBanks);
  afterAll(registerSampleBanks);

  it('設定只有辨識欄位，沒有題目、構面、等級、評語', () => {
    for (const id of IDS) {
      expect(REGISTRY[id]).toBeUndefined();
      expect(Object.keys(getAssessment(id)).sort()).toEqual(['ABBR', 'CATEGORY', 'HIDDEN', 'ID', 'LIBRARY_HIDDEN', 'NAME', 'NAME_EN', 'RETIRED']);
    }
    expect(getAssessment('nope')).toBeNull();
  });

  it('報告檔名照舊用簡稱', () => {
    expect(reportFilename({ kind: '個人報告', assessmentId: 'leadership-9d', subject: '甲', date: new Date('2026-12-25T04:00:00Z') })).toBe('L9D_個人報告_甲_20261225');
    expect(reportFilename({ kind: '班級報告', assessmentId: 'leadership-360-70', date: new Date('2026-12-25T04:00:00Z') })).toMatch(/^L8D_/);
  });

  it('管理後台統計：構面平均與等級人數從作答當下的結果重建', () => {
    const list = [{ id: 'leadership-9d', name: getAssessment('leadership-9d').NAME, retired: true }];
    const { container } = wrap(<AnalyticsTab submissions={[sub]} users={[{ id: 'u1', name: '甲同學', email: 'a@example.com', role: 'user' }]} adminAssessments={list} retiredIds={new Set(IDS)} groups={[]} />);
    expect(screen.getByText('整體 9 大構面平均落點')).toBeInTheDocument();
    expect(container.textContent).toContain(result.level.badge);
    expect(container.textContent).toContain('接班成熟度');
    expect(container.textContent).toContain('甲同學');
  });

  it('從 API 拿到的舊結果維持快照，不被改動', () => {
    const copy = structuredClone(sub);
    expect(refreshResultsInPlace([copy])[0].result).toEqual(result); // 快照不被改動
  });

  it('既有結果的畫面與列印版不會壞', () => {
    expect(() => wrap(<ResultPanel result={result} readOnly />)).not.toThrow();
    expect(() => wrap(<PrintableReport result={result} user={{ name: '甲同學' }} />)).not.toThrow();
  });

  it('封存班級清單打得開', () => {
    expect(() => wrap(<ArchivedGroupsSection />)).not.toThrow();
  });
});
