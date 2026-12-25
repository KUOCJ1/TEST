// 測試專用的假題庫：文字全部是佔位字，不是任何真實評量的題目。
//
// 為什麼需要：360° 匿名、班級報告、子能力敘事等共用功能，要用「總分型、有子能力、支援他評」的題庫才測得到，
// 而這類題庫原本是兩份已下架的（docs/RETIRE_L9D.md），題目已經移出 repo。
// 這裡沿用它們的 id 與題號結構，既有測試與後端種子不用改；只在 vitest 與 e2e 的開發伺服器註冊
//（src/test/setup.js、vite.config.js 的 sample-banks 外掛），正式建置不會包含。
// 不要把真的題目貼進來：scripts/check-retired-content.mjs 會擋。
import { REGISTRY } from '../../survey/data/assessments/index.js';
import { RETIRED_ASSESSMENTS } from '../../survey/data/assessments/retired.js';
import { GOAL_STARTERS } from '../../survey/data/goal-starters.js';
import { COACHING_GUIDE } from '../../survey/data/coaching-guide.js';
import { DEVELOPMENT_ACTIVITIES } from '../../survey/data/development-activities.js';

const DIMS = {
  communication: ['溝通力', 'Communication', '#3182ce', 'foundation', { listening: '聆聽他人', processing: '處理訊息', expressing: '有效地溝通' }],
  collaboration: ['建立關係', 'Collaboration', '#38a169', 'interpersonal', { 'build-relations': '建立人員關係', 'lead-team': '引領團隊成功' }],
  'task-management': ['任務管理', 'Task Management', '#dd6b20', 'foundation', { efficiency: '工作效率', competence: '勝任工作' }],
  execution: ['執行力', 'Execution', '#d53f8c', 'foundation', { 'take-action': '採取行動', 'create-results': '創造結果' }],
  'leadership-impact': ['領導影響力', 'Leadership Impact', '#805ad5', 'organizational', { trust: '讓人信任', direction: '提供方向', delegation: '授權委責' }],
  'developing-others': ['人才發展', 'Developing Others', '#319795', 'interpersonal', { cultivate: '培養個人才能', motivate: '激勵成功' }],
  'critical-thinking': ['思辨與決策', 'Critical Thinking', '#2c7a7b', 'organizational', { analysis: '分析判斷', decisiveness: '決策定見' }],
  'self-development': ['自我成長', 'Self-Development', '#c05621', 'foundation', { commitment: '展現承諾', improvement: '尋求改善' }],
  'succession-readiness': ['接班成熟度', 'Succession Readiness', '#744210', 'organizational', { 'mission-commitment': '使命承諾', generational: '世代協作與準備' }],
  'adaptive-innovation': ['應變與創新', 'Adaptability & Innovation', '#d53f8c', 'organizational', { adapting: '因應環境變化', innovating: '創新思考' }],
};

// 構面 → 子能力 → 題號；負數是反向題。
const NINE = [
  ['communication', { expressing: [1, 3, 5], processing: [2, 4, 8], listening: [6, 7, -9, -10] }],
  ['collaboration', { 'build-relations': [11, 12, 16, 17, 18, -19], 'lead-team': [13, 14, 15, -20] }],
  ['task-management', { efficiency: [21, 22, 23, 26, -29], competence: [24, 25, 27, 28, -30] }],
  ['execution', { 'take-action': [31, 32, 33, 34, -39, -40], 'create-results': [35, 36, 37, 38] }],
  ['leadership-impact', { direction: [41, 42, 46, -50], delegation: [43, 44, 45], trust: [47, 48, -49] }],
  ['developing-others', { cultivate: [51, 52, 53, 54, 55, 57, -59], motivate: [56, 58, -60] }],
  ['critical-thinking', { analysis: [61, 62, 63, 64, 67], decisiveness: [65, 66, 68, -69, -70] }],
  ['self-development', { improvement: [71, 73, 74, 76, 77, -80], commitment: [72, 75, 78, -79] }],
  ['succession-readiness', { 'mission-commitment': [81, 83, 85, -89], generational: [82, 84, 86, 87, 88, -90] }],
];
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const EIGHT = [
  ['communication', { listening: range(1, 4), processing: range(5, 8), expressing: range(9, 12) }],
  ['collaboration', { 'build-relations': range(34, 38), 'lead-team': range(39, 43) }],
  ['task-management', { efficiency: range(44, 47), competence: range(48, 50) }],
  ['execution', { 'take-action': range(51, 54), 'create-results': range(55, 57) }],
  ['leadership-impact', { trust: range(13, 17), direction: range(18, 21), delegation: range(22, 26) }],
  ['developing-others', { cultivate: range(58, 61), motivate: range(62, 64) }],
  ['self-development', { commitment: range(65, 67), improvement: range(68, 70) }],
  ['adaptive-innovation', { adapting: range(27, 29), innovating: range(30, 33) }],
];

// 長度刻意接近真實評語（子能力約 27 字、構面約 38 字、等級約 70 字），報告的版面與列印頁數測試才有意義。
const SUB_BANDS = { high: '範例評語：表現穩定，可以示範給別人看', mid: '範例評語：大致做得到，偶爾需要提醒', low: '範例評語：還在起步，建議先從小練習開始' };
const DIM_BANDS = { high: '範例說明：整體表現穩定，遇到不熟悉的情況也能維持水準', mid: '範例說明：多數時候做得到，事情一多就容易顧此失彼', low: '範例說明：還在建立基本做法，建議先挑一個情境反覆練習' };
const bandsFor = (bands, name) => Object.fromEntries(Object.entries(bands).map(([k, t]) => [k, `「${name}」${t}。`]));
const LEVEL_DESC = '這裡是第二句，用來模擬真實等級說明的長度，內容沒有任何意義，只是讓報告的版面接近實際的樣子，方便檢查換頁。';
const LEVEL_ADVICE = '這段文字只用來測試版面，長度接近真實的建議，請不要當成評量內容使用。';
const LAYER_NAMES = { foundation: '個人基礎', interpersonal: '人際協作', organizational: '組織領導' };

