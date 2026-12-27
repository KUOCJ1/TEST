import { COMPANY_MATURITY_SEED as SEED } from './companyMaturitySeed.js';

// 企業 AI 成熟度評測（company_ai_maturity）的純邏輯：計分、承受度、一致性檢查、追問規則、報告與預備單。
// 沒有任何 I/O，前後端測試都可以直接 import。題庫文字在 companyMaturitySeed.js（由 Excel 產生）；
// 等級切點、燈號門檻、預算換算、一致性門檻、追問規則等「可調設定」存在資料庫（見 routes/companyMaturity.js），
// 這裡的函式一律從傳入的 settings 讀數字，程式內不寫死任何門檻。

export const ASSESSMENT_TYPE = 'company_ai_maturity';
export const VERSIONS = ['full', 'starter'];
export const SCALE_MAX = 5;
const SCALE_MIN = 1;

export const defaultSettings = () => ({ enabled: true, ...JSON.parse(JSON.stringify(SEED.settings)) });

export const itemsOf = (version) => SEED.items[version] ?? [];
export const dimensionsOf = (version) => SEED.dimensions[version] ?? [];

/** 反向題換算：6 − 作答分數。 */
export const convert = (item, raw) => (item.reverse ? SCALE_MAX + SCALE_MIN - raw : raw);

const round2 = (x) => Math.round(x * 100) / 100;
const round1 = (x) => Math.round(x * 10) / 10;
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** G1 的選項決定入口版本。 */
export function versionForG1(g1) {
  const opt = SEED.g1.options.find((o) => o.label === g1);
  return opt ? opt.goes : null;
}

export function levelOf(total, levels) {
  let found = levels[0];
  for (const l of levels) if (total >= l.min) found = l;
  return found;
}

export function bandOf(avg, bands) {
  let found = bands[0];
  for (const b of bands) if (round2(avg) >= b.min) found = b;
  return found.label;
}

// ───────────────────────── 設定驗證（管理後台儲存前） ─────────────────────────

const CONDITION_SPECS = {
  flag: [],
  dimAvgBelow: ['dim'],
  n1Any: [],
  n1IncludesAny: ['values'],
  n2Includes: ['value'],
  n3Includes: ['value'],
  n4aIs: ['value'],
  n4bIs: ['value'],
  itemAtMost: ['id', 'value'],
  lightIs: ['tolerance', 'light'],
  starter: [],
  n5Filled: [],
};
const TOLERANCES = ['resource', 'organization', 'risk'];
const LIGHTS = ['red', 'yellow', 'green'];
const allItemIds = () => new Set([...itemsOf('full'), ...itemsOf('starter')].map((i) => i.id));
const allDimIds = () => new Set([...dimensionsOf('full'), ...dimensionsOf('starter')].map((d) => d.id));

function checkLevels(errors, name, levels, lo, hi, count) {
  if (!Array.isArray(levels) || levels.length !== count) { errors.push(`${name}：需要 ${count} 個等級`); return; }
  levels.forEach((l, i) => {
    if (!l || typeof l.label !== 'string' || !l.label.trim()) errors.push(`${name} 第 ${i + 1} 級：名稱不可空白`);
    if (!l || typeof l.desc !== 'string' || !l.desc.trim()) errors.push(`${name} 第 ${i + 1} 級：說明不可空白`);
    if (!Number.isInteger(l?.min) || !Number.isInteger(l?.max)) errors.push(`${name} 第 ${i + 1} 級：分數下限、上限必須是整數`);
  });
  if (errors.length) return;
  if (levels[0].min !== lo) errors.push(`${name}：第一級的下限必須是 ${lo}`);
  if (levels[levels.length - 1].max !== hi) errors.push(`${name}：最後一級的上限必須是 ${hi}`);
  for (let i = 0; i < levels.length; i += 1) {
    if (levels[i].max < levels[i].min) errors.push(`${name} 第 ${i + 1} 級：上限不可小於下限`);
    if (i > 0 && levels[i].min !== levels[i - 1].max + 1) errors.push(`${name}：第 ${i} 級與第 ${i + 1} 級之間不可有空隙或重疊（下一級的下限必須等於上一級上限加 1）`);
  }
}

