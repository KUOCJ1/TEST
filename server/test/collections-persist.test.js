import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDb } from '../src/db.js';
import { createReminderSender, isCapped } from '../src/lib/reminders.js';

const files = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
// 刻意只放記憶體的集合：LINE 綁定碼 10 分鐘就過期，重啟後重新產生即可。
const MEMORY_ONLY = new Set(['lineLinkCodes']);

test('程式用到的每個集合都會存進資料庫', () => {
  const src = new URL('../src', import.meta.url).pathname;
  const used = new Set(files(src).flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/\bdb\.data\.([a-zA-Z]+)/g)].map((m) => m[1])));
  const list = fs.readFileSync(path.join(src, 'db.js'), 'utf8').match(/const COLLECTIONS = \[([^\]]+)\]/)[1];
  const missing = [...used].filter((k) => !list.includes(`'${k}'`) && !MEMORY_ONLY.has(k));
  assert.deepEqual(missing, []);
});

test('重新啟動後，每週提醒上限仍然有效', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'db-'));
  const file = path.join(dir, 'db.json');
  const now = Date.now();
  const db = createDb(file);
  db.data.users.push({ id: 'u1', name: '甲', email: 'u1@example.com', role: 'user' });
  const send = createReminderSender(db, { kind: 'x', now, mailConfigured: true, lineConfigured: false, send: async () => ({ ok: true }) });
  assert.equal((await send({ to: 'u1@example.com', subject: 's', text: 't' })).ok, true);
  assert.equal(isCapped(createDb(file), 'u1', now + 1000), true);
  fs.rmSync(dir, { recursive: true, force: true });
});
