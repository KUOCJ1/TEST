import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { PULSE_ASSESSMENTS } from '../utils/pulse';
import PulseResultCard from '../components/PulseResultCard';

// 教練端：學員的追蹤 360° 彙總（與學員本人看到的同一份，不含個別回覆）。沒有追蹤時不顯示。
export default function CoachPulseSummary({ member }) {
  const assessmentId = member?.submission?.assessmentId ?? member?.submission?.result?.assessmentId;
  const supported = PULSE_ASSESSMENTS.has(assessmentId) && Boolean(member?.userId);
  const [pulses, setPulses] = useState([]);
  useEffect(() => {
    if (!supported) return undefined;
    let alive = true;
    Promise.resolve(api.rateePulses(member.userId, assessmentId))
      .then((xs) => alive && setPulses(xs ?? []))
      .catch(() => alive && setPulses([]));
    return () => { alive = false; };
  }, [supported, member?.userId, assessmentId]);
  if (!supported || pulses.length === 0) return null;
  return (
    <section aria-label="追蹤 360° 結果" className="mb-5 space-y-3">
      <h4 className="text-sm font-bold text-slate-700">追蹤 360°</h4>
      {pulses.map((p) => <PulseResultCard key={p.id} pulse={p} />)}
    </section>
  );
}