function checkCondition(errors, where, c) {
  if (!c || typeof c !== 'object' || !(c.type in CONDITION_SPECS)) { errors.push(`${where}：不認得的條件類型`); return; }
  for (const key of CONDITION_SPECS[c.type]) {
    if (c[key] == null || c[key] === '') errors.push(`${where}：條件「${c.type}」缺少 ${key}`);
  }
  if (c.type === 'dimAvgBelow' && c.dim && !allDimIds().has(c.dim)) errors.push(`${where}：找不到構面 ${c.dim}`);
  if (c.type === 'itemAtMost') {
    if (c.id && !allItemIds().has(c.id)) errors.push(`${where}：找不到題目 ${c.id}`);
    if (!Number.isFinite(c.value) || c.value < 1 || c.value > 5) errors.push(`${where}：題目分數門檻必須在 1–5 之間`);
  }
  if (c.type === 'lightIs') {
    if (c.tolerance && !TOLERANCES.includes(c.tolerance)) errors.push(`${where}：承受度只能是 resource、organization 或 risk`);
    if (c.light && !LIGHTS.includes(c.light)) errors.push(`${where}：燈號只能是 red、yellow 或 green`);
  }
  if (c.type === 'n1IncludesAny' && (!Array.isArray(c.values) || !c.values.length)) errors.push(`${where}：n1IncludesAny 的 values 必須是非空陣列`);
}

/**
 * 驗證並整理管理者送來的設定。通過才可儲存。
 * @returns {{ok: true, settings: object} | {ok: false, errors: string[]}}
 */
export function validateSettings(input) {
  const errors = [];
  if (!input || typeof input !== 'object') return { ok: false, errors: ['設定必須是物件'] };
  const fullN = itemsOf('full').length;
  const starterN = itemsOf('starter').length;
  checkLevels(errors, '完整版等級', input.full?.levels, fullN * SCALE_MIN, fullN * SCALE_MAX, 4);
  checkLevels(errors, '起步版等級', input.starter?.levels, starterN * SCALE_MIN, starterN * SCALE_MAX, 3);
  if (typeof input.starter?.stage !== 'string' || !input.starter.stage.trim()) errors.push('起步版對應的階段名稱不可空白');
  const bands = input.dimensionBands;
  if (!Array.isArray(bands) || bands.length < 2) errors.push('構面判讀區間至少要有 2 段');
  else {
    bands.forEach((b, i) => {
      if (typeof b?.label !== 'string' || !b.label.trim()) errors.push(`構面判讀第 ${i + 1} 段：名稱不可空白`);
      if (!Number.isFinite(b?.min) || b.min < 1 || b.min > 5) errors.push(`構面判讀第 ${i + 1} 段：下限必須在 1–5 之間`);
      if (i > 0 && !(b.min > bands[i - 1].min)) errors.push('構面判讀區間的下限必須由小到大');
    });
    if (bands[0]?.min !== 1) errors.push('構面判讀第一段的下限必須是 1');
  }
  const L = input.lights;
  if (!Number.isFinite(L?.redBelow) || !Number.isFinite(L?.greenFrom) || L.redBelow < 1 || L.greenFrom > 5 || L.redBelow > L.greenFrom) errors.push('燈號門檻：紅燈上限不可大於綠燈下限，且都要在 1–5 之間');
  const optsB = SEED.needs.N4b.options.filter((o) => o !== '不想回答');
  const bs = input.budgetScores ?? {};
  for (const o of optsB) if (!Number.isInteger(bs[o]) || bs[o] < 1 || bs[o] > 5) errors.push(`預算換算：「${o}」必須是 1–5 的整數`);
  for (const k of Object.keys(bs)) if (!optsB.includes(k)) errors.push(`預算換算：多了不認得的選項「${k}」（「不想回答」不換算）`);
  if (!Number.isFinite(input.consistencyGap) || input.consistencyGap < 1 || input.consistencyGap > 4) errors.push('一致性差距門檻必須在 1–4 之間');
  if (!Number.isFinite(input.weakDimensionBelow) || input.weakDimensionBelow < 1 || input.weakDimensionBelow > 5) errors.push('「構面偏低」門檻必須在 1–5 之間');
  if (!Number.isInteger(input.followUpLimit) || input.followUpLimit < 1 || input.followUpLimit > 12) errors.push('追問條數必須是 1–12 的整數');
  if (typeof input.enabled !== 'boolean') errors.push('enabled 必須是 true 或 false');
  const rules = input.rules;
  if (!Array.isArray(rules) || !rules.length) errors.push('追問規則不可為空');
  else {
    const seen = new Set();
    rules.forEach((r, i) => {
      const where = `追問規則第 ${i + 1} 條`;
      if (typeof r?.id !== 'string' || !r.id.trim()) errors.push(`${where}：缺少 id`);
      if (!Number.isInteger(r?.priority) || r.priority < 1) errors.push(`${where}：優先序必須是正整數`);
      else if (seen.has(r.priority)) errors.push(`${where}：優先序 ${r.priority} 重複`);
      else seen.add(r.priority);
      if (typeof r?.ask !== 'string' || !r.ask.trim() || r.ask.length > 300) errors.push(`${where}：追問文字不可空白、不可超過 300 字`);
      const all = r?.all ?? []; const any = r?.any ?? [];
      if (!Array.isArray(all) || !Array.isArray(any)) errors.push(`${where}：all／any 必須是陣列`);
      else {
        if (!all.length && !any.length) errors.push(`${where}：至少要有一個條件`);
        all.forEach((c) => checkCondition(errors, where, c));
        any.forEach((c) => checkCondition(errors, where, c));
      }
    });
  }
  if (errors.length) return { ok: false, errors };
  const clean = JSON.parse(JSON.stringify(input));
  clean.rules = rules.map((r) => ({ id: r.id, priority: r.priority, ask: r.ask.trim(), condition: r.condition ?? '', tone: r.tone ?? '', ...(r.all?.length ? { all: r.all } : {}), ...(r.any?.length ? { any: r.any } : {}) }));
  return { ok: true, settings: clean };
}

