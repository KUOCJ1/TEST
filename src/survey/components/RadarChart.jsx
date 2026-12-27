import { Fragment, useId } from 'react';
import { dimLabel, englishAlias } from '../utils/dimensionLabel.js';
import { PRINT_LABEL_FONT, printPadX } from '../utils/radarPrint.js';

/**
 * 純 SVG 六角雷達圖，無第三方相依。
 * @param {Array<{name,subtitle,percent,color}>} dimensions 各構面（百分比 0~100）
 * @param {number} size 畫布邊長 (px)
 * @param {Array<{id,percent}>} [compare] 對照數列（如全體 / 班級平均），以虛線疊加
 * @param {string} [compareLabel] 對照數列的圖例文字
 * @param {Array<{id,label,color,values:Array<{id,percent}>}>} [extraSeries] 其他數列（如主管／同儕／部屬各一條實線），圖例請自行放在圖外
 * @param {boolean} [presentation] 投影／課堂用：友善版的標示方式，畫布最大 420
 * @param {boolean} [zhLabels] 列印版也一律用中文構面名（題庫副標是英文時改用中文名稱；客戶版班級報告用）。
 * @param {boolean} [printLabels] A4 列印用：標籤字級 14px（約 10.5pt），留白依最長的中文名稱計算，viewBox 寬度＝實際顯示寬度（縮放 1:1）；
 *   呼叫端的欄寬要不小於這個寬度（見 utils/radarPrint.js 的 printRadarWidth），列印出來的字才不會被縮到看不清楚。客戶版班級報告總覽用。
 * @param {(percent:number)=>string} [format] 數值的寫法，預設是百分比（1 到 5 分的評量傳自己的格式）
 * @param {boolean} [friendly] 螢幕（手機）友善版：標籤優先用中文、較小的左右留白、較大的字。列印報告不要開，
 *   維持原本的版面。
 */
