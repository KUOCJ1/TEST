import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb } from '../src/db.js';
import { recordMailFailure } from '../src/lib/mailLog.js';

const fail = { ok: false, code: 'SEND_ERROR', error: 'connect ECONNREFUSED' };
describe('寄信失敗紀錄不能拖垮存檔', () => {
  test('連續兩封寄信失敗之後，其他資料仍然存得進去、重啟後都在', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'mailfail-')), 'db.json'); const db = createDb(file);
    recordMailFailure(db, fail); recordMailFailure(db, fail);
    db.data.goals.push({ id: 'g1' }); db.persist();
    const again = createDb(file); assert.equal(again.data.goals.length, 1); assert.equal(again.data.mailFailures.length, 2);
  });
  test('以前留下、沒有 id 的紀錄也不會撞在一起', () => {
    const db = createDb(':memory:'); db.data.mailFailures.push({ at: '2026-12-25T00:00:00Z' }, { at: '2026-12-25T00:00:01Z' });
    db.persist(); recordMailFailure(db, fail); db.persist(); assert.equal(db.data.mailFailures.length, 3);
  });
});
