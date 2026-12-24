import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { LearningContext, LEARNING_DEFAULT_VALUE } from './learningContext';

/** 學員端：向伺服器問這筆結果（或這份評量最新一筆）適用的學習發展方式。查詢失敗時用預設，不影響看報告。 */
export default function LearningScope({ assessmentId = null, submissionId = null, children }) {
  const key = `${assessmentId ?? ''}:${submissionId ?? ''}`;
  const [state, setState] = useState({ key: null, value: null });
  useEffect(() => {
    let alive = true;
    Promise.resolve()
      .then(() => api.learningOptions({ assessmentId, submissionId }))
      .then((d) => (d?.options ? { ...d, submissionId } : LEARNING_DEFAULT_VALUE))
      .catch(() => LEARNING_DEFAULT_VALUE)
      .then((value) => { if (alive) setState({ key, value }); });
    return () => { alive = false; };
  }, [key, assessmentId, submissionId]);
  return <LearningContext.Provider value={state.key === key ? state.value : null}>{children}</LearningContext.Provider>;
}
