import { test, expect } from '@playwright/test';
import { register, login, logout, showTestData } from './helpers.js';

// 企業 AI 成熟度評測：手機 375px 全程不橫向捲動、「評測目的與架構」可點開；
// 試用帳號可以作答；受測者以 API 直接查詢管理端資料被擋；管理員看得到預備單。

test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

const noHScroll = async (page, label) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, `${label} 橫向溢出 ${over}px`).toBeLessThanOrEqual(0);
};

test('試用帳號走完起步版、拿到報告；一般受測者打管理端 API 被擋；管理員看得到預備單', async ({ page }) => {
  const email = `e2e-cm-${Date.now()}@example.com`;
  await page.goto('/');
  await register(page, '陳老闆', email, 'abcdef12');
  await expect(page.getByRole('heading', { name: '選擇評量' })).toBeVisible({ timeout: 15000 });

  // 首頁入口卡片 → 評測首頁
  await page.getByRole('button', { name: '進入評測' }).click();
  await expect(page.getByRole('heading', { name: '企業 AI 成熟度評測' })).toBeVisible();
  await noHScroll(page, '入口頁');

  // 「評測目的與架構」可點開，且是受測者版
  await page.getByRole('button', { name: /評測目的與架構/ }).click();
  await expect(page.getByText('從高階主管的視角')).toBeVisible();
  await expect(page.getByText('設計邏輯')).toHaveCount(0);
  await noHScroll(page, '評測目的與架構展開後');

  // 首次進入的資料使用說明要先看
  await expect(page.getByRole('button', { name: '開始評測' })).toBeDisabled();
  await page.getByRole('button', { name: '我了解了' }).click();
  await page.getByRole('button', { name: '開始評測' }).click();

  // 分流：完全沒有 → 起步版
  await page.getByRole('radio', { name: /完全沒有/ }).click();
  await expect(page.getByText('還沒開始很正常')).toBeVisible();
  await page.getByRole('radio', { name: '11–30' }).click();
  await page.getByRole('radio', { name: '製造' }).click();
  await noHScroll(page, '分流頁');
  await page.getByRole('button', { name: '開始作答' }).click();
  await expect(page.getByText(/起步版・第 1 \/ 5 頁/)).toBeVisible();

  // 起步版：4 頁、沒有反向題；每頁都不橫向溢出
  for (let p = 0; p < 4; p += 1) {
    const sets = page.locator('fieldset[data-question-id]');
    const n = await sets.count();
    for (let i = 0; i < n; i += 1) await sets.nth(i).locator('label').nth(3).click();
    if (p === 3) await page.getByRole('radio', { name: '有', exact: true }).click();
    await noHScroll(page, `作答第 ${p + 1} 頁`);
    await page.getByRole('button', { name: '下一頁' }).click();
  }
  await expect(page.getByRole('heading', { name: /最後，想聽聽您的期待/ })).toBeVisible();
  await page.getByRole('group', { name: /最希望 AI 先幫公司改善/ }).getByRole('checkbox', { name: '行銷內容' }).click();
  await page.getByRole('group', { name: /最想看到什麼改變/ }).getByRole('checkbox', { name: '降成本' }).click();
  await page.getByRole('group', { name: /目前最擔心什麼/ }).getByRole('checkbox', { name: '缺人才' }).click();
  await page.getByRole('radiogroup', { name: /希望多久看到初步成果/ }).getByRole('radio', { name: '半年' }).click();
  await page.getByRole('radiogroup', { name: /今年預計投入多少/ }).getByRole('radio', { name: '不想回答' }).click();
  await page.locator('#cm-n5').fill('報價常常出錯');
  await noHScroll(page, '需求頁');
  await page.getByRole('button', { name: '送出，看我的報告' }).click();

  // 報告：不顯示任何預約按鈕（沒勾 N6）、有治理提醒（SX 選有）、沒有矛盾或燈號字眼
  const report = page.getByRole('article', { name: '企業 AI 成熟度評測報告' });
  await expect(report).toBeVisible({ timeout: 10000 });
  await expect(report.getByText(/AI 觀望期/).first()).toBeVisible();
  await expect(report.getByText(/影子 AI/)).toBeVisible();
  await expect(report.getByRole('link', { name: /預約/ })).toHaveCount(0);
  await expect(report).not.toContainText(/矛盾|紅燈|黃燈|綠燈|落後|不及格/);
  await noHScroll(page, '報告頁');

  // 受測者直接打管理端 API：被擋
  for (const url of ['/api/admin/company-maturity/responses', '/api/admin/company-maturity/contacts', '/api/admin/company-maturity/config']) {
    const res = await page.request.get(url);
    expect(res.status(), url).toBe(403);
  }

  // 管理員：管理後台（桌機版面）→ 企業成熟度 → 預備單
  await page.setViewportSize({ width: 1280, height: 800 });
  await logout(page);
  await login(page, 'admin@e2e.test', 'E2eTest1234', { fromLanding: false });
  await page.getByRole('button', { name: '管理後台' }).click();
  await page.getByRole('button', { name: '企業成熟度' }).click();
  await showTestData(page);
  await expect(page.getByText(/陳老闆/).first()).toBeVisible({ timeout: 10000 });
  await page.getByRole('button', { name: '預備單' }).first().click();
  const sheet = page.getByRole('article', { name: '面談預備單' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText('報價常常出錯')).toBeVisible();
  await expect(sheet.getByRole('region', { name: '承受度燈號' })).toBeVisible();
  await expect(sheet.getByRole('region', { name: '建議追問' })).toBeVisible();
  await expect(sheet.getByText('先看報告再說（不主動聯繫）')).toBeVisible();

  // ── C3-3 面談紀錄：管理員在預備單下方寫紀錄 → 重開預備單還在、「上次的下次焦點」顯示在最上面 → 列印時隱藏
  const records = page.getByRole('region', { name: '面談紀錄' });
  await expect(records).toContainText('還沒有面談紀錄');
  await expect(records).toContainText('只有管理員看得到');
  expect(await records.evaluate((el) => el.className)).toContain('print:hidden');
  await records.getByRole('button', { name: '新增面談紀錄' }).click();
  await records.getByLabel('面談筆記').fill('老闆其實擔心的是報價出錯造成客訴');
  await records.getByLabel('下次焦點').fill('下次先談報價流程由誰負責');
  await records.getByRole('button', { name: '儲存紀錄' }).click();
  await expect(records.getByText('老闆其實擔心的是報價出錯造成客訴')).toBeVisible({ timeout: 10000 });
  await noHScroll(page, '預備單與面談紀錄');
  await page.getByRole('button', { name: '回清單' }).click();
  await page.getByRole('button', { name: '預備單' }).first().click();
  const banner = page.getByRole('region', { name: '上次的下次焦點' });
  await expect(banner).toContainText('下次先談報價流程由誰負責', { timeout: 10000 });
  expect(await banner.evaluate((el) => el.className)).toContain('print:hidden');

  // 取得這份作答 id，登出管理員後，受測者本人與教練都讀不到、寫不進面談紀錄
  const listed = await (await page.request.get('/api/admin/company-maturity/responses?includeTest=1')).json();
  const respId = listed.responses.find((r) => JSON.stringify(r).includes('陳老闆'))?.id ?? listed.responses[0].id;
  await logout(page);
  await login(page, email, 'abcdef12', { fromLanding: false });
  for (const [method, url] of [['get', `/api/admin/company-maturity/responses/${respId}/meetings`], ['post', `/api/admin/company-maturity/responses/${respId}/meetings`]]) {
    const res = await page.request[method](url, method === 'post' ? { data: { meetingDate: new Date().toISOString(), notes: '受測者想偷寫' } } : undefined);
    expect(res.status(), `${method} ${url}`).toBe(403);
  }
  const mine = await (await page.request.get('/api/company-maturity/me')).text();
  expect(mine).not.toContain('報價出錯造成客訴');
  expect(mine).not.toContain('下次先談報價流程');
});
