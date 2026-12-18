// 企業 AI 成熟度評測：作答流程的純函式（頁面切分、進度、必填檢查）。計分在伺服器，這裡不算分。

export const emptyState = () => ({
  version: null, g1: null, p1: null, p2: null, answers: {},
  n: { n1: [], n2: [], n3: [], n4a: null, n4b: null, n5: '', n6: false },
  sx: null,
});

export function stateFromDraft(d) {
  return {
    version: d.version, g1: d.g1 ?? null, p1: d.p1 ?? null, p2: d.p2 ?? null, answers: { ...(d.answers ?? {}) },
    n: { n1: [], n2: [], n3: [], n4a: null, n4b: null, n5: '', n6: false, ...(d.n ?? {}) },
    sx: d.sx ?? null,
  };
}

/** 每個構面一頁（完整版 6 頁、起步版 4 頁），最後一頁是需求與期待。 */
export function orderedPages(cfg, version) {
  const dims = cfg.dimensions[version];
  const pages = dims.map((d, i) => ({
    kind: 'items', id: d.id, name: d.name, last: i === dims.length - 1,
    items: cfg.items[version].filter((it) => it.dimension === d.id),
  }));
  return [...pages, { kind: 'needs', id: 'needs' }];
}

export const itemsAnswered = (cfg, st) => cfg.items[st.version].filter((it) => st.answers[it.id] != null).length;

/** 第一個還有沒答題目的頁；題目都答完就回需求頁。 */
export function nextUnansweredPage(cfg, st) {
  const pages = orderedPages(cfg, st.version);
  const i = pages.findIndex((p) => p.kind === 'items' && p.items.some((it) => st.answers[it.id] == null));
  return i < 0 ? pages.length - 1 : i;
}

/** 需求頁還沒填的必填項（N5、N6 為選填）。 */
export function needsMissing(st) {
  const m = [];
  if (!st.n.n1.length) m.push('N1');
  if (!st.n.n2.length) m.push('N2');
  if (!st.n.n3.length) m.push('N3');
  if (!st.n.n4a) m.push('N4a');
  if (!st.n.n4b) m.push('N4b');
  return m;
}