// ───────────────────────── 作答整理與完整性 ─────────────────────────

const clampText = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max) : '');

/**
 * 把前端送來的草稿整理成可存的形狀；有不合法的值就回錯誤（不默默吞掉）。
 * @returns {{ok:true, draft:object}|{ok:false, error:string}}
 */
export function sanitizeDraft(input) {
  const version = input?.version;
  if (!VERSIONS.includes(version)) return { ok: false, error: '版本不正確' };
  const pick = (value, options) => (value == null || value === '' ? null : options.includes(value) ? value : undefined);
  const g1 = pick(input.g1, SEED.g1.options.map((o) => o.label));
  const p1 = pick(input.p1, SEED.p1.options);
  const p2 = pick(input.p2, SEED.p2.options);
  if (g1 === undefined || p1 === undefined || p2 === undefined) return { ok: false, error: '分流或基本資料的選項不正確' };
  const ids = new Set(itemsOf(version).map((i) => i.id));
  const answers = {};
  for (const [k, v] of Object.entries(input.answers ?? {})) {
    if (!ids.has(k)) return { ok: false, error: `題號 ${k} 不屬於這個版本` };
    if (!Number.isInteger(v) || v < SCALE_MIN || v > SCALE_MAX) return { ok: false, error: `題號 ${k} 的分數必須是 1–5` };
    answers[k] = v;
  }
  const n = input.n ?? {};
  const multi = (key, qid) => {
    const q = SEED.needs[qid];
    const arr = Array.isArray(n[key]) ? n[key] : [];
    if (new Set(arr).size !== arr.length) return { error: `${qid} 有重複的選項` };
    if (arr.some((x) => !q.options.includes(x))) return { error: `${qid} 的選項不正確` };
    if (arr.length > q.max) return { error: `${qid} 最多選 ${q.max} 項` };
    return { value: arr };
  };
  const out = {};
  for (const [key, qid] of [['n1', 'N1'], ['n2', 'N2'], ['n3', 'N3']]) {
    const r = multi(key, qid);
    if (r.error) return { ok: false, error: r.error };
    out[key] = r.value;
  }
  const n4a = pick(n.n4a, SEED.needs.N4a.options);
  const n4b = pick(n.n4b, SEED.needs.N4b.options);
  if (n4a === undefined || n4b === undefined) return { ok: false, error: 'N4 的選項不正確' };
  out.n4a = n4a; out.n4b = n4b;
  out.n5 = clampText(n.n5, SEED.needs.N5.maxLength);
  out.n6 = n.n6 === true;
  const sx = version === 'starter' ? pick(input.sx, SEED.sx.options) : null;
  if (sx === undefined) return { ok: false, error: 'SX 的選項不正確' };
  return { ok: true, draft: { version, g1, p1, p2, answers, n: out, sx } };
}

