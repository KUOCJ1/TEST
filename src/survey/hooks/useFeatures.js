import { useEffect, useState } from 'react';
import { api } from '../api/client';

// 還沒對外開放的功能開關（server/src/lib/features.js）。查詢失敗或還沒回來都視為關閉。
let cached = null;
const load = () => (cached ??= Promise.resolve().then(() => api.features()).catch(() => { cached = null; return {}; }));
export const resetFeatures = () => { cached = null; };

export function useFeatures() {
  const [features, setFeatures] = useState({});
  useEffect(() => {
    let alive = true;
    load().then((f) => { if (alive) setFeatures(f ?? {}); });
    return () => { alive = false; };
  }, []);
  return features;
}
