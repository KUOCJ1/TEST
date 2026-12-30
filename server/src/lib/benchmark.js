import { MIN_GROUP } from './privacyThreshold.js';

// 全站常模分批更新。每有一份新作答就更新的話，知道「誰剛完成」的人比對前後兩次就能得出他的總分。
// 做法：依時間排好，滿 MIN_GROUP 位先公布第一批，之後每累積 BATCH_PEOPLE 位「不同的人」有新作答才併入下一批。
// 數人不數筆：同一個人可以重做很多次，數筆數就能用自己的作答把別人那一筆孤立出來。
// 每次都從作答資料推算，不另外存東西，重啟服務也不會提早更新。
export const BATCH_PEOPLE = 5;

/** 目前可以公布的作答：每人只留最新一筆。 */
export function publishedLatest(submissions) {
  const published = new Map();
  let pending = new Map();
  for (const s of [...submissions].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))) {
    pending.set(s.userId, s);
    if (pending.size < (published.size ? BATCH_PEOPLE : MIN_GROUP)) continue;
    for (const [userId, latest] of pending) published.set(userId, latest);
    pending = new Map();
  }
  return [...published.values()];
}
