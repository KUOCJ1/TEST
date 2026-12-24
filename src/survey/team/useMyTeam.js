import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useFeatures } from '../hooks/useFeatures';

/** 有生效中的指派才出現「我的團隊」。section 改變（換分頁）時重查，被解除後入口會消失。 */
export function useMyTeam(section) {
  const { manager: on } = useFeatures();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    Promise.resolve(api.team()).then((m) => alive && setCount(m?.length ?? 0)).catch(() => alive && setCount(0));
    return () => { alive = false; };
  }, [on, section]);
  return on && count > 0;
}
