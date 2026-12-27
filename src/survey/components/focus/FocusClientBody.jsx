import RadarChart from '../RadarChart';
import GroupFocusSection from './GroupFocusSection.jsx';
import { getAssessment } from '../../data/assessments/index.js';
import { signedDelta } from '../../utils/focusReport.js';

const box = { border: '1px solid #d3dad4', borderRadius: 8, padding: '12px 14px', marginBottom: 14, breakInside: 'avoid' };
const h = { fontSize: 14, fontWeight: 800, marginBottom: 8 };

/**
 * 「以構面為主」的評量給客戶看的班級彙總：只有各構面平均、最需要補的兩個構面、前後測的構面平均、情境平均答對題數。
 * 不放總分、達成率、落點人數與進退步人數（總分只給本人與教練；人數少時分布會被認出是誰）。A4 與手機閱讀版共用。
 */
export default function FocusClientBody({ group, stats, chapter }) {
  const config = getAssessment(group.assessmentId); const rows = stats.dimensionAverages.map((d) => ({ ...d, average: d.percent / 20 }));
  const weakest = [...rows].sort((a, b) => a.average - b.average).slice(0, 2); const delta = new Map((chapter?.dimensions ?? []).map((d) => [d.id, d]));
  return (
    <div style={{ padding: 'clamp(16px, 4vw, 32px) clamp(16px, 6vw, 52px)', color: '#1c2824', fontSize: 12, lineHeight: 1.75 }}>
      <div style={box}><h3 style={h}>各構面平均（1 到 5 分）</h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
          <div style={{ flex: '1 1 260px', maxWidth: 340 }}><RadarChart dimensions={rows} size={220} zhLabels /></div>
          <div style={{ flex: '1 1 220px' }}>{rows.map((d) => <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '4px 0', borderBottom: '1px solid #efede6' }}><span>{d.name}</span><span><strong>{d.average.toFixed(1)}</strong> {config.dimensionRating(d.average).label}</span></div>)}</div>
        </div></div>
      <div style={box}><h3 style={h}>最需要一起補的兩個構面</h3>{weakest.map((d) => <p key={d.id} style={{ marginBottom: 6 }}><strong>{d.name}（{d.average.toFixed(1)}）：</strong>{config.DIMENSION_ADVICE[d.id].develop}</p>)}</div>
      {delta.size > 0 && <div style={box}><h3 style={h}>課前課後比較</h3><p>只比較兩次都有作答的 {chapter.n} 人，描述性比較，不代表因果。</p>
        {rows.filter((d) => delta.has(d.id)).map((d) => { const x = delta.get(d.id); return <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '4px 0', borderBottom: '1px solid #efede6' }}><span>{d.name}</span><span>{x.pre.toFixed(1)} → {x.post.toFixed(1)}（{signedDelta(x.post - x.pre)}）</span></div>; })}</div>}
      <GroupFocusSection group={group} config={config} stats={stats} isClient />
    </div>);
}
