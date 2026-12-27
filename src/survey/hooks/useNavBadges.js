import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { computeNavBadges } from '../utils/navBadges';

/**
 * 導覽列的待辦數字。換到別的分頁（第一層路徑改變）或回到這個視窗時重新計算，
 * 讓做完一件事回到別頁時數字就會更新。任何一個請求失敗都當作沒有，不影響導覽。
 */
export function useNavBadges(section) {
  const [badges, setBadges] = useState({});
  const [focusTick, setFocusTick] = useState(0);
  useEffect(() => {
    const onFocus = () => setFocusTick((t) => t + 1);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);
  useEffect(() => {
    let alive = true;
    const opt = (p, fallback) => Promise.resolve(p).catch(() => fallback);
    Promise.all([
      opt(api.assessments(), []), opt(api.mySubmissions(), []), opt(api.myGroups(), []), opt(api.groupMembers(), []),
      opt(api.myGoals(), []), opt(api.groupInvites(), []), opt(api.myPractice(), null), opt(api.myReflections(), []),
      opt(api.pulsesToRate?.(), []), opt(api.raterInvitesMine?.(), null),
    ]).then(([assessments, mySubmissions, myGroups, groupMembers, goals, groupInvites, practice, reflections, pulses, invites]) => {
      if (!alive) return;
      setBadges(computeNavBadges({
        assessments, mySubmissions, myGroups, groupMembers, goals, groupInvites, practice, raterInvites: invites?.toRate ?? [],
        reflectionsPending: (reflections ?? []).filter((x) => !x.reflection).length,
        pulsesToRate: (pulses ?? []).length,
      }));
    });
    return () => { alive = false; };
  }, [section, focusTick]);
  return badges;
}
