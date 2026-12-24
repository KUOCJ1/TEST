/**
 * 每位使用者每日 AI 額度：小幫手與備課助手共用同一份計數。
 * 記憶體內計數（重啟歸零，單機足夠）；管理員額度較高。可用 CHAT_DAILY_LIMIT 調整。
 */
export function createAiQuota(dailyLimit = Number(process.env.CHAT_DAILY_LIMIT) || 100) {
  const daily = new Map();
  return function takeQuota(user) {
    const day = new Date().toISOString().slice(0, 10);
    const e = daily.get(user.id);
    const used = e && e.day === day ? e.count : 0;
    if (used >= (user.role === 'admin' ? dailyLimit * 5 : dailyLimit)) return false;
    daily.set(user.id, { day, count: used + 1 });
    if (daily.size > 5000) for (const [k, v] of daily) if (v.day !== day) daily.delete(k);
    return true;
  };
}
