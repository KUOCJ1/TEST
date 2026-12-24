import { ExternalLink, FolderOpen } from 'lucide-react';
import { useLearning } from '../learning/learningContext';
import { getAssessment } from '../data/assessments/index.js';

/** 教練自備教材：班級勾選才出現。對應到這次重點構面的排前面。 */
export default function CoachMaterials({ assessmentId = null, dimensions = [] }) {
  const learning = useLearning();
  const list = learning?.options.materials ? learning.materials ?? [] : [];
  if (list.length === 0) return null;
  const focus = new Set(dimensions.map((d) => d.id));
  const nameOf = (id) => getAssessment(assessmentId)?.DIMENSIONS?.find((d) => d.id === id)?.name;
  const sorted = [...list].sort((a, b) => Number(focus.has(b.dimensionId)) - Number(focus.has(a.dimensionId)));
  return (
    <section aria-label="教練準備的教材" className="mt-6 rounded-md bg-paper-50 p-4 ring-1 ring-paper-300">
      <h3 className="mb-3 flex items-center gap-1.5 font-semibold text-slate-700"><FolderOpen className="h-4 w-4 text-brass-500" aria-hidden="true" /> 教練準備的教材</h3>
      <ul className="space-y-2.5">
        {sorted.map((m) => (
          <li key={m.id}>
            <a href={m.url} target="_blank" rel="noopener noreferrer" className="group flex min-h-[44px] items-start gap-2 rounded-lg px-2 py-1.5 -mx-2 transition-colors hover:bg-paper-200">
              <ExternalLink className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-brass-600" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block break-words text-sm font-semibold text-slate-700 group-hover:text-brass-700">{m.title}<span className="sr-only">（新分頁開啟）</span></span>
                {(m.note || nameOf(m.dimensionId)) && (
                  <span className="mt-0.5 block break-words text-xs leading-relaxed text-slate-500">
                    {nameOf(m.dimensionId) && <span className="font-semibold text-brass-600">{nameOf(m.dimensionId)}{m.note ? '：' : ''}</span>}{m.note}
                  </span>
                )}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