function buildBank(retired, blocks, itemVersion) {
  const DIMENSIONS = blocks.map(([id, subs], i) => {
    const [name, subtitle, color, layer, subNames] = DIMS[id];
    const questions = Object.entries(subs)
      .flatMap(([subId, nums]) => nums.map((n) => ({ n: Math.abs(n), reversed: n < 0, subId })))
      .sort((a, b) => a.n - b.n)
      .map(({ n, reversed, subId }) => ({ id: `l${n}`, text: `範例題 ${n}（${subNames[subId]}）`, reversed, subId }));
    return { id, index: i + 1, name, subtitle, color, layer, subDimensions: Object.keys(subNames).map((s) => ({ id: s, name: subNames[s] })), questions };
  });
  const ALL_QUESTIONS = DIMENSIONS.flatMap((d) => d.questions);
  const n = ALL_QUESTIONS.length;
  const subs = DIMENSIONS.flatMap((d) => d.subDimensions);
  const level = (id, from, to, badge, badgeEn, color) => ({
    id, min: from === 0 ? n : n * from + 1, max: n * to, badge, badgeEn, color, desc: `範例等級說明 ${id}。${LEVEL_DESC}`, advice: `範例等級建議 ${id}。${LEVEL_ADVICE}`,
  });
  return {
    ID: retired.ID, CATEGORY: retired.CATEGORY, NAME: retired.NAME, NAME_EN: retired.NAME_EN, ABBR: retired.ABBR, ITEM_VERSION: itemVersion,
    DESCRIPTION: '測試用的範例題庫。', SUPPORTS_360: true, LIBRARY_HIDDEN: true, RATER_PROMPT: '的領導力行為表現',
    LAYERS: Object.entries(LAYER_NAMES).map(([id, name]) => ({ id, name, desc: `範例圈層：${name}包含哪些構面？`, dimensions: DIMENSIONS.filter((d) => d.layer === id).map((d) => d.id) })),
    SCALE_MIN: 1, SCALE_MAX: 5,
    SCALE_LABELS: ['非常不同意', '不太同意', '普通', '大致同意', '非常同意'].map((label, i) => ({ value: i + 1, label })),
    DIMENSIONS, ALL_QUESTIONS, TOTAL_QUESTIONS: n, MIN_SCORE: n, MAX_SCORE: n * 5,
    LEVELS: [
      level('explorer', 0, 2.5, '領導探索期', 'Explorer', '#38a169'),
      level('developer', 2.5, 3.5, '領導發展期', 'Developer', '#3182ce'),
      level('proficient', 3.5, 4.5, '領導精熟期', 'Proficient', '#805ad5'),
      level('leader', 4.5, 5, '卓越領導者', 'Exceptional Leader', '#d69e2e'),
    ],
    dimensionRating: (avg) => [[4.2, '精熟', 'strong'], [3.4, '熟練', 'good'], [2.6, '發展中', 'mid'], [1.8, '萌芽', 'low'], [-Infinity, '待啟蒙', 'weak']]
      .filter(([min]) => avg >= min).map(([, label, tone]) => ({ label, tone }))[0],
    COMMENTARY: Object.fromEntries(subs.map((s) => [s.id, bandsFor(SUB_BANDS, s.name)])),
    DIMENSION_COMMENTARY: Object.fromEntries(DIMENSIONS.map((d) => [d.id, bandsFor(DIM_BANDS, d.name)])),
    DIMENSION_DEFINITIONS: Object.fromEntries(DIMENSIONS.map((d) => [d.id, `範例定義：「${d.name}」指的是在工作裡能穩定做到的一組行為。`])),
    SUB_DEFINITIONS: Object.fromEntries(subs.map((s) => [s.id, `範例定義：「${s.name}」指的是日常工作裡看得到的具體做法。`])),
  };
}

export const NINE_BANK = buildBank(RETIRED_ASSESSMENTS['leadership-9d'], NINE, '2026-06');
export const EIGHT_BANK = buildBank(RETIRED_ASSESSMENTS['leadership-360-70'], EIGHT, '2026-11');
export const SAMPLE_BANKS = [NINE_BANK, EIGHT_BANK];

export function registerSampleBanks() {
  for (const bank of SAMPLE_BANKS) {
    REGISTRY[bank.ID] = bank;
    for (const d of bank.DIMENSIONS) {
      GOAL_STARTERS[`${bank.ID}:${d.id}`] ??= [1, 2, 3].map((i) => `範例行動 ${i}：這兩週練習一次「${d.name}」`);
      COACHING_GUIDE[d.id] ??= { focus: `範例帶人重點：陪他練習「${d.name}」。`, questions: [1, 2, 3].map((i) => `範例提問 ${i}：最近一次用到「${d.name}」是什麼時候？`) };
      for (const s of d.subDimensions) {
        DEVELOPMENT_ACTIVITIES[s.id] ??= { work: `範例做中學：在工作中練習「${s.name}」`, people: `範例向人學：請人回饋「${s.name}」`, learn: `範例自己學：讀一篇談「${s.name}」的文章` };
      }
    }
  }
}

/** 還原成正式站的樣子（下架題庫只剩名稱）：測「題庫真的不在了」時用。 */
export function unregisterSampleBanks() {
  for (const bank of SAMPLE_BANKS) delete REGISTRY[bank.ID];
}

registerSampleBanks();
