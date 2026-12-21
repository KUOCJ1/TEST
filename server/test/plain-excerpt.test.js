import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { toPlainExcerpt } from '../src/lib/plainText.js';

// 延伸閱讀摘要（UAT DEF-004）：知識庫給的是 Markdown 與 emoji，結果頁要顯示成正常文字。

const MARKDOWN = '## 摘要\n\n📌 這篇文章說明如何建立回饋文化。\n\n| 項目 | 內容 |\n|---|---|\n| 對象 | **主管**與[團隊](https://x.example/a) |\n\n- 第一步：先聽\n- 第二步：再問';

describe('toPlainExcerpt()', () => {
  test('去掉標題、表格、粗體、連結、清單符號與 emoji，留下文字', () => {
    const out = toPlainExcerpt(MARKDOWN, 500);
    assert.doesNotMatch(out, /[#|*`]/);
    assert.doesNotMatch(out, /---/);
    assert.doesNotMatch(out, /📌/u);
    assert.doesNotMatch(out, /https?:/);
    assert.match(out, /摘要/);
    assert.match(out, /這篇文章說明如何建立回饋文化。/);
    assert.match(out, /項目：內容/);
    assert.match(out, /對象：主管與團隊/);
    assert.match(out, /第一步：先聽/);
    assert.doesNotMatch(out, /\n/);
  });

  test('已經是純文字的摘要原樣不變；空值回空字串；超長會截斷加刪節號', () => {
    assert.equal(toPlainExcerpt('系統化設計企業培訓體系的方法論。'), '系統化設計企業培訓體系的方法論。');
    assert.equal(toPlainExcerpt(undefined), '');
    assert.equal(toPlainExcerpt('   '), '');
    const long = toPlainExcerpt('字'.repeat(300), 100);
    assert.equal(long.length, 101);
    assert.ok(long.endsWith('…'));
  });

  test('帶變體選擇符與零寬連字的 emoji 也清得乾淨', () => {
    assert.equal(toPlainExcerpt('👨‍👩‍👧 家庭 ❤️ 溝通 ✅ 完成'), '家庭 溝通 完成');
  });
});

describe('GET /api/learning-resources 的摘要', () => {
  test('回給前端的 excerpt 是純文字；標題與網址不受影響', async (t) => {
    const db = createDb(':memory:');
    const app = createApp({ db, jwtSecret: 'test-secret-please-change' });
    const user = { id: randomUUID(), name: 'u', email: 'u@b.co', role: 'user', passwordHash: await hashPassword('abcdef12'), createdAt: new Date().toISOString(), profile: { company: 'A', title: 'B' } };
    db.data.users.push(user);
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ email: user.email, password: 'abcdef12' });
    t.mock.method(globalThis, 'fetch', async () => ({ ok: true, status: 200, json: async () => ({ articles: [
      { title: '回饋文化', category: '人資與組織發展', excerpt: MARKDOWN, url: 'https://brain.rong-rise.com/brain/x1/' },
    ] }) }));
    const res = await agent.get('/api/learning-resources?assessmentId=leadership-9d&dimensionId=developing-others');
    assert.equal(res.status, 200);
    const [a] = res.body.byDimension[0].articles;
    assert.equal(a.title, '回饋文化');
    assert.equal(a.url, 'https://brain.rong-rise.com/brain/x1/');
    assert.doesNotMatch(a.excerpt, /[#|*]|📌/u);
    assert.match(a.excerpt, /這篇文章說明如何建立回饋文化。/);
  });
});
