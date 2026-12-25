/* global process */
import { test, expect, request as pwRequest } from '@playwright/test';
import { buildResult } from '../src/survey/utils/scoring.js';
import { getAssessment } from '../src/survey/data/assessments/index.js';
import '../src/test/fixtures/sample-banks.js'; // 註冊假題庫（下架題庫的題目不在 repo）

// Sprint C1：客戶版班級報告——雷達圖與數值表是中文構面名（英文只在註腳）、群體敘事開頭用構面層級、
// 與「給管理者的一頁摘要」的優勢／優先發展構面一致。資料用 API 種（4 位學員、各構面高低不同），畫面用真的瀏覽器。
// 設了 SHOTS_DIR 就把幾個關鍵頁存成截圖，供人工逐屏檢查。

const API = 'http://localhost:3001';
const SHOTS = process.env.SHOTS_DIR;
const cfg = getAssessment('leadership-9d');
// 構面由低到高差距明顯（依構面順序給 2、5、3、4、1、5、2、4、3 分），學員之間再微調，讓排序有意義。
const BASE = [2, 5, 3, 4, 1, 5, 2, 4, 3];
const dimIndexOfSub = new Map(cfg.DIMENSIONS.flatMap((d, i) => (d.subDimensions ?? []).map((s) => [s.id, i])));
const resultFor = (offset) => buildResult(Object.fromEntries(cfg.ALL_QUESTIONS.map((q) => [q.id, Math.max(1, Math.min(5, (BASE[dimIndexOfSub.get(q.subId)] ?? 3) + offset))])), cfg);

async function ok(res, label) {
  expect(res.ok(), `${label}: ${res.status()} ${await res.text()}`).toBeTruthy();
  return res.json();
}

