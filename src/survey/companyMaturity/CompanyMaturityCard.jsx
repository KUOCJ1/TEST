import { useEffect, useState } from 'react';
import { Building2 } from 'lucide-react';
import { api } from '../api/client';

// 首頁的入口卡片：獨立題組（不在一般評量清單裡）。評測沒開放或載入失敗時不顯示。
export default function CompanyMaturityCard({ onOpen }) {
  const [cfg, setCfg] = useState(null);
  useEffect(() => {
    let alive = true;
    Promise.resolve().then(() => api.companyMaturityConfig()).then((c) => alive && setCfg(c)).catch(() => {});
    return () => { alive = false; };
  }, []);
  if (!cfg?.enabled) return null;
  return (
    <section aria-label={cfg.copy.title} className="surface mt-6 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <Building2 className="mt-1 h-6 w-6 shrink-0 text-ink-700" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-bold text-slate-900">{cfg.copy.title}</h3>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">{cfg.copy.subtitle}</p>
          <p className="mt-2 text-sm">
            <a href={`${import.meta.env.BASE_URL}guide/company-ai-maturity`} target="_blank" rel="noreferrer" className="tap font-semibold text-brass-600 underline">先了解這份評測</a>
          </p>
          <button type="button" onClick={onOpen} className="btn-primary mt-3 min-h-[44px] rounded-full px-5 py-2 text-sm font-semibold">進入評測</button>
        </div>
      </div>
    </section>
  );
}