export default function RadarChart({ dimensions, format = (p) => `${p}%`, size: sizeProp = 340, compare = null, compareLabel = '全體平均', friendly: friendlyProp = false, zhLabels = false, printLabels = false, presentation = false, extraSeries = null }) {
  // presentation：投影／課堂用——沿用友善版的標示方式（百分比大字＋圖例），但畫布可以放大到 420。
  const friendly = friendlyProp || presentation;
  // 手機友善版：畫布縮小、標籤留白加寬、字放大——viewBox 縮到約 360px 寬時，標籤實際字級才會有 14px 左右。
  const size = friendly ? Math.min(sizeProp, presentation ? 420 : 280) : sizeProp;
  const gradientId = useId();
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.36;
  const labelRadius = radius + (friendly ? 22 : printLabels ? 20 : 26);
  const n = dimensions.length;
  const rings = [0.25, 0.5, 0.75, 1];
  // 標籤（如 "Succession Readiness"）以 start/end 錨點向外延伸，
  // 這段寬度不在畫布邊界內，需另外留白避免被 SVG 邊界裁切。
  // 手機友善版：圖上只標「百分比」（大字），構面名稱改放圖下方的圖例（HTML 文字，可換行、字級正常）。
  const labelFont = friendly ? (presentation ? 26 : 24) : printLabels ? PRINT_LABEL_FONT : 11;
  const padX = friendly ? (presentation ? 64 : 52) : printLabels ? printPadX(dimensions) : 130;
  // 英文構面名稱（如 Communication）又長又不直覺：友善版改用中文名稱；本來就是中文副標的維持原樣。
  const zh = friendly || zhLabels || printLabels;
  const labelOf = (d) => (zh ? dimLabel(d) : d.subtitle);
  const padY = 40;
  const viewBox = `${-padX} ${-padY} ${size + padX * 2} ${size + padY * 2}`;

  // 由 12 點鐘方向起算的各軸角度。
  const angleFor = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;

  const point = (i, ratio) => {
    const a = angleFor(i);
    return [cx + Math.cos(a) * radius * ratio, cy + Math.sin(a) * radius * ratio];
  };

  const toPath = (ratioFn) =>
    dimensions
      .map((_, i) => {
        const [x, y] = point(i, ratioFn(i));
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ') + ' Z';

  const dataPath = toPath((i) => Math.max(0, Math.min(1, dimensions[i].percent / 100)));

  const comparePct = (i) => {
    if (!compare) return null;
    const match = compare.find((c) => c.id === dimensions[i].id);
    return match ? Math.max(0, Math.min(1, match.percent / 100)) : 0;
  };
  const comparePath = compare ? toPath((i) => comparePct(i) ?? 0) : null;

  // 友善版多了一排 HTML 圖例：自己包一層直向排列，不論外層是不是橫向 flex，圖都不會被擠到圖例旁邊變小。
  const Wrap = friendly ? 'div' : Fragment;
  const wrapProps = friendly ? { className: 'flex w-full flex-col items-center' } : {};
  return (
    <Wrap {...wrapProps}>
    <svg
      viewBox={viewBox}
      width="100%"
      style={{ maxWidth: size + padX * 2, height: 'auto' }}
      role="img"
      aria-label={`${dimensions.length} 大構面能力雷達圖，各構面數值詳見下方表格`}
    >
      <defs>
        <radialGradient id={gradientId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#a9752e" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#6f5424" stopOpacity="0.32" />
        </radialGradient>
      </defs>

      {/* 背景同心多邊形 */}
      {rings.map((r) => (
        <polygon
          key={r}
          points={dimensions.map((_, i) => point(i, r).join(',')).join(' ')}
          fill="none"
          stroke="#b6c2d1"
          strokeWidth="1"
        />
      ))}

      {/* 軸線 */}
      {dimensions.map((_, i) => {
        const [x, y] = point(i, 1);
        return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="#c5cec9" strokeWidth="1" />;
      })}

      {/* 資料區塊 */}
      <path d={dataPath} fill={`url(#${gradientId})`} stroke="#8a6a2f" strokeWidth="2" />

      {/* 對照數列（虛線，疊加於資料區塊之上，並加白色描邊以維持可視度） */}
      {comparePath && (
        <path d={comparePath} fill="none" stroke="#fff" strokeWidth="4" strokeDasharray="5 4" strokeOpacity="0.9" />
      )}
      {comparePath && (
        <path d={comparePath} fill="none" stroke="#414e48" strokeWidth="2" strokeDasharray="5 4" />
      )}

      {/* 其他數列：各自一條細實線（顏色由呼叫端指定） */}
      {extraSeries?.map((ser) => (
        <path
          key={ser.id}
          d={toPath((i) => {
            const m = ser.values.find((v) => v.id === dimensions[i].id);
            return m ? Math.max(0, Math.min(1, m.percent / 100)) : 0;
          })}
          fill="none" stroke={ser.color} strokeWidth="2" strokeLinejoin="round"
        />
      ))}

      {/* 圖例 */}
      {compare && (
        <g>
          {/* 放在左上角空白處：下方、左右都有構面百分比標籤，放在圖底會疊到底部的標籤。 */}
          <line x1={-padX + 6} y1={-padY + 14} x2={-padX + 26} y2={-padY + 14} stroke="#414e48" strokeWidth="2" strokeDasharray="5 4" />
          <text x={-padX + 30} y={-padY + 18} fontSize={friendly ? 18 : 12} fill="#414e48" fontWeight="600">{compareLabel}</text>
        </g>
      )}

      {/* 資料頂點 */}
      {dimensions.map((d, i) => {
        const [x, y] = point(i, Math.max(0, Math.min(1, d.percent / 100)));
        return <circle key={i} cx={x} cy={y} r="4.5" fill={d.color} stroke="#fff" strokeWidth="1.75" />;
      })}

      {/* 構面標籤 */}
      {dimensions.map((d, i) => {
        const a = angleFor(i);
        const lx = cx + Math.cos(a) * labelRadius;
        const ly = cy + Math.sin(a) * labelRadius;
        const anchor = Math.abs(Math.cos(a)) < 0.3 ? 'middle' : Math.cos(a) > 0 ? 'start' : 'end';
        return (
          <g key={i}>
            {friendly ? (
              <text x={lx} y={ly + labelFont * 0.35} textAnchor={anchor} fontSize={labelFont} fill={d.color} fontWeight="800">
                {format(d.percent)}
              </text>
            ) : (
              <>
                <text x={lx} y={ly - 4} textAnchor={anchor} fontSize={labelFont} fontWeight="600" fill="#2d3748">
                  {labelOf(d)}
                </text>
                <text x={lx} y={ly + labelFont} textAnchor={anchor} fontSize={labelFont} fill={d.color} fontWeight="700">
                  {format(d.percent)}
                </text>
              </>
            )}
          </g>
        );
      })}
    </svg>

    {friendly && (
      <ul className={`mt-1 flex flex-wrap justify-center gap-x-4 gap-y-1 px-2 text-slate-700 ${presentation ? 'text-lg' : 'text-sm'}`} aria-hidden="true">
        {dimensions.map((d, i) => (
          <li key={d.id ?? i} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: d.color }} />
            {labelOf(d)}
          </li>
        ))}
      </ul>
    )}

    {/* 圖表本身是純視覺 SVG，螢幕閱讀器讀不到座標與色塊代表的數值——用視覺隱藏
        的表格提供同一份資料的文字版本，讓輔助科技使用者也能取得雷達圖傳達的
        構面落點資訊。 */}
    {/* 螢幕閱讀器專用的數值表：table 本身不吃 sr-only 的 1px 寬度，內容一長就把頁面撐出捲軸（手機會多出一截），所以外面包一層 sr-only 的 div。 */}
    <div className="sr-only">
    <table>
      <caption>{dimensions.length} 大構面能力雷達圖數值</caption>
      <thead>
        <tr>
          <th scope="col">構面</th>
          <th scope="col">分數</th>
          {compare && <th scope="col">{compareLabel}</th>}
        </tr>
      </thead>
      <tbody>
        {dimensions.map((d, i) => (
          <tr key={d.id ?? i}>
            <th scope="row">{zh ? `${dimLabel(d)}${englishAlias(d) ? `（${englishAlias(d)}）` : ''}` : (d.subtitle ?? d.name)}</th>
            <td>{format(d.percent)}</td>
            {compare && <td>{format(Math.round(comparePct(i) * 100))}</td>}
          </tr>
        ))}
      </tbody>
    </table>
    </div>
    </Wrap>
  );
}
