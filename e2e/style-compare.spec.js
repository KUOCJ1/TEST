import { test, expect, request as pwRequest } from '@playwright/test';
import { buildResult } from '../src/survey/utils/scoring.js';
import { getAssessment } from '../src/survey/data/assessments/index.js';
import { acceptConsentIfAsked } from './helpers.js';

// DISC 同事風格對照：A 產生連結 → B 點連結（未登入看到邀請橫幅；登入且做過 DISC 後自動建立對照）→ 雙方看得到彼此風格。

const API = 'http://localhost:3001';
const disc = getAssessment('disc');
const resultFor = (strong) => buildResult(Object.fromEntries(disc.DIMENSIONS.flatMap((d) => d.questions.map((q) => [q.id, d.id === strong ? 5 : 2]))), disc);
const ok = async (res, label) => { expect(res.ok(), `${label}: ${res.status()} ${await res.text()}`).toBeTruthy(); return res.json(); };

async function learner(name, strong) {
  const s = await pwRequest.newContext({ baseURL: API });
  await ok(await s.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name, email: `e2e-compare-${strong}-${Date.now()}@example.com`, password: 'abcdef12' } }), 'register');
  await ok(await s.post('/api/submissions', { data: { assessmentId: 'disc', result: resultFor(strong), answers: {} } }), 'disc');
  return s;
}

test('同事風格對照：連結落地頁、自動建立對照、雙方看到合作建議（手機）', async ({ browser }) => {
  const a = await learner('對照甲', 'dominance');
  const { link } = await ok(await a.post('/api/style-compare/link'), 'link');

  // 未登入點連結：註冊頁顯示誰邀請你
  const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const gp = await guest.newPage();
  await gp.goto(`/?compare=${link.code}`);
  await expect(gp.getByText('對照甲 邀請你比較 DISC 風格')).toBeVisible({ timeout: 20000 });
  await expect(gp.getByPlaceholder('你的姓名')).toBeVisible();
  await guest.close();

  // B 已做過 DISC、已登入：點連結 → 導到 DISC 分析頁，自動建立對照
  const b = await learner('對照乙', 'steadiness');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, storageState: await b.storageState() });
  const page = await ctx.newPage();
  await page.goto(`/?compare=${link.code}`);
  await acceptConsentIfAsked(page);
  const panel = page.getByRole('region', { name: '和同事比較風格' });
  await expect(panel.getByText(/已和對方建立風格對照/)).toBeVisible({ timeout: 20000 });
  await panel.getByRole('button', { name: /對照甲/ }).click();
  await expect(panel.getByText('怎麼和他合作')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await ctx.close();

  // A 也看得到 B
  const mine = await ok(await a.get('/api/style-compare'), 'list');
  expect(mine.pairs.map((p) => p.partner.name)).toEqual(['對照乙']);
  await a.dispose();
  await b.dispose();
});
