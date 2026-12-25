// 團隊心理安全感盤點題庫（榕耀原創草稿）。題目正本：docs/work-orders/新評量題庫_v0.1.xlsx。不使用、也不改寫任何既有量表。
// 改任何一題都要升 BANK_VERSION，升版後管理員要重新核可才能發送（docs/PSYSAFE_SURVEY.md）。
export const BANK_VERSION = '2026-12-25.draft1';
export const AXES = [
  { id: 'P1', name: '說出來', description: '發現問題或擔憂時，敢不敢、會不會及早在團隊裡講' },
  { id: 'P2', name: '犯錯與求助', description: '承認錯誤、說自己不會、開口求助之後，得到什麼對待' },
  { id: 'P3', name: '不同意見', description: '在決定之前說出疑慮，以及意見被否決之後的處境' },
  { id: 'P4', name: '尊重與包容', description: '不同年資、職位、背景的人，意見是否被認真聽完' },
  { id: 'P5', name: '嘗試與學習', description: '敢不敢試新做法，失敗之後是學習還是追究' },
  { id: 'P6', name: '主管的回應', description: '主管的日常反應，是在累積還是消耗團隊的心理安全感' },
];
// reverse：反向題（計分時用 6 減）
export const ITEMS = [
  { id: 'P1-1', axis: 'P1', text: '發現流程或做法有問題時，我會在當週就提出來，不會等到出事。' },
  { id: 'P1-2', axis: 'P1', text: '就算要指出的是主管的疏漏，我也能用平常的方式講出來。' },
  { id: 'P1-3', axis: 'P1', text: '開會時，資歷淺的人和資深的人發言的機會差不多。' },
  { id: 'P1-4', axis: 'P1', text: '有些話我寧願私下跟同事抱怨，也不會在團隊裡講。', reverse: true },
  { id: 'P2-1', axis: 'P2', text: '我主動說出自己的失誤後，得到的是協助，不是事後被翻舊帳。' },
  { id: 'P2-2', axis: 'P2', text: '工作卡住時，我能在一天內找到願意幫我看一下的人。' },
  { id: 'P2-3', axis: 'P2', text: '說出「這個我不會」，在這個團隊不會被看輕。' },
  { id: 'P2-4', axis: 'P2', text: '在這裡，出錯的人常會被拿出來當例子講很久。', reverse: true },
  { id: 'P3-1', axis: 'P3', text: '對方案有疑慮時，我可以在決定之前說出來，不用等決定後才私下講。' },
  { id: 'P3-2', axis: 'P3', text: '團隊討論時有人反對，大家會先問他的理由。' },
  { id: 'P3-3', axis: 'P3', text: '提出的意見被否決，不會影響之後大家找他合作的意願。' },
  { id: 'P3-4', axis: 'P3', text: '為了不傷和氣，我們常常表面同意、私下照舊。', reverse: true },
  { id: 'P4-1', axis: 'P4', text: '不管年資、職位或背景，大家的意見都會被聽完。' },
  { id: 'P4-2', axis: 'P4', text: '只要結果達到要求，我可以用自己習慣的方式做事。' },
  { id: 'P4-3', axis: 'P4', text: '不同部門或不同背景的人加入時，很快就能參與討論。' },
  { id: 'P4-4', axis: 'P4', text: '團隊裡有些人的意見，常常還沒講完就被打斷或略過。', reverse: true },
  { id: 'P5-1', axis: 'P5', text: '最近三個月我們試過新做法，就算沒成功，也有人整理學到了什麼。' },
  { id: 'P5-2', axis: 'P5', text: '提出改善點子的人，會得到時間或資源去試一試。' },
  { id: 'P5-3', axis: 'P5', text: '檢討沒成功的嘗試時，大家討論的是做法，不是追究責任。' },
  { id: 'P5-4', axis: 'P5', text: '在這裡多做多錯、少做少錯，照舊做最安全。', reverse: true },
  { id: 'P6-1', axis: 'P6', text: '主管會主動問大家「有什麼我沒看到的問題」。' },
  { id: 'P6-2', axis: 'P6', text: '有人帶來壞消息時，主管會先謝謝他提出來，再處理問題。' },
  { id: 'P6-3', axis: 'P6', text: '主管會承認自己的判斷錯誤，並說明之後怎麼調整。' },
  { id: 'P6-4', axis: 'P6', text: '主管聽到不同意見時，臉色或語氣會明顯變得不耐煩。', reverse: true },
];
export const OPEN_QUESTIONS = [
  { id: 'O1', text: '如果團隊開會時能多一件事或少一件事，讓大家更敢說話，你希望是什麼？' },
  { id: 'O2', text: '最近一次你想講、最後沒講出口的，大概是哪一類的事？（例如流程、品質、人際、資源；請不要寫名字）' },
];
export const currentBank = () => ({ version: BANK_VERSION, axes: AXES, items: ITEMS, open: OPEN_QUESTIONS });
