import { API_BASE } from '../api/client';

/** 匿名填答專用：不帶 cookie（credentials: 'omit'），伺服器完全不知道是哪個帳號。代碼放在內文，不放網址。 */
export async function answerCall(path, body) {
  let res;
  try {
    res = await fetch(`${API_BASE}/engagement${path}`, { method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new Error('連不上伺服器，答案還沒有送出，請稍後再試。'); }
  const data = await res.json().catch(() => null);
  if (!res.ok) { const e = new Error(data?.error || '暫時無法使用，請稍後再試。'); e.code = data?.code; throw e; }
  return data;
}
