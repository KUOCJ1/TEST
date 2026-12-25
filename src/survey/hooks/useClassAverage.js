import { useEffect, useState } from 'react';
import { api } from '../api/client';

/** 班級平均（個人 AI 應用力自評）。看自己的結果時由伺服器給同班平均（3 人以上）；教練看學員時沿用傳進來的班級平均。 */
export function useClassAverage(submissionId, fallback) {
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!submissionId) return undefined;
    let alive = true;
    api.aiClassAverage(submissionId).then((dims) => alive && setState({ id: submissionId, dims })).catch(() => alive && setState({ id: submissionId, other: true }));
    return () => { alive = false; };
  }, [submissionId]);
  if (!submissionId) return fallback;
  if (state?.id !== submissionId) return null; // 還在讀，先不畫，免得把全站平均當成班級平均
  return state.other ? fallback : state.dims;
}
