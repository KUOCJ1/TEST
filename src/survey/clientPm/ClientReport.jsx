import { useState } from 'react';
import { createPortal } from 'react-dom';
import { CoverPage, ExecutiveSummaryPage, OverviewPage, PrePostPage, ReportFooter } from '../components/GroupPrintableReport';
import { GroupReadView } from '../components/MobileReportViews';
import { getAssessment } from '../data/assessments/index.js';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { useReportFilename } from '../hooks/useReportFilename.js';
import { formatDate } from '../utils/format';
import { supportsPrePost } from '../utils/prePost.js';
import { REPORT_KIND, reportFilename } from '../utils/reportFilename.js';
import { buildExecutiveSummary } from '../utils/groupSummary.js';

/** 伺服器給的彙總（server/src/lib/clientReport.js）→ 班級報告共用版面要的格式。這裡沒有任何個人資料。 */
function toReport(d, config, releasedAt) {
  const named = (x) => ({ ...(config.DIMENSIONS.find((c) => c.id === x.id) ?? { name: x.name ?? x.id }), ...x, name: config.DIMENSIONS.find((c) => c.id === x.id)?.name ?? x.name ?? x.id });
  const levelDistribution = (d.levels ? config.LEVELS : []).map((l) => ({ id: l.id, badge: l.badge, color: l.color, count: d.levels[l.id] ?? 0 }));
  const dimensionAverages = config.DIMENSIONS.map((c) => named(d.dimensions.find((x) => x.id === c.id) ?? { id: c.id, percent: 0 }));
  return {
    group: { ...d.group, publishedAt: releasedAt ?? null, learnerIds: Array(d.memberCount).fill('') },
    stats: { respondents: d.respondents, completed: d.respondents + d.excludedOldVersion, excludedOldVersion: d.excludedOldVersion, avgTotal: d.avgTotal, avgPercent: d.avgPercent, maxScore: d.maxScore, dimensionAverages, levelDistribution },
    chapter: d.prePost && supportsPrePost(config) ? { ...d.prePost, levelUp: null, unpaired: null, dimensions: d.prePost.dimensions.map(named) } : null,
  };
}

/** 客戶窗口的班級彙總報告（也給教練發布前預覽）：版面沿用班級報告客戶版，不含課後問卷、目標與會談。 */
export default function ClientReport({ data, releasedAt = null, onClose }) {
  const config = getAssessment(data.group.assessmentId);
  const mobile = useIsMobile();
  const [showA4, setShowA4] = useState(false);
  const filename = reportFilename({ kind: REPORT_KIND.group, assessmentId: data.group.assessmentId, groupName: data.group.name, detail: '客戶版' });
  const print = useReportFilename(filename);
  const portal = document.getElementById('report-portal');
  if (!portal || !config) return null;
  const { group, stats, chapter } = toReport(data, config, releasedAt);
  const date = formatDate(releasedAt ?? new Date().toISOString());
  const summary = {
    ...buildExecutiveSummary({ stats, memberCount: data.memberCount, prepost: null }),
    change: chapter ? { n: chapter.n, meanDelta: chapter.delta, improved: chapter.improved, declined: chapter.declined } : null,
  };
  const button = { background: 'transparent', color: 'rgba(255,255,255,0.85)', border: '1px solid rgba(255,255,255,0.25)', padding: '8px 14px', borderRadius: 8, fontWeight: 600, fontSize: 13, cursor: 'pointer' };
  const pages = (
    <ReportFooter label="本報告只有全班彙總，僅供貴公司推動課程與人才發展使用，不作考績或人事決定">
      <div style={{ background: '#fff', fontFamily: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif' }}>
        <CoverPage group={group} stats={stats} config={config} memberCount={data.memberCount} minRequired={data.minRequired} />
        <ExecutiveSummaryPage group={group} summary={summary} date={date} stats={stats} />
        <OverviewPage group={group} stats={stats} date={date} />
        {chapter && <PrePostPage group={group} chapter={chapter} date={date} />}
      </div>
    </ReportFooter>
  );
  return createPortal(
    <>
      <div className="report-toolbar">
        <div>
          <span style={{ fontWeight: 700, fontSize: 14 }}>班級彙總報告</span>
          <span style={{ fontSize: 12, opacity: 0.75, marginLeft: 10 }}>{group.name}{!releasedAt && '．預覽，尚未發布'}</span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <button type="button" onClick={print} style={{ ...button, background: '#153f36', color: '#fff', fontWeight: 700 }}>列印 / 存為 PDF</button>
          {mobile && <button type="button" onClick={() => setShowA4((v) => !v)} style={button}>{showA4 ? '看閱讀版' : '看 A4 原版'}</button>}
          <button type="button" onClick={onClose} style={button}>關閉報告</button>
        </div>
      </div>
      {mobile ? (
        <>
          <div className={`report-read ${showA4 ? 'report-read-hidden' : ''}`}><GroupReadView group={group} stats={stats} rows={[]} results={[]} config={config} date={date} summary={summary} prePostChapter={chapter} showRanking={false} /></div>
          <div className={`report-a4 ${showA4 ? '' : 'report-a4-hidden'}`}>{pages}</div>
        </>
      ) : pages}
    </>,
    portal,
  );
}
