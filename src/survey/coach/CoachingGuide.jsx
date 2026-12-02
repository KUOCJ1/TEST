import { useEffect, useMemo, useState } from 'react';
import { Compass } from 'lucide-react';
import { api } from '../api/client';
import { getAssessment } from '../data/assessments/index.js';
import { focusDimension, strongestDimension } from '../utils/focus';
import { build360Report } from '../utils/report360';
import { COACHING_GUIDE } from '../data/coaching-guide';
import { activitiesFor, focusSubsWithActivities } from '../data/development-activities';
import Collapsible from '../components/Collapsible';

// 教練帶人指南（Sprint 47）：依學員最新結果整理「可以借重的強項、優先陪伴的方向（帶人重點＋提問）、
// 可能的盲點（360° 他評，只用匿名後的他評合計）、可以一起選的發展活動」。
// 只用教練本來就看得到的資料；只出現在教練／管理員的成員詳情。
export default function CoachingGuide({ member }) {
  const result = member?.submission?.result;
  const assessmentId = member?.submission?.assessmentId ?? result?.assessmentId;
  const config = getAssessment(assessmentId);
  const dims = result?.dimensions ?? [];
  const strong = strongestDimension(dims);
  const focus = focusDimension(dims);
  const guide = focus ? COACHING_GUIDE[focus.id] : null;

  // 360° 盲點：只有一般 360° 題庫（非嚴格隱私）才取；他評不足時 build360Report 不會產生 blind。
  const [blind, setBlind] = useState([]);
  const supports360 = Boolean(guide && config?.SUPPORTS_360 && !config?.STRICT_RATER_PRIVACY);
  useEffect(() => {
    if (!supports360 || !member?.userId) return undefined;
    let alive = true;
    Promise.resolve(api.rateeSubmissions(member.userId, assessmentId))
      .then((subs) => { if (alive) setBlind(build360Report(subs, config)?.blind ?? []); })
      .catch(() => { if (alive) setBlind([]); });
    return () => { alive = false; };
  }, [supports360, member?.userId, assessmentId, config]);

  const subs = useMemo(() => focusSubsWithActivities(focus), [focus]);
  if (!guide || !strong) return null;

  return (
    <Collapsible id={`coach-guide-${member.userId}`} title="帶人指南" summary={`借重「${strong.name}」、優先陪伴「${focus.name}」${blind.length ? `、留意 ${blind.length} 個可能的盲點` : ''}`} defaultOpen>
      <div className="space-y-4 text-sm text-slate-700">
        <section aria-label="可以借重的強項">
          <h5 className="flex items-center gap-1.5 font-semibold text-ink-700"><Compass className="h-4 w-4" aria-hidden="true" /> 可以借重的強項</h5>
          <p className="mt-1">「{strong.name}」平均 {strong.average.toFixed(1)} 分。可以請他用這個強項帶動優先發展的方向，例如在相關任務中擔任示範或分享的角色。</p>
        </section>
        <section aria-label="優先陪伴的方向">
          <h5 className="font-semibold text-brass-600">優先陪伴的方向：{focus.name}（平均 {focus.average.toFixed(1)} 分）</h5>
          <p className="mt-1">{guide.focus}</p>
          <p className="mt-2 text-xs font-semibold text-slate-500">可以這樣問</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            {guide.questions.map((q) => <li key={q}>{q}</li>)}
          </ol>
        </section>
        {blind.length > 0 && (
          <section aria-label="可能的盲點">
            <h5 className="font-semibold text-red-700">可能的盲點（自評明顯高於他評）</h5>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {blind.map((d) => (
                <li key={d.id}>「{d.name}」自評 {d.self?.toFixed(1)}、他評 {d.others?.toFixed(1)}。可以先問他：「你覺得別人看到的你在這方面是什麼樣子？」</li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-slate-500">他評依匿名規則只用彙總分數，不涉及個別評分者。</p>
          </section>
        )}
        {subs.length > 0 && (
          <section aria-label="可以一起選的發展活動">
            <h5 className="font-semibold text-slate-700">可以一起選的發展活動</h5>
            <ul className="mt-1 space-y-1.5">
              {subs.flatMap((s) => activitiesFor(s.id).slice(0, 2).map((a) => (
                <li key={`${s.id}-${a.type}`} className="rounded-lg bg-paper-50 px-3 py-2 ring-1 ring-paper-300">
                  <span className="text-xs font-semibold text-brass-600">{s.name}・{a.label}</span>
                  <p className="mt-0.5">{a.text}</p>
                </li>
              )))}
            </ul>
          </section>
        )}
      </div>
    </Collapsible>
  );
}
