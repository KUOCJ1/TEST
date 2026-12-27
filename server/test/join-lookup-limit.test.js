import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';

// 課堂上全班同一個 Wi-Fi（同一個對外 IP）一起掃報到 QR：有效的查詢不佔額度，只擋亂試代碼。
describe('報到代碼查詢的限流', () => {
  const setup = () => {
    const db = createDb(':memory:');
    db.data.groups = [{ id: 'g1', name: '一班', assessmentId: 'ai-competency', memberIds: [], joinCode: 'ABCDEFGH' }];
    return createApp({ db, jwtSecret: 'test-secret-please-change' });
  };
  test('60 人一起掃同一個 QR 都看得到班級', async () => {
    const app = setup();
    for (let i = 0; i < 60; i += 1) assert.equal((await request(app).get('/api/public/join/ABCDEFGH')).status, 200, `第 ${i + 1} 人`);
  });
  test('亂試代碼：第 31 次起擋；邀請與對照連結共用同一份額度', async () => {
    const app = setup();
    for (let i = 0; i < 30; i += 1) assert.equal((await request(app).get('/api/public/join/ZZZZZZZZ')).status, 404);
    for (const p of ['join/ZZZZZZZZ', 'invite/ZZZZZZZZ', 'style-compare/ZZZZZZZZ']) assert.equal((await request(app).get(`/api/public/${p}`)).status, 429, p);
  });
});
