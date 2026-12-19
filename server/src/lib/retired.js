// 題庫下架（2026-12）：把某些題庫從平台「整個拿掉」，但保留資料、可還原。
//
// 設定方式：`.env` 的 RETIRED_ASSESSMENT_IDS=leadership-9d,leadership-360-70（逗號分隔；沒設定＝沒有下架的題庫）。
// 啟動時（createApp）會把這些題庫在資料庫裡標成 `retired: true` 並強制 `enabled: false`，所以既有的所有「未開放」檢查
// （評量清單、作答、開班、邀請他評）都自動擋下；另外：
//   - 管理員不能把已下架的題庫重新啟用（要先從 .env 移除，才能還原）；
//   - 學員的「我的作答」不再列出已下架題庫的紀錄（資料仍在資料庫，管理者與教練為了交接與管理仍看得到，
//     學員的「下載我的資料」也仍包含自己的作答，因為那是個人資料權利）。
// 從 .env 移除某個 id 並重啟：`retired` 標記會被清掉，但 `enabled` 維持停用，要管理者手動再啟用，不會自動復活。
export const retiredIdsFromEnv = (env = process.env) => new Set(String(env.RETIRED_ASSESSMENT_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean));

import { archiveRetiredGroups } from './groupArchive.js';

// 下架的題庫同時把用到它的班級封存（lib/groupArchive.js）：資料保留、班級唯讀、停止寄信。
export function syncRetiredAssessments(db, env = process.env) {
  const ids = retiredIdsFromEnv(env);
  let changed = 0;
  for (const a of db.data.assessments ?? []) {
    if (ids.has(a.id)) {
      if (!a.retired || a.enabled) { a.retired = true; a.enabled = false; changed += 1; }
    } else if (a.retired) { delete a.retired; changed += 1; }
  }
  if (changed) db.persist();
  const { archived } = archiveRetiredGroups(db, ids);
  return { ids: [...ids], changed, archived };
}

export const isRetiredAssessment = (db, id) => Boolean((db.data.assessments ?? []).find((a) => a.id === id)?.retired);