/** 送出前檢查是否都填了；回傳還缺的欄位說明（空陣列＝可以送出）。 */
export function missingFields(draft) {
  const miss = [];
  if (!draft.g1) miss.push('入口分流（G1）');
  if (!draft.p1) miss.push('員工人數');
  if (!draft.p2) miss.push('產業');
  const unanswered = itemsOf(draft.version).filter((i) => draft.answers[i.id] == null).map((i) => i.id);
  if (unanswered.length) miss.push(`題目 ${unanswered.join('、')}`);
  if (!draft.n.n1.length) miss.push('N1');
  if (!draft.n.n2.length) miss.push('N2');
  if (!draft.n.n3.length) miss.push('N3');
  if (!draft.n.n4a) miss.push('N4a');
  if (!draft.n.n4b) miss.push('N4b');
  if (draft.version === 'starter' && !draft.sx) miss.push('SX');
  return miss;
}

// ───────────────────────── 計分 ─────────────────────────

/** 逐題換算後的分數表。 */
export function convertedAnswers(draft) {
  const out = {};
  for (const it of itemsOf(draft.version)) if (draft.answers[it.id] != null) out[it.id] = convert(it, draft.answers[it.id]);
  return out;
}

export function scoreResponse(draft, settings) {
  const items = itemsOf(draft.version);
  const conv = convertedAnswers(draft);
  const dims = dimensionsOf(draft.version).map((d) => {
    const vals = items.filter((i) => i.dimension === d.id && conv[i.id] != null).map((i) => conv[i.id]);
    const sum = vals.reduce((a, b) => a + b, 0);
    const avg = mean(vals);
    return { id: d.id, name: d.name, desc: d.desc ?? null, sum, count: vals.length, avg: avg == null ? null : round2(avg), band: avg == null ? null : bandOf(avg, settings.dimensionBands) };
  });
  const total = Object.values(conv).reduce((a, b) => a + b, 0);
  const levels = settings[draft.version].levels;
  const level = levelOf(total, levels);
  return {
    version: draft.version,
    total,
    min: items.length * SCALE_MIN,
    max: items.length * SCALE_MAX,
    level: { id: level.id, label: level.label, desc: level.desc, index: levels.indexOf(level) },
    // 起步版對應四階段標籤時歸入「AI 觀望期」並加註細分。
    stage: draft.version === 'starter' ? { label: settings.starter.stage, sub: level.label } : { label: level.label, sub: null },
    dims,
  };
}

/** 最需要先補的構面（平均由低到高，同分依構面順序）。 */
export function weakestDimensions(dims, count = 2) {
  return dims.map((d, i) => ({ d, i })).filter(({ d }) => d.avg != null).sort((a, b) => a.d.avg - b.d.avg || a.i - b.i).slice(0, count).map(({ d }) => d);
}

// ───────────────────────── 承受度（僅管理者） ─────────────────────────

export const lightOf = (avg, lights) => (avg == null ? null : round2(avg) < lights.redBelow ? 'red' : round2(avg) < lights.greenFrom ? 'yellow' : 'green');

export function budgetScore(n4b, settings) {
  return n4b && n4b in settings.budgetScores ? settings.budgetScores[n4b] : null;
}

export function toleranceOf(draft, settings) {
  const conv = convertedAnswers(draft);
  const items = itemsOf(draft.version);
  const out = {};
  for (const key of TOLERANCES) {
    const parts = items.filter((i) => i.tolerance === key && conv[i.id] != null).map((i) => ({ id: i.id, value: conv[i.id] }));
    if (key === 'resource') {
      const b = budgetScore(draft.n.n4b, settings);
      // 不想回答不納入平均
      if (b != null) parts.push({ id: 'N4b', value: b });
    }
    const avg = mean(parts.map((p) => p.value));
    out[key] = { avg: avg == null ? null : round2(avg), light: lightOf(avg, settings.lights), sources: parts.map((p) => p.id) };
  }
  return out;
}

// ───────────────────────── 一致性檢查（僅管理者） ─────────────────────────

export function consistencyFlags(draft, settings) {
  if (draft.version !== 'full') return [];
  const items = itemsOf('full');
  const conv = convertedAnswers(draft);
  const pairs = new Map();
  for (const it of items) if (it.pair) pairs.set(it.pair, [...(pairs.get(it.pair) ?? []), it]);
  const flags = [];
  for (const [pair, [x, y]] of pairs) {
    if (!x || !y || conv[x.id] == null || conv[y.id] == null) continue;
    const gap = Math.abs(conv[x.id] - conv[y.id]);
    if (gap >= settings.consistencyGap) {
      const mk = (it) => ({ id: it.id, text: it.text, raw: draft.answers[it.id], converted: conv[it.id], reverse: it.reverse });
      flags.push({ pair, a: mk(x), b: mk(y), gap, message: '這兩題的答案互相矛盾，建議與顧問核對' });
    }
  }
  return flags;
}

