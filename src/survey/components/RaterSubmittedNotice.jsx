import { forwardRef } from 'react';
import { CheckCircle2 } from 'lucide-react';

const RATER_LABEL = { manager: '主管', peer: '同儕', subordinate: '部屬' };

/**
 * 他評（評測他人）送出後的畫面。
 * 這份結果是「對方的」，不是你的：不顯示分數、落點與建議，只確認已送出、標明剛評的是誰。
 * 不用「你的風格」「你的落點」這類字樣，避免被當成自己的成績。
 */
const RaterSubmittedNotice = forwardRef(function RaterSubmittedNotice({ rateeName, raterType, assessmentName }, ref) {
  const role = RATER_LABEL[raterType];
  return (
    <section ref={ref} aria-label="他評已送出" className="mt-6 rounded-2xl border border-brass-200 bg-brass-50 px-5 py-7 text-center">
      <CheckCircle2 className="mx-auto h-9 w-9 text-brass-600" aria-hidden="true" />
      <h2 className="mt-3 text-xl font-bold text-slate-900">已送出，謝謝你的回饋</h2>
      <p className="mt-3 text-[15px] leading-relaxed text-slate-700" data-testid="rated-who">
        你剛評的是「{rateeName || '受評者'}」{role ? `（${role}）` : ''}
        {assessmentName ? `，評測：${assessmentName}` : ''}。
      </p>
      <p className="mt-2 text-sm leading-relaxed text-slate-500">
        這是你對對方的觀察，不會成為你自己的結果，也不會出現在「我的分析」。對方的彙總會依匿名規則在人數足夠時才呈現。
      </p>
    </section>
  );
});

export default RaterSubmittedNotice;
