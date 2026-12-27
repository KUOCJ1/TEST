import RadarChart from '../RadarChart';
import { formatDate } from '../../utils/format';
import { focusModel, signedDelta } from '../../utils/focusReport.js';
import { getAssessment } from '../../data/assessments/index.js';
import { HBar, PageFooter, PageMeta, SectionTitle } from '../printable-report/primitives.jsx';
import { useClassAverage } from '../../hooks/useClassAverage.js';
import { FocusExtraPrint } from './focusExtra.jsx';

const box = { border: '1px solid #d3dad4', borderRadius: 8, padding: '12px 14px', breakInside: 'avoid' };
/** 「以構面為主」的 A4 個人報告（REPORT = 'focus'）。手機閱讀版用 FocusResultPanel，兩邊內容要一致。 */
export default function FocusReportPages({ result, user, submittedAt, previous = null, submissionId = null, benchmarkDims: benchmark = null, comments = [] }) {
  const config = getAssessment(result.assessmentId); const benchmarkDims = useClassAverage(config.CLASS_AVERAGE ? submissionId : null, benchmark);
  const { rows, weakest, hasPrevious, hasBench } = focusModel(result, { previous, benchmarkDims });
  const byLevel = config.HEADLINE === 'level';
  return (
    <div style={{ background: '#fff', fontFamily: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif', padding: '32px 52px', color: '#1c2824' }}>
      <PageMeta name={user?.name ?? '—'} section="個人報告" date={formatDate(submittedAt)} assessmentName={result.assessmentName} />
      <SectionTitle sub={byLevel ? `總分 ${result.total}／${result.maxScore}${config.CUTS_PROVISIONAL ? '．等級切點為暫定' : ''}` : `總分 ${result.total}／${result.maxScore}（參考用，只給本人與教練）`}>{byLevel ? `${result.assessmentName}：${result.level.badge}` : result.assessmentName}</SectionTitle>
      {byLevel && <p style={{ fontSize: 11.5, lineHeight: 1.8, marginBottom: 12 }}>{result.level.desc}</p>}
      {config.PRIVACY_NOTE && <p style={{ ...box, fontSize: 11, lineHeight: 1.7, marginBottom: 12 }}>{config.PRIVACY_NOTE}</p>}
      <div style={{ display: 'flex', gap: 20, alignItems: 'center', breakInside: 'avoid' }}>
        <div style={{ width: 330, flexShrink: 0 }}><RadarChart dimensions={rows} compare={benchmarkDims} compareLabel={config.CLASS_AVERAGE ? '班級平均' : '平均'} size={240} zhLabels /></div>
        <div style={{ flex: 1 }}>{rows.map((d) => (
          <div key={d.id} style={{ marginBottom: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 11.5 }}><strong>{d.name}</strong><span><strong>{d.average.toFixed(1)}</strong> {config.dimensionRating(d.average).label}{d.delta !== null && `．較上次 ${signedDelta(d.delta)}`}{d.bench !== null && `．平均 ${d.bench.toFixed(1)}`}</span></div>
            <div style={{ marginTop: 3 }}><HBar userPct={d.percent} color={d.color} height={7} /></div>
          </div>))}</div>
      </div>
      <p style={{ fontSize: 10, color: '#414e48', margin: '4px 0 16px' }}>1 到 5 分，反向題已換算。{hasPrevious && '「較上次」和同版題庫的上一次作答比較。'}{hasBench && '完成 3 人以上才顯示平均。'}</p>
      <h3 style={{ fontSize: 14, fontWeight: 800, marginBottom: 8, breakAfter: 'avoid' }}>最需要補的兩個構面</h3>
      <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>{weakest.map((d) => <div key={d.id} style={{ ...box, flex: 1 }}><strong style={{ fontSize: 12 }}>{d.name}（{d.average.toFixed(1)}）</strong><ol style={{ listStyle: 'decimal', paddingLeft: 16, marginTop: 6, fontSize: 11, lineHeight: 1.75 }}>{d.actions.map((a) => <li key={a}>{a}</li>)}</ol></div>)}</div>
      <FocusExtraPrint config={config} submissionId={submissionId} />
      {comments.length > 0 && <div style={{ marginTop: 16 }}><h3 style={{ fontSize: 14, fontWeight: 800, marginBottom: 8 }}>指導教練回饋</h3>{comments.map((c) => <div key={c.id} style={{ ...box, fontSize: 11, lineHeight: 1.7, marginBottom: 8 }}><strong>{c.coachName ?? '教練'}</strong><p style={{ whiteSpace: 'pre-wrap' }}>{c.text}</p>{c.tips?.length > 0 && <ul style={{ listStyle: 'disc', paddingLeft: 16 }}>{c.tips.map((t) => <li key={t}>{t}</li>)}</ul>}</div>)}</div>}
      <PageFooter label="本報告屬機密文件，僅限受測者、所屬班級教練與平台管理員閱覽" />
    </div>);
}