// ───────────────────────── 面談追問（規則式，不呼叫任何 AI） ─────────────────────────

function holds(c, ctx) {
  const n = ctx.draft.n;
  switch (c.type) {
    case 'flag': return ctx.flags.length > 0;
    case 'dimAvgBelow': { const d = ctx.score.dims.find((x) => x.id === c.dim); return Boolean(d) && d.avg != null && d.avg < ctx.settings.weakDimensionBelow; }
    case 'n1Any': return n.n1.length > 0;
    case 'n1IncludesAny': return n.n1.some((x) => c.values.includes(x));
    case 'n2Includes': return n.n2.includes(c.value);
    case 'n3Includes': return n.n3.includes(c.value);
    case 'n4aIs': return n.n4a === c.value;
    case 'n4bIs': return n.n4b === c.value;
    case 'itemAtMost': { const v = ctx.conv[c.id]; return v != null && v <= c.value; }
    case 'lightIs': return ctx.tolerance[c.tolerance]?.light === c.light;
    case 'starter': return ctx.draft.version === 'starter';
    case 'n5Filled': return Boolean(n.n5);
    default: return false;
  }
}

/** 依優先序取前幾條（預設 6 條）。 */
export function followUps(draft, settings, derived = null) {
  const score = derived?.score ?? scoreResponse(draft, settings);
  const ctx = {
    draft, settings, score,
    flags: derived?.flags ?? consistencyFlags(draft, settings),
    tolerance: derived?.tolerance ?? toleranceOf(draft, settings),
    conv: convertedAnswers(draft),
  };
  return [...settings.rules]
    .sort((a, b) => a.priority - b.priority)
    .filter((r) => (r.all ?? []).every((c) => holds(c, ctx)) && (!r.any?.length || r.any.some((c) => holds(c, ctx))))
    .slice(0, settings.followUpLimit)
    .map((r) => {
      let context = null;
      // 追問文字寫「N1 第一順位流程」：把受測者實際勾的第一項帶進預備單
      if (/N1 第一順位/.test(r.ask) && draft.n.n1[0]) context = `N1 第一順位：${draft.n.n1[0]}`;
      // 一致性旗標：列出觸發的配對
      if ((r.all ?? []).some((c) => c.type === 'flag')) context = `觸發：${ctx.flags.map((f) => f.pair).join('、')}`;
      return { id: r.id, priority: r.priority, ask: r.ask, context };
    });
}

// ───────────────────────── 受測者報告（不含旗標、燈號、預備單內容） ─────────────────────────

export function respondentReport(response, settings, { bookingUrl = null } = {}) {
  const draft = { version: response.version, answers: response.answers, n: response.n, sx: response.sx };
  const score = scoreResponse(draft, settings);
  const weakest = weakestDimensions(score.dims, 2);
  const firstChoice = response.n.n1[0];
  const secondGoal = response.n.n2[0];
  // 「第一步」：依受測者自己勾的 N1／N2 組成，不另外寫死每個選項的文字
  const firstStep = firstChoice
    ? `先從「${firstChoice}」挑一件每週都會發生的工作，寫下現在誰做、花多久、哪一步最卡${secondGoal ? `，並以「${secondGoal}」作為這一步要看的改變` : ''}。`
    : null;
  return {
    id: response.id,
    version: response.version,
    submittedAt: response.submittedAt,
    total: score.total,
    min: score.min,
    max: score.max,
    level: { label: score.level.label, desc: score.level.desc },
    stage: score.stage,
    dims: score.dims.map((d) => ({ id: d.id, name: d.name, avg: round1(d.avg), percent: Math.round(((d.avg - 1) / 4) * 100), band: d.band })),
    weakest: weakest.map((d) => ({ id: d.id, name: d.name, band: d.band })),
    firstStep,
    // 低分安慰語：只在最低一級顯示
    lowScoreNote: score.level.index === 0 ? SEED.copy.lowScoreNote : null,
    governanceReminder: response.version === 'starter' && (response.sx === '有' || response.sx === '不確定')
      ? '您提到公司可能已有員工私下使用 AI。這種沒讓公司知道的使用（影子 AI），是資料外流最常見的來源，建議先訂一條簡單的規則：哪些資料不能輸入 AI 工具。'
      : null,
    footer: SEED.copy.footer,
    // 預約按鈕只給同意聯繫的人；沒勾選仍可看報告
    booking: response.n.n6 && bookingUrl ? { url: bookingUrl } : null,
    consentContact: response.n.n6 === true,
  };
}

