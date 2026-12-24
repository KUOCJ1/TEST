import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import GuidePage from '../survey/marketing/GuidePage.jsx';
import AssessmentCard from '../survey/components/AssessmentCard.jsx';
import SurveyApp from '../survey/SurveyApp.jsx';
import LandingPage from '../survey/LandingPage.jsx';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';
import { REGISTRY, getAssessment } from '../survey/data/assessments/index.js';
import { GUIDES, CUSTOM_GUIDES, guidePathFor } from '../survey/data/assessment-guides.js';

vi.mock('../survey/api/client', () => ({
  api: { createSubmission: vi.fn(), myGroups: async () => [], assessments: async () => [], mySubmissions: async () => [], learningResources: async () => [], myReadingList: async () => [], addToReadingList: async () => ({}), trackArticleClick: async () => {}, myGoals: async () => [] },
}));

const renderGuide = (id) => render(
  <MemoryRouter initialEntries={[`/guide/${id}`]}>
    <Routes>
      <Route path="/guide/:assessmentId" element={<GuidePage />} />
      <Route path="/framework" element={<div>框架頁</div>} />
    </Routes>
  </MemoryRouter>,
);

describe('每個評測都有說明', () => {
  it('所有已註冊的評測：有編輯層說明，或有專屬的框架頁（新增評測沒寫說明會讓這個測試失敗）', () => {
    Object.values(REGISTRY).filter((c) => !c.CLASS_ONLY && !c.LIBRARY_HIDDEN).forEach((c) => {
      expect(Boolean(GUIDES[c.ID]) || Boolean(c.FRAMEWORK_PATH), c.ID).toBe(true);
    });
  });
  it('編輯層說明的 id 都對得到評測；用詞不評判', () => {
    Object.keys(GUIDES).forEach((id) => expect(getAssessment(id), id).toBeTruthy());
    expect(JSON.stringify(GUIDES)).not.toMatch(/待強化|不及格|落後|很差|失敗/);
    Object.values(GUIDES).forEach((g) => { expect(g.howToRead.length).toBeGreaterThan(1); expect(g.purpose.length).toBeGreaterThan(30); });
  });
  it('guidePathFor：羅盤用 /framework，其他用 /guide/:id', () => {
    expect(guidePathFor('leadership-compass', getAssessment('leadership-compass'))).toBe('/framework');
    expect(guidePathFor('disc', getAssessment('disc'))).toBe('/guide/disc');
  });
});

describe('GuidePage（從題庫設定算出結構資訊）', () => {
  Object.keys(GUIDES).forEach((id) => {
    it(`${id}：顯示名稱、全部構面、題數與量表`, () => {
      const cfg = getAssessment(id);
      const { container } = renderGuide(id);
      expect(screen.getByRole('heading', { level: 1, name: cfg.NAME })).toBeInTheDocument();
      cfg.DIMENSIONS.forEach((d) => expect(screen.getAllByText(d.name, { exact: false }).length, d.name).toBeGreaterThan(0));
      expect(container.textContent).toContain(`共 ${cfg.TOTAL_QUESTIONS} 題`);
      expect(container.textContent).toContain('5 點量表');
      expect(container.textContent).not.toMatch(/NaN|undefined/);
    });
  });

  it('分數型評測列出落點等級；風格型列出可能的結果且說明沒有高低之分', () => {
    const ai = renderGuide('ai-competency').container.textContent;
    expect(ai).toContain('整體落點等級');
    const disc = renderGuide('disc').container.textContent;
    expect(disc).toContain('沒有高低之分');
    expect(disc).not.toContain('整體落點等級');
  });
  it('360° 說明依評測是否支援而不同', () => {
    expect(renderGuide('disc').container.textContent).toContain('支援 360° 他評');
    // 已下架的 L9D 不再有公開說明頁（2026-12，見 docs/RETIRE_L9D.md）
    expect(renderGuide('leadership-9d').container.textContent).not.toContain('九個構面');
    expect(renderGuide('archetype').container.textContent).toContain('不開放 360° 他評');
  });
  it('領導力羅盤導向 /framework；不存在的評測顯示找不到', () => {
    renderGuide('leadership-compass');
    expect(screen.getByText('框架頁')).toBeInTheDocument();
    renderGuide('no-such');
    expect(screen.getByText('找不到這份評測的說明')).toBeInTheDocument();
  });
});

