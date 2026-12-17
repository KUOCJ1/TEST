// AI 成熟度快速評估的題目結構與計分（純函式、不依賴任何套件：前端測試也會 import 這支，檢查前後端一致）。

export const DIMENSIONS = [
  { id: 'strategy', name: '策略與領導', items: ['s1', 's2', 's3'] },
  { id: 'usecases', name: '應用場景', items: ['u1', 'u2', 'u3'] },
  { id: 'data', name: '資料基礎', items: ['d1', 'd2', 'd3'] },
  { id: 'people', name: '人才與文化', items: ['p1', 'p2', 'p3'] },
  { id: 'tools', name: '工具與系統', items: ['t1', 't2', 't3'] },
  { id: 'governance', name: '風險與治理', items: ['g1', 'g2', 'g3'] },
];
export const ITEM_IDS = DIMENSIONS.flatMap((d) => d.items);

// 依整體平均（1–5）分四級。
export const LEVELS = [
  { id: 'watch', name: '觀望期', min: 1 },
  { id: 'trial', name: '試用期', min: 2 },
  { id: 'adopt', name: '導入期', min: 3 },
  { id: 'scale', name: '擴展期', min: 4 },
];

export const SIZE_OPTIONS = ['10人以下', '10–50人', '51–199人', '200人以上'];

const round1 = (n) => Math.round(n * 10) / 10;

/** 依作答算結果；作答不完整回 null。 */
export function scoreAiMaturity(answers) {
  if (!answers || typeof answers !== 'object') return null;
  for (const id of ITEM_IDS) {
    const v = answers[id];
    if (!Number.isInteger(v) || v < 1 || v > 5) return null;
  }
  const dimensions = DIMENSIONS.map((d) => ({
    id: d.id, name: d.name, average: round1(d.items.reduce((s, id) => s + answers[id], 0) / d.items.length),
  }));
  const average = round1(ITEM_IDS.reduce((s, id) => s + answers[id], 0) / ITEM_IDS.length);
  const level = [...LEVELS].reverse().find((l) => average >= l.min) ?? LEVELS[0];
  const score = Math.round(((average - 1) / 4) * 100);
  const weakest = [...dimensions].sort((a, b) => a.average - b.average || DIMENSIONS.findIndex((x) => x.id === a.id) - DIMENSIONS.findIndex((x) => x.id === b.id)).slice(0, 2).map((d) => d.id);
  return { average, score, level: { id: level.id, name: level.name }, dimensions, weakest };
}

