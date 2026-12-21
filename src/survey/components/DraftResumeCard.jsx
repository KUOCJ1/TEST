import { PencilLine } from 'lucide-react';
import { findDrafts } from '../utils/draftProgress.js';

const RATER_LABEL = { manager: '主管', peer: '同儕', subordinate: '部屬' };

// 首頁：作答到一半離開的人，一眼看得到「有一份作答進行中」，並一鍵回到原本的題目。
// 只看這台裝置上的草稿（答案本來就只存在這裡）；送出後草稿會被清掉，這張卡就自然消失。
export default function DraftResumeCard({ userId, assessments, onResume }) {
  const drafts = findDrafts(userId, assessments);
  if (drafts.length === 0) return null;
  return (
    <section aria-label="作答進行中" className="mb-4 space-y-2">
      {drafts.map((d) => (
        <div key={d.key} className="flex flex-col gap-3 rounded-2xl border border-brass-200 bg-brass-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <PencilLine className="mt-0.5 h-5 w-5 shrink-0 text-brass-600" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-800">
                {d.raterType === 'self'
                  ? `你有一份作答進行中：${d.assessmentName}`
                  : `你有一份評測他人（${RATER_LABEL[d.raterType]}）的作答進行中：${d.assessmentName}`}
              </p>
              <p className="mt-0.5 text-xs text-slate-600">已作答 {d.answered} 題，答案暫存在這台裝置，回去就會接著填。</p>
            </div>
          </div>
          <button type="button" className="btn-primary btn-sm shrink-0 whitespace-nowrap" onClick={() => onResume(d)}>
            繼續作答
          </button>
        </div>
      ))}
    </section>
  );
}
