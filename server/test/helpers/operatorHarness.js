import request from 'supertest';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db.js';
import { hashPassword } from '../../src/auth.js';
import { newSecret, encryptSecret, hotp, STEP_SECONDS } from '../../src/lib/totp.js';
import { createKey } from '../../src/lib/aiOperator.js';

// AI 營運員測試共用：建立 app、使用者、金鑰（執行時產生，不寫死任何金鑰字串）。
export const JWT_SECRET = 'test-secret-please-change';
export const DAY = 86400000;

export async function setup({ trustProxy = 0 } = {}) {
  const db = createDb(':memory:');
  const app = createApp({ db, jwtSecret: JWT_SECRET, trustProxy });
  const pw = await hashPassword('abcdef12');
  const mk = (name, role, extra = {}) => ({ id: randomUUID(), name, email: `${name}@b.co`, role, passwordHash: pw, createdAt: new Date().toISOString(), profile: { company: 'X', title: 'Y' }, ...extra });
  const admin = mk('admin', 'admin');
  const coach = mk('coach', 'coach');
  const learners = [1, 2, 3, 4].map((i) => mk(`learner${i}`, 'user'));
  db.data.users.push(admin, coach, ...learners);
  const totpSecret = newSecret();
  /** 管理員啟用兩步驟驗證（登入之後才設定，避免登入用掉驗證碼的時間步）。 */
  const enableTotp = () => { admin.totp = { enc: encryptSecret(totpSecret, JWT_SECRET), lastStep: -1 }; };
  const codeAt = (offset = 0) => hotp(totpSecret, Math.floor(Date.now() / 1000 / STEP_SECONDS) + offset);
  const loginAs = async (u) => {
    const a = request.agent(app);
    const r = await a.post('/api/auth/login').send({ email: u.email, password: 'abcdef12' });
    assert.equal(r.status, 200, `login ${u.name}: ${JSON.stringify(r.body)}`);
    return a;
  };
  const adminAgent = async () => loginAs(admin);
  const { token, key } = createKey(db, { name: '測試金鑰', createdBy: admin.id });
  const op = (method, path) => request(app)[method](`/api/operator${path}`).set('Authorization', `Bearer ${token}`);
  return { db, app, admin, coach, learners, totpSecret, enableTotp, codeAt, token, key, op, adminAgent, loginAs, mk };
}

export const makeGroup = (db, coach, learners, extra = {}) => {
  const g = {
    id: randomUUID(), name: '測試班', companyName: '甲公司', assessmentId: 'ai-competency', coachId: coach.id, coachName: coach.name,
    memberIds: learners.map((l) => l.id), startDate: null, endDate: null, createdAt: new Date().toISOString(), ...extra,
  };
  db.data.groups.push(g);
  return g;
};

export const addSelfSubmission = (db, user, group, phase, avg) => db.data.submissions.push({
  id: randomUUID(), userId: user.id, rateeId: user.id, groupId: group.id, assessmentId: group.assessmentId, phase, raterType: 'self',
  createdAt: new Date().toISOString(), answers: {}, result: { dimensions: [{ id: 'd1', name: '構面一', average: avg }], percent: 50 },
});
