import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList } from 'lucide-react';
import { api } from '../api/client';
import { useFeatures } from '../hooks/useFeatures';

/** 結果頁弱項旁的「加入發展計畫」：有生效中主管的學員才出現。只把構面帶到編輯畫面，不存檔、不送出，也不帶分數。 */
export default function AddToPlanButton({ assessmentId, dimension }) {
  const { manager: on } = useFeatures();
  const [eligible, setEligible] = useState(false);
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    Promise.resolve(api.myPlans()).then((d) => alive && setEligible(d.eligible.length > 0)).catch(() => {});
    return () => { alive = false; };
  }, [on]);
  if (!eligible || !dimension?.id) return null;
  return (
    <Link to="/my-plan" state={{ addItem: { assessmentId, dimensionId: dimension.id, dimensionName: dimension.name } }} aria-label={`把「${dimension.name}」加入發展計畫`}
      className="tap mt-1 inline-flex items-center gap-1 text-sm font-semibold text-ink-700 underline underline-offset-2 print:hidden"><ClipboardList className="h-4 w-4" aria-hidden="true" /> 加入發展計畫</Link>
  );
}
