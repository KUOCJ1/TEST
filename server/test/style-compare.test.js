import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { requestDeletion, cancelDeletion, exportUserData } from '../src/lib/accountDeletion.js';

// DISC 同事風格對照（見 lib/styleCompare.js）。

const JWT_SECRET = 'test-secret-please-change';
const disc = (d, i, s, c) => ({
  total: 0, maxScore: 0, percent: 0,
  level: { id: 'di', badge: '魅力領導者', color: '#e53e3e' },
  dimensions: [
    ['dominance', 'D 支配型', d], ['influence', 'I 影響型', i], ['steadiness', 'S 穩健型', s], ['conscientiousness', 'C 謹慎型', c],
  ].map(([id, subtitle, avg]) => ({ id, name: subtitle.slice(2), subtitle, color: '#333', score: avg * 8, max: 40, average: avg, percent: Math.round(avg * 20), rating: { label: '—', tone: 'mid' } })),
  strongest: { subtitle: 'x' }, weakest: { subtitle: 'y' },
});

async function setup() {
  const db = createDb(':memory:');
  const app = createApp({ db, jwtSecret: JWT_SECRET });
  const reg = async (name, email) => {
    const agent = request.agent(app);
    const r = await agent.post('/api/auth/register').send({ acceptPolicy: true, name, email, password: 'abcdef12' });
    return { agent, id: r.body.user.id };
  };
  return { db, app, reg };
}

describe('DISC 同事風格對照', () => {
  test('沒做過 DISC 不能產生連結；做完後取得連結（重複要求拿到同一條）', async () => {
    const { reg } = await setup();
    const a = await reg('王小明', 'a@b.co');
    assert.equal((await a.agent.post('/api/style-compare/link')).status, 409);
    await a.agent.post('/api/submissions').send({ assessmentId: 'disc', result: disc(4.5, 4, 2, 2) });
    const l1 = await a.agent.post('/api/style-compare/link');
    assert.equal(l1.status, 200);
    assert.match(l1.body.link.url, /\?compare=[A-Z0-9]{10}$/);
    const l2 = await a.agent.post('/api/style-compare/link');
    assert.equal(l2.body.link.code, l1.body.link.code);
  });

  test('公開查詢只回邀請人姓名；接受前要先做 DISC；接受後雙方都看得到對方的風格（試用帳號也可以）', async () => {
    const { app, reg } = await setup();
    const a = await reg('王小明', 'a@b.co');
    await a.agent.post('/api/submissions').send({ assessmentId: 'disc', result: disc(4.5, 4, 2, 2) });
    const { code } = (await a.agent.post('/api/style-compare/link')).body.link;
    const pub = await request(app).get(`/api/public/style-compare/${code}`);
    assert.deepEqual(Object.keys(pub.body).sort(), ['expiresAt', 'ownerName']);
    assert.equal(pub.body.ownerName, '王小明');

    const b = await reg('林小華', 'b@b.co'); // 自行註冊＝試用帳號
    const need = await b.agent.post('/api/style-compare/accept').send({ code });
    assert.equal(need.status, 409);
    assert.equal(need.body.code, 'NEED_DISC');
    await b.agent.post('/api/submissions').send({ assessmentId: 'disc', result: disc(2, 2.5, 4.6, 4) });
    const ok = await b.agent.post('/api/style-compare/accept').send({ code });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.pairs[0].partner.name, '王小明');
    assert.equal(ok.body.pairs[0].partner.style.primary, 'dominance');
    const fromA = (await a.agent.get('/api/style-compare')).body;
    assert.equal(fromA.pairs.length, 1);
    assert.equal(fromA.pairs[0].partner.name, '林小華');
    assert.equal(fromA.pairs[0].partner.style.primary, 'steadiness');
    assert.equal(fromA.pairs[0].partner.style.secondary, 'conscientiousness');
    // 對方只看得到 DISC 風格：回傳內容不含 Email、帳號 id
    assert.equal(JSON.stringify(fromA).includes('b@b.co'), false);
    assert.equal(JSON.stringify(fromA).includes(b.id), false);
    // 重複接受不會重複建立
    const again = await b.agent.post('/api/style-compare/accept').send({ code });
    assert.equal(again.status, 200);
    assert.equal(again.body.pairs.length, 1);
  });

  test('不能接受自己的連結；收回後連結失效但已建立的對照保留；任一方取消後雙方都看不到', async () => {
    const { app, reg } = await setup();
    const a = await reg('甲', 'a@b.co');
    const b = await reg('乙', 'b@b.co');
    const c = await reg('丙', 'c@b.co');
    for (const u of [a, b, c]) await u.agent.post('/api/submissions').send({ assessmentId: 'disc', result: disc(3, 4, 3, 2) });
    const { code } = (await a.agent.post('/api/style-compare/link')).body.link;
    assert.equal((await a.agent.post('/api/style-compare/accept').send({ code })).body.code, 'OWN_LINK');
    await b.agent.post('/api/style-compare/accept').send({ code });
    await a.agent.delete('/api/style-compare/link');
    assert.equal((await request(app).get(`/api/public/style-compare/${code}`)).status, 404);
    assert.equal((await c.agent.post('/api/style-compare/accept').send({ code })).status, 404);
    const pairs = (await a.agent.get('/api/style-compare')).body.pairs;
    assert.equal(pairs.length, 1);
    // 丙不是這組的成員，不能取消
    assert.equal((await c.agent.delete(`/api/style-compare/pairs/${pairs[0].id}`)).status, 404);
    assert.equal((await b.agent.delete(`/api/style-compare/pairs/${pairs[0].id}`)).status, 200);
    assert.equal((await a.agent.get('/api/style-compare')).body.pairs.length, 0);
  });

  test('申請刪除帳號：雙方都不再看到這組對照；取消刪除時搬回；下載資料只列對方姓名', async () => {
    const { db, reg } = await setup();
    const a = await reg('甲', 'a@b.co');
    const b = await reg('乙', 'b@b.co');
    for (const u of [a, b]) await u.agent.post('/api/submissions').send({ assessmentId: 'disc', result: disc(3, 4, 3, 2) });
    const { code } = (await a.agent.post('/api/style-compare/link')).body.link;
    await b.agent.post('/api/style-compare/accept').send({ code });
    const userA = db.data.users.find((u) => u.id === a.id);
    assert.deepEqual(exportUserData(db, userA).styleCompares.map((x) => x.partnerName), ['乙']);
    requestDeletion(db, userA);
    assert.equal((await b.agent.get('/api/style-compare')).body.pairs.length, 0);
    cancelDeletion(db, userA);
    assert.equal((await b.agent.get('/api/style-compare')).body.pairs.length, 1);
  });

  test('需要登入', async () => {
    const { app } = await setup();
    assert.equal((await request(app).get('/api/style-compare')).status, 401);
    assert.equal((await request(app).post('/api/style-compare/accept').send({ code: 'X' })).status, 401);
  });
});
