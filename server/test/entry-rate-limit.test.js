import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';

// /company-check 的登入連結與 Google 登入：講座現場多人共用一個對外 IP，額度和一般登入分開。
const KEYS = ['ENTRY_LOGIN_LIMIT', 'AUTH_RATE_LIMIT', 'SMTP_HOST'];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
afterEach(() => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

function setup(limit, trustProxy = 0) {
  for (const k of KEYS) delete process.env[k];
  if (limit !== undefined) process.env.ENTRY_LOGIN_LIMIT = limit;
  return createApp({ db: createDb(':memory:'), jwtSecret: 'test-secret-please-change', trustProxy });
}
// 沒設定寄信會回 503：這裡只看有沒有被限流（429）。
const link = (app, i, xff) => { const r = request(app).post('/api/auth/entry-link'); if (xff) r.set('X-Forwarded-For', xff); return r.send({ email: `a${i}@example.com`, entry: 'company-check', acceptPolicy: true }); };
const verify = (app) => request(app).post('/api/auth/entry-link/verify').send({ token: 'nope' });
const google = (app, extra) => request(app).post('/api/auth/google').send({ credential: 'x', ...extra });
const login = (app, i, extra) => request(app).post('/api/auth/login').send({ email: `l${i}@b.co`, password: 'wrongpass', ...extra });

describe('/company-check 限流', () => {
  test('預設每個 IP 15 分鐘 60 次寄信：第 60 次過、第 61 次擋', async () => {
    const app = setup();
    for (let i = 1; i <= 60; i += 1) assert.notEqual((await link(app, i)).status, 429, `第 ${i} 次`);
    const over = await link(app, 61); assert.equal(over.status, 429); assert.match(over.body.error, /頻繁/);
  });

  test('寄信、點連結、一般登入各算各的：寄信用完不影響點連結，也不影響一般登入', async () => {
    const app = setup('2');
    assert.deepEqual([(await link(app, 1)).status, (await link(app, 2)).status, (await link(app, 3)).status], [503, 503, 429]);
    assert.equal((await verify(app)).status, 400); assert.equal((await login(app, 1)).status, 401);
  });

  test('一般登入維持 5 分鐘 10 次；帶 entry 也換不到較大的額度', async () => {
    const app = setup();
    for (let i = 0; i < 10; i += 1) assert.equal((await login(app, i, { entry: 'company-check' })).status, 401);
    assert.equal((await login(app, 11, { entry: 'company-check' })).status, 429);
    assert.notEqual((await link(app, 1)).status, 429);
  });

  test('從這個入口用 Google 登入走同一份額度；一般 Google 登入、不認得的入口維持 10 次', async () => {
    const app = setup();
    for (let i = 0; i < 12; i += 1) assert.notEqual((await google(app, { entry: 'company-check' })).status, 429, `第 ${i + 1} 次`);
    for (let i = 0; i < 10; i += 1) assert.notEqual((await google(app, { entry: 'other' })).status, 429);
    assert.equal((await google(app)).status, 429);
  });

  test('失敗次數的防線還在：亂試連結 30 次就擋', async () => {
    const app = setup('200');
    for (let i = 0; i < 30; i += 1) assert.equal((await verify(app)).status, 400);
    assert.equal((await verify(app)).status, 429);
  });

  test('設定值填錯一律用預設 60；兩層代理下每位訪客各有額度，偽造來源換不到', async () => {
    for (const bad of ['0', '-5', '1.5', 'abc', '']) assert.equal((await link(setup(bad), 1)).headers['ratelimit-limit'], '60', `設定值「${bad}」`);
    const app = setup('1', 2);
    assert.equal((await link(app, 1, '203.0.113.1, 127.0.0.1')).status, 503); assert.equal((await link(app, 2, '203.0.113.2, 127.0.0.1')).status, 503);
    assert.equal((await link(app, 3, '198.51.100.9, 203.0.113.1, 127.0.0.1')).status, 429);
  });
});
