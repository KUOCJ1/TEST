import { useEffect, useState } from 'react';
import { api } from '../api/client';

/** 情境判讀的狀態。鎖住、沒有權限或讀取失敗時 enabled 為 false，畫面就不顯示這一段。 */
export function useLeaderScenarios(submissionId) {
  const [state, setState] = useState({ enabled: false });
  useEffect(() => { let alive = true; api.leaderScenarios(submissionId).then((d) => alive && setState(d ?? { enabled: false })).catch(() => alive && setState({ enabled: false })); return () => { alive = false; }; }, [submissionId]);
  return [state, setState];
}
