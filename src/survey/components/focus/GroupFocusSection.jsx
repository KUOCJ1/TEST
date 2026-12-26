import { GroupExtra } from './focusExtra.jsx';

/** 班級報告的附加區塊：題庫專屬的彙總（focusExtra.jsx 的 GroupExtra），教練版另列最弱構面對應的課程單元。 */
export default function GroupFocusSection({ group, config, stats, isClient }) {
  const weakest = [...stats.dimensionAverages].sort((a, b) => a.percent - b.percent).slice(0, 2); const units = !isClient && config.COURSE_UNITS;
  return (
    <div style={{ padding: '16px 24px', fontSize: 12, lineHeight: 1.8, color: '#26332f', breakInside: 'avoid' }}>
      <GroupExtra group={group} config={config} />
      {units && <><strong>建議的課程單元</strong><ul style={{ listStyle: 'disc', paddingLeft: 18 }}>{weakest.map((d) => <li key={d.id}>{d.name}（{(d.percent / 20).toFixed(1)}）→ {units[d.id]}</li>)}</ul></>}
    </div>);
}
