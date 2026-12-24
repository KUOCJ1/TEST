import { focusDimension } from '../utils/focus';
import { activitiesFor, focusSubsWithActivities } from '../data/development-activities';
import Collapsible from './Collapsible';
import QuickGoalButton from './QuickGoalButton';
import { useLearning } from '../learning/learningContext';

// 結果頁的「發展活動建議」（Sprint 45）：焦點構面裡分數最低的兩個子能力，各給做中學／向人學／自己學三個活動，
// 可以一鍵訂成目標。沒有子能力分數或沒有活動資料的評量不顯示。
export default function DevelopmentActivities({ result, readOnly = false }) {
  const learning = useLearning();
  const focus = focusDimension(result?.dimensions ?? []);
  const subs = focusSubsWithActivities(focus);
  if (!focus || subs.length === 0 || !learning?.options.goals) return null;
  return (
    <Collapsible
      id="section-activities"
      title="發展活動建議"
      summary={`針對「${focus.name}」最值得先練的 ${subs.length} 個子能力：做中學、向人學、自己學`}
    >
      <div className="space-y-4">
        {subs.map((s) => (
          <div key={s.id}>
            <p className="font-semibold text-slate-700">
              {s.name}
              <span className="ml-2 text-xs font-normal text-slate-500">平均 {s.average.toFixed(1)} 分</span>
            </p>
            <ul className="mt-2 space-y-2">
              {activitiesFor(s.id).map((a) => (
                <li key={a.type} className="rounded-lg bg-paper-50 px-3 py-2 ring-1 ring-paper-300">
                  <p className="text-xs font-semibold text-brass-600">{a.label}<span className="ml-1 font-normal text-slate-500">・{a.hint}</span></p>
                  <p className="mt-0.5 text-sm leading-relaxed text-slate-700">{a.text}</p>
                  {!readOnly && (
                    <div className="mt-1">
                      <QuickGoalButton
                        assessmentId={result.assessmentId}
                        dimension={{ id: focus.id, name: focus.name, average: focus.average }}
                        text={`練習「${s.name}」：${a.text}`}
                        label="訂成目標"
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Collapsible>
  );
}
