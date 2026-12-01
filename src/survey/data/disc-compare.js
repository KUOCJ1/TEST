// DISC 同事風格對照的合作建議（文字可依顧問意見調整；不影響計分）。
// DISC 的兩個軸：節奏（D、I 較快；S、C 較穩）與焦點（D、C 偏事；I、S 偏人）。

export const STYLE_AXES = {
  dominance: { pace: 'fast', focus: 'task' },
  influence: { pace: 'fast', focus: 'people' },
  steadiness: { pace: 'steady', focus: 'people' },
  conscientiousness: { pace: 'steady', focus: 'task' },
};

export const STYLE_SHORT = {
  dominance: 'D 支配型', influence: 'I 影響型', steadiness: 'S 穩健型', conscientiousness: 'C 謹慎型',
};

// 依「對方」的主要風格：怎麼和他合作、容易卡住的地方、一句可以直接用的開場。
export const WORK_WITH = {
  dominance: {
    how: '先講結論和選項，讓他做決定；把時間花在重點，細節備著需要時再補。',
    friction: '冗長的鋪陳、拖延決定、只說問題不給方案，會讓他失去耐心。',
    opener: '「我整理了兩個做法和各自的代價，想請你決定走哪一個。」',
  },
  influence: {
    how: '先聊兩句、給他表達的空間；肯定他的想法，再一起把想法變成具體步驟。',
    friction: '只談數字和規則、或冷冷地挑毛病，會讓他覺得不被重視。',
    opener: '「這個點子很有意思，你覺得怎麼做能讓大家更有感？我們一起排出下一步。」',
  },
  steadiness: {
    how: '有變動提早說、給他時間消化；說明對團隊和人的影響，並確認他需要什麼支援。',
    friction: '臨時改變、當場催他表態、只看結果不顧過程，會讓他不安而沉默。',
    opener: '「下週可能會調整做法，想先聽聽你的想法和擔心，我們再一起決定。」',
  },
  conscientiousness: {
    how: '給資料、標準和來龍去脈，預留思考時間；重要的事用文字確認。',
    friction: '模糊的要求、憑感覺下結論、事後才改規則，會讓他質疑整件事的品質。',
    opener: '「附上目前的數據和判斷依據，你看完覺得哪裡還需要再確認？」',
  },
};

/** 兩個人的組合提醒：節奏與焦點的異同。 */
export function pairNotes(mine, theirs) {
  const a = STYLE_AXES[mine];
  const b = STYLE_AXES[theirs];
  if (!a || !b) return [];
  if (mine === theirs) {
    return ['你們的主要風格相同：溝通起來順，但也容易一起忽略同一個盲點，重要的決定可以請不同風格的人一起看。'];
  }
  const notes = [];
  if (a.pace !== b.pace) {
    notes.push(a.pace === 'fast'
      ? '你的節奏比對方快：重要的事提早說、留時間給他想，比當場要答案有效。'
      : '對方的節奏比你快：先給結論或你的初步看法，細節可以之後補上。');
  }
  if (a.focus !== b.focus) {
    notes.push(a.focus === 'task'
      ? '你比較看事、對方比較看人：談工作前先關心一下人，談完記得說明對大家的影響。'
      : '你比較看人、對方比較看事：先講清楚目標、期限和標準，關係的部分他會從做事中感受到。');
  }
  return notes;
}
