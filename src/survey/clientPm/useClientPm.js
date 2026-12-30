import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useFeatures } from '../hooks/useFeatures';

/** 是不是客戶窗口（有生效中的關係）。section 改變時重查，被解除後選單會消失。 */
export function useClientPm(section) {
  const { clientPm: on } = useFeatures();
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    Promise.resolve(api.clientPmStatus()).then((d) => alive && setActive(Boolean(d?.active))).catch(() => alive && setActive(false));
    return () => { alive = false; };
  }, [on, section]);
  return Boolean(on && active);
}

/** 學員端：哪些窗口看得到我是否完成。 */
export function useClientViewers() {
  const { clientPm: on } = useFeatures();
  const [viewers, setViewers] = useState([]);
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    Promise.resolve(api.clientPmViewers()).then((v) => alive && setViewers(v ?? [])).catch(() => {});
    return () => { alive = false; };
  }, [on]);
  return on ? viewers : [];
}