describe('不是量表題庫的兩份說明頁（課後問卷、企業 AI 成熟度）', () => {
  it('課後問卷：說明四個部分、時間與「不是考試」；不含任何情境題答案或題目', () => {
    const t = renderGuide('ai-course-post').container.textContent;
    for (const s of ['課程滿意度', '能力自評', '情境檢核', '30 天承諾', '12–15 分鐘', '不是考試']) expect(t).toContain(s);
    expect(t).not.toMatch(/正確答案|標準答案|NaN|undefined/);
  });
  it('企業成熟度：約 9 分鐘、落點、兩個面向、第一步；開始按鈕指到專用入口；公開頁不含顧問端的內部判讀', () => {
    const t = renderGuide('company-ai-maturity').container.textContent;
    for (const s of ['約 9 分鐘', '落點', '最需要先補的兩個面向', '建議的第一步']) expect(t).toContain(s);
    expect(t).not.toMatch(/旗標|燈號|追問|承受度|一致性|反向/);
    expect(screen.getByRole('link', { name: '開始評測' })).toHaveAttribute('href', '/company-check');
  });
  it('兩份都有首頁卡片用得到的一句話', () => {
    Object.values(CUSTOM_GUIDES).forEach((g) => expect(g.blurb.length).toBeGreaterThan(10));
  });
  it('課後問卷的卡片有說明連結', () => {
    render(<AssessmentCard assessment={{ id: 'ai-course-post', name: '課後問卷', description: 'x' }} {...{ latestSubmission: null, groupPhase: null, submittedPhases: null, onStart: () => {}, onViewAnalysis: () => {}, onGoTo360: () => {} }} />);
    expect(screen.getByRole('link', { name: '先了解這份評測' })).toHaveAttribute('href', '/guide/ai-course-post');
  });
});

describe('入口連結', () => {
  const props = { latestSubmission: null, groupPhase: null, submittedPhases: null, onStart: () => {}, onViewAnalysis: () => {}, onGoTo360: () => {} };
  it('評量卡片（不需要 Router）：有說明的評測顯示新分頁連結', () => {
    render(<AssessmentCard assessment={{ id: 'ai-competency', name: 'AI', description: 'x' }} {...props} />);
    const link = screen.getByRole('link', { name: '先了解這份評測' });
    expect(link).toHaveAttribute('href', '/guide/ai-competency');
    expect(link).toHaveAttribute('target', '_blank');
  });
  it('作答頁：非羅盤的評測有「先看這份評測…」的連結', () => {
    render(<MemoryRouter><ConfirmProvider><SurveyApp assessmentId="disc" user={{ id: 'u', name: 'x' }} /></ConfirmProvider></MemoryRouter>);
    expect(screen.getByRole('link', { name: /先看這份評測在看什麼/ })).toHaveAttribute('href', '/guide/disc');
  });
  it('首頁評測工具庫：五份評測（L9D 已下架）都有卡片與說明連結；已啟用的不再標「即將推出」', () => {
    render(<MemoryRouter><LandingPage loggedIn={false} onEnter={() => {}} /></MemoryRouter>);
    const links = screen.getAllByRole('link', { name: /了解這份評測/ }).map((l) => l.getAttribute('href'));
    expect(links).not.toContain('/guide/leadership-9d');
    expect(links).toEqual(expect.arrayContaining(['/guide/ai-competency', '/guide/disc', '/guide/archetype', '/framework', '/guide/succession-intent']));
    expect(screen.queryByText('即將推出')).toBeNull();
    expect(screen.getByText('領導力羅盤八向評測')).toBeInTheDocument();
    expect(screen.getByText('接班準備度評測')).toBeInTheDocument();
  });
  it('首頁統計的評測工具數等於摘要的數量', () => {
    render(<MemoryRouter><LandingPage loggedIn={false} onEnter={() => {}} /></MemoryRouter>);
    const label = screen.getByText('評測工具 Assessments');
    expect(label.nextElementSibling.textContent).toBe(String(Object.values(REGISTRY).filter((c) => !c.CLASS_ONLY && !c.LIBRARY_HIDDEN).length));
  });
});
