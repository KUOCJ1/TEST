import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { ITEM_IDS } from '../src/lib/aiMaturity.js';

// /ai-check 送出名單的流量限制：講座現場多人共用一個對外 IP，額度要夠；同時不能讓偽造來源繞過。
const KEYS = ['CAMPAIGN_SUBMIT_LIMIT', 'AUTH_RATE_LIMIT'];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
afterEach(() => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

function setup(limit, trustProxy = 0) {
  delete process.env.AUTH_RATE_LIMIT;
  if (limit === undefined) delete process.env.CAMPAIGN_SUBMIT_LIMIT; else process.env.CAMPAIGN_SUBMIT_LIMIT = limit;
  const db = createDb(':memory:');
  return { db, app: createApp({ db, jwtSecret: 'test-secret-please-change', trustProxy }) };
}
const body = (i) => ({
  answers: Object.fromEntries(ITEM_IDS.map((id) => [id, 3])),
  contact: { name: '受評者甲', company: `客戶${i}`, title: '總經理', size: '10–50人', email: `a${i}@example.com`, phone: '0900' },
  consent: { privacy: true },
});
const send = (app, data = body(1), xff) => {
  const r = request(app).post('/api/public/ai-maturity/leads');
  if (xff) r.set('X-Forwarded-For', xff);
  return r.send(data);
};

describe('/ai-check 送出限流', () => {
  test('預設每個 IP 15 分鐘 60 筆：第 60 筆過、第 61 筆擋，被擋的不存', async () => {
    const { app, db } = setup();
    for (let i = 1; i <= 60; i += 1) assert.equal((await send(app, body(i))).status, 201, `第 ${i} 筆`);
    const over = await send(app, body(61));
    assert.equal(over.status, 429);
    assert.match(over.body.error, /送出次數過多/);
    assert.equal(db.data.campaignLeads.length, 60);
  });

  test('CAMPAIGN_SUBMIT_LIMIT 可調整；填錯（0、負數、非整數、文字、空白）一律用預設 60', async () => {
    const { app } = setup('2');
    assert.deepEqual([(await send(app)).status, (await send(app)).status, (await send(app)).status], [201, 201, 429]);
    for (const bad of ['0', '-5', '1.5', 'abc', '']) {
      const res = await send(setup(bad).app);
      assert.equal(res.headers['ratelimit-limit'], '60', `設定值「${bad}」`);
      assert.equal(res.status, 201);
    }
  });

  test('機器人陷阱照舊：回成功但不存；讀取限流維持每分鐘 60 次', async () => {
    const { app, db } = setup('200');
    assert.equal((await send(app, { ...body(1), website: 'http://spam' })).status, 201);
    assert.equal(db.data.campaignLeads.length, 0);
    assert.equal((await request(app).get('/api/public/ai-maturity/config')).headers['ratelimit-limit'], '60');
  });

  test('兩層代理（TRUST_PROXY=2）：不同訪客各有額度；自己加 X-Forwarded-For 換不到新額度', async () => {
    const { app } = setup('1', 2);
    // Nginx 會把 Traefik 的位址附加在最後，倒數第二個才是訪客。
    assert.equal((await send(app, body(1), '203.0.113.1, 127.0.0.1')).status, 201);
    assert.equal((await send(app, body(2), '203.0.113.2, 127.0.0.1')).status, 201);
    assert.equal((await send(app, body(3), '198.51.100.9, 203.0.113.1, 127.0.0.1')).status, 429);
  });
});