test('客戶版班級報告：構面名稱是中文、敘事與摘要頁的重點一致', async ({ browser }) => {
  const suffix = Date.now();
  const groupName = `E2E 中文報告班 ${suffix}`;
  const admin = await pwRequest.newContext({ baseURL: API });
  await ok(await admin.post('/api/auth/login', { data: { email: 'admin@e2e.test', password: 'E2eTest1234' } }), 'admin login');
  const coach = await pwRequest.newContext({ baseURL: API });
  const reg = await ok(await coach.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name: 'E2E 報告教練', email: `e2e-zh-coach-${suffix}@example.com`, password: 'abcdef12' } }), 'coach');
  await ok(await admin.patch(`/api/admin/users/${reg.user.id}/role`, { data: { role: 'coach' } }), 'promote');
  await ok(await coach.post('/api/auth/login', { data: { email: `e2e-zh-coach-${suffix}@example.com`, password: 'abcdef12' } }), 'login');
  const { group } = await ok(await coach.post('/api/coach/groups', { data: { name: groupName, assessmentId: 'leadership-9d' } }), 'group');
  const { group: withCode } = await ok(await coach.post(`/api/coach/groups/${group.id}/join-code`), 'code');
  for (const [i, offset] of [[1, 0], [2, 0], [3, 1], [4, -1]]) {
    const s = await pwRequest.newContext({ baseURL: API });
    await ok(await s.post('/api/auth/register', { data: { acceptPolicy: true, company: 'E2E 測試公司', title: '學員', name: `中文報告學員${i}`, email: `e2e-zh-s${i}-${suffix}@example.com`, password: 'abcdef12', joinCode: withCode.joinCode } }), `student ${i}`);
    await ok(await s.post('/api/submissions', { data: { assessmentId: 'leadership-9d', phase: 'pre', result: resultFor(offset), answers: {} } }), `submit ${i}`);
    await s.dispose();
  }

  const ctx = await browser.newContext({ storageState: await coach.storageState(), viewport: { width: 1280, height: 1000 } });
  const page = await ctx.newPage();
  await page.goto('/coach');
  await expect(page.getByRole('heading', { name: groupName })).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: /產出班級專業分析報告|班級報告/ }).first().click();

  const portal = page.locator('#report-portal');
  await expect(portal.getByText('給管理者的一頁摘要')).toBeVisible({ timeout: 15000 });
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

  // 客戶版沒有內部版字樣；切到教練版後，封面與每一頁頁尾都標明「教練內部版，請勿轉交客戶」。
  expect(await portal.innerText()).not.toContain('教練內部版，請勿轉交客戶');
  await page.getByRole('button', { name: /切到教練版/ }).click();
  await expect(portal.getByText('教練內部版，請勿轉交客戶').first()).toBeVisible();
  const internalCount = await portal.getByText('教練內部版，請勿轉交客戶').count();
  const pageCount = await portal.locator('[style*="page-break-after"]').count();
  expect(internalCount, `封面＋各頁頁尾（${pageCount} 個分頁區塊）`).toBeGreaterThanOrEqual(pageCount);
  await portal.getByText('教練內部版，請勿轉交客戶').first().scrollIntoViewIfNeeded();
  await shot('r3-coach-cover');
  await portal.getByText('教練內部版，請勿轉交客戶').last().scrollIntoViewIfNeeded();
  await shot('r3-coach-footer');
  await page.getByRole('button', { name: /切到客戶版/ }).click();
  await expect(portal.getByText('給管理者的一頁摘要')).toBeVisible();

  // 摘要頁：三個優勢構面、三個優先發展構面
  const summaryBox = portal.locator('div', { hasText: '三個優先發展構面' }).last();
  await portal.getByText('給管理者的一頁摘要').scrollIntoViewIfNeeded();
  await shot('c1-summary');
  const pageText = await portal.innerText();
  const priorities = (await portal.locator('text=三個優先發展構面').locator('..').innerText()).split('\n').map((x) => x.trim()).filter((x) => x && !x.endsWith('%') && x !== '三個優先發展構面');
  expect(priorities.length, `摘要頁的優先發展構面：${priorities}`).toBe(3);
  void summaryBox;

  // 總覽頁：雷達圖標籤與數值表都是中文
  await portal.getByText('班級整體落點總覽').scrollIntoViewIfNeeded();
  await shot('c1-overview');
  const radarLabels = await portal.locator('svg text').allTextContents();
  // 客戶版總覽的雷達圖：構面名與百分比在 A4 列印上不小於 10pt（＝13.33px）。實際字級＝標籤字級 × 圖的縮放比（顯示寬 ÷ viewBox 寬）。
  const radar = portal.locator('svg[role="img"]').first();
  const eff = await radar.evaluate((svg) => {
    const [, , vbw] = svg.getAttribute('viewBox').split(' ').map(Number);
    const scale = svg.getBoundingClientRect().width / vbw;
    return { scale, fonts: [...svg.querySelectorAll('text')].map((t) => Number(t.getAttribute('font-size')) * scale) };
  });
  expect(eff.fonts.length).toBeGreaterThan(0);
  for (const f of eff.fonts) expect(f, `雷達圖標籤實際字級 ${f.toFixed(1)}px（縮放 ${eff.scale.toFixed(2)}）應 ≥ 13.33px（10pt）`).toBeGreaterThanOrEqual(13.33);
  expect(radarLabels.join('|')).toContain('溝通力');
  expect(radarLabels.join('|')).not.toMatch(/Communication|Task Management|Leadership Impact/);
  expect(pageText).toContain('構面英文名稱對照：');
  expect(pageText).toContain('溝通力＝Communication');

  // 敘事頁：開頭用構面名，且包含摘要頁的第一個優先發展構面
  await portal.getByText('群體敘事分析').first().scrollIntoViewIfNeeded();
  await shot('c1-narrative');
  const narrativeIntro = await portal.locator('div', { hasText: /就整體組織表現而言|綜觀本班|從組織整體視角/ }).last().innerText();
  expect(narrativeIntro).toContain(`「${priorities[0]}」`);
  for (const subName of ['採取行動', '使命承諾', '創造結果', '分析判斷']) expect(narrativeIntro).not.toContain(`「${subName}」`);
  await ctx.close();
});
