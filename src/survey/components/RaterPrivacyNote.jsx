import { getAssessment } from '../data/assessments/index.js';

/**
 * 評分前告訴評分者「誰看得到」（BACKLOG M02）。實際規則：server/src/lib/rateePrivacy.js 與 coachScope.js。
 * 羅盤的規則不同（教練也看不到），用題庫自己的 RATER_NOTICE，這裡不顯示。
 */
export default function RaterPrivacyNote({ assessmentId, className = '' }) {
  const config = getAssessment(assessmentId);
  if (!config?.SUPPORTS_360 || config.STRICT_RATER_PRIVACY) return null;
  return (
    <div role="note" className={`rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-left text-sm leading-relaxed text-slate-600 ${className}`}>
      <p className="font-semibold text-slate-700">誰看得到你的評分</p>
      <p className="mt-1">對方看不到是誰評的：同一類評分者滿 3 位才單獨顯示，不足時併入「他評合計」，合計不足 3 位就不顯示。</p>
      <p className="mt-1"><strong className="text-slate-700">本班教練與平台管理員看得到你的姓名與你給的分數</strong>，用來協助對方解讀回饋。</p>
    </div>
  );
}