// ───────────────────────── 管理者「面談預備單」 ─────────────────────────

export function prepSheet(response, user, settings) {
  const draft = { version: response.version, answers: response.answers, n: response.n, sx: response.sx };
  const score = scoreResponse(draft, settings);
  const flags = consistencyFlags(draft, settings);
  const tolerance = toleranceOf(draft, settings);
  const ranked = score.dims.filter((d) => d.avg != null).sort((a, b) => b.avg - a.avg);
  const snap = response.profileSnapshot ?? {};
  return {
    id: response.id,
    version: response.version,
    submittedAt: response.submittedAt,
    respondent: {
      name: user?.name ?? snap.name ?? '（帳號已刪除）',
      email: user?.email ?? null,
      company: snap.company ?? user?.profile?.company ?? '',
      title: snap.title ?? user?.profile?.title ?? '',
      headcount: response.p1,
      industry: response.p2,
    },
    g1: response.g1,
    total: score.total, min: score.min, max: score.max,
    level: score.level, stage: score.stage,
    dims: score.dims,
    best: ranked[0] ?? null,
    worst: ranked[ranked.length - 1] ?? null,
    flags,
    needs: {
      n1: response.n.n1, n2: response.n.n2, n3: response.n.n3,
      n4a: response.n.n4a, n4b: response.n.n4b, n5: response.n.n5,
    },
    sx: response.sx ?? null,
    consentContact: response.n.n6 === true,
    tolerance: Object.fromEntries(TOLERANCES.map((k) => [k, { ...tolerance[k], label: SEED.toleranceLabels[k], look: SEED.toleranceNotes[k] }])),
    // N3 擔憂標籤並列在風險承受度旁，不換算分數
    riskWorries: response.n.n3,
    followUps: followUps(draft, settings, { score, flags, tolerance }),
  };
}

/** 管理者清單的一列（不含逐題答案）。 */
export function listRow(response, user, settings) {
  const draft = { version: response.version, answers: response.answers, n: response.n, sx: response.sx };
  const score = scoreResponse(draft, settings);
  return {
    id: response.id,
    submittedAt: response.submittedAt,
    version: response.version,
    name: user?.name ?? '（帳號已刪除）',
    email: user?.email ?? null,
    company: response.profileSnapshot?.company ?? user?.profile?.company ?? '',
    title: response.profileSnapshot?.title ?? user?.profile?.title ?? '',
    headcount: response.p1,
    industry: response.p2,
    total: score.total, max: score.max,
    stage: score.stage,
    flagCount: consistencyFlags(draft, settings).length,
    consentContact: response.n.n6 === true,
    isTest: response.isTest === true,
    projectId: response.projectId ?? null,
  };
}

/** 給前端的題庫設定：只有作答需要的欄位，不含反向、承受度、配對等計分資訊。 */
export function publicConfig(settings) {
  const strip = (it) => ({ id: it.id, dimension: it.dimension, text: it.text, hint: it.hint ?? null, hintTerm: it.hintTerm ?? null });
  return {
    type: ASSESSMENT_TYPE,
    enabled: settings.enabled,
    scale: [1, 2, 3, 4, 5].map((v) => ({ value: v, label: ['非常不同意', '不同意', '普通', '同意', '非常同意'][v - 1] })),
    items: { full: SEED.items.full.map(strip), starter: SEED.items.starter.map(strip) },
    dimensions: { full: SEED.dimensions.full.map(({ id, name }) => ({ id, name })), starter: SEED.dimensions.starter },
    g1: SEED.g1, p1: SEED.p1, p2: SEED.p2,
    needs: SEED.needs,
    sx: { id: SEED.sx.id, text: SEED.sx.text, options: SEED.sx.options, hint: SEED.copy.terms['影子 AI'] },
    copy: SEED.copy,
    guide: SEED.learnerGuide,
    levels: { full: settings.full.levels.map((l) => ({ label: l.label })), starter: settings.starter.levels.map((l) => ({ label: l.label })) },
  };
}

export const adminGuide = () => SEED.adminGuide;
export const SEED_COPY = SEED.copy;
export const SEED_NEEDS = SEED.needs;
