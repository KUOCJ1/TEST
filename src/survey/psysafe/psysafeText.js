// 團隊心理安全感盤點畫面共用的文字（docs/PSYSAFE_SURVEY.md）。判讀由伺服器決定，這裡只有名稱、顏色與建議文字（榕耀原創）。
export const RATING = {
  low: { name: '待建立', bg: '#8a5200', fg: '#ffffff' },
  mid: { name: '部分建立', bg: '#f5e2b0', fg: '#4a3a12' },
  high: { name: '穩固', bg: '#276b42', fg: '#ffffff' },
};
export const ratingText = (c) => `低於 ${c.midFrom.toFixed(1)} 是待建立，${c.highFrom.toFixed(1)} 以上是穩固，中間是部分建立${c.provisional ? '（暫定，累積足夠場次後再校準）' : ''}。`;
export const gapText = (gap) => (gap === 0 ? '和團隊一致' : `${gap > 0 ? '比團隊高' : '比團隊低'} ${Math.abs(gap).toFixed(1)}`);

/** 每個構面三個主管行為。 */
export const LEADER_ACTIONS = {
  P1: ['每次例會留五分鐘，固定問「這週有什麼該早點讓我知道的」，由您先講一件自己的。', '會議先請資淺的同仁說，您最後才表態。', '有人提出問題後，當週回覆處理到哪裡；做不到的，也說明原因。'],
  P2: ['同仁說出失誤時，先問「現在需要什麼協助」，原因留到事情穩住之後再談。', '指定每週可以求助的時段或窗口，讓卡住的人知道找誰。', '檢討案例時拿掉人名，只談流程哪裡可以攔下來。'],
  P3: ['做決定前，請一個人專門說「這個方案可能在哪裡出問題」，每次輪流。', '沒有採納的意見，當面說明考量，並謝謝對方提出來。', '會議結束前問一句：「有沒有人只是沒說，但其實不同意？」'],
  P4: ['有人被打斷時，由您把話接回去：「剛剛他還沒講完。」', '新加入或跨部門的人，在第一次會議就請他說說看法。', '交代清楚要的結果與期限，做法讓同仁自己決定。'],
  P5: ['每個月選一件小事試新做法，先講好試多久、花多少，沒成功也算完成。', '試完用三個問題整理：原本預期什麼、實際發生什麼、下次怎麼調整。', '給提出改善點子的人一段明確的時間，讓他先試再報告。'],
  P6: ['聽到壞消息的第一句話固定說「謝謝你告訴我」，再問細節。', '判斷錯誤時公開說明：當時怎麼想、哪裡看錯、接下來怎麼改。', '聽到不同意見時先重述一次對方的意思，確認聽懂了再回應。'],
};

/** 要給建議的弱項：待建立的全部；一個都沒有時，給分數最低的兩個「部分建立」。 */
export function weakAxes(axes, result) {
  const sorted = axes.filter((a) => result.axes[a.id].rating !== 'high').sort((a, b) => result.axes[a.id].avg - result.axes[b.id].avg);
  const low = sorted.filter((a) => result.axes[a.id].rating === 'low');
  return low.length ? low : sorted.slice(0, 2);
}
/** 看法落差最大的兩個構面（沒有落差的不列）。 */
export const topGaps = (axes, result) => axes.filter((a) => result.axes[a.id].gap).sort((a, b) => Math.abs(result.axes[b.id].gap) - Math.abs(result.axes[a.id].gap)).slice(0, 2);

/** 一段教練提問，依序是目標、現況、選項、行動。 */
export const growText = (name) => `三個月後，您希望團隊在「${name}」上出現什麼看得見的改變？現在最常發生的情況是什麼，您自己在其中做了什麼、沒做什麼？如果不增加人力和預算，有哪三種做法可以試，其中哪一種最容易開始？這週您會先做哪一件事、對誰做，又打算怎麼知道它有用？`;
